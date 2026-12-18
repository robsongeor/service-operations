param(
    [Parameter(Mandatory = $true)]
    [string]$SourcePath,
    [ValidateSet('Plan', 'Apply')]
    [string]$Mode = 'Plan',
    [string]$EnvironmentUrl = 'https://org0d4246d7.crm6.dynamics.com',
    [string]$ConfirmPlan = '',
    [switch]$ConfirmProductionCorrection,
    [string]$BackupPath = '',
    [ValidateRange(0, 5000)]
    [int]$MaxUpdates = 0
)

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest

$serviceJobType = 122830001
$jobTypes = @{
    'Breakdown' = 122830000
    'Service' = $serviceJobType
}
$serviceTypes = @{
    'A Service' = 122830000
    'B Service' = 122830001
    'C Service' = 122830002
    'Checkover' = 122830004
}
$headers = @(
    'JobNumber', 'EntryDate', 'CompletedDate', 'JobType', 'ServiceType', 'JobStatus',
    'RecordState', 'MatchBasis', 'Description', 'FleetNumber', 'AlternateFleet', 'Make',
    'Model', 'SerialNumber', 'Customer', 'Site', 'Mechanic', 'Hours', 'JobId', 'ReviewedDate'
)

function Assert-Condition([bool]$Condition, [string]$Message) {
    if (-not $Condition) { throw $Message }
}

function Get-AccessToken([string]$Origin) {
    $token = az account get-access-token --resource $Origin --query accessToken -o tsv 2>$null
    Assert-Condition (-not [string]::IsNullOrWhiteSpace($token)) 'A delegated Dataverse token could not be acquired from Azure CLI.'
    return [string]$token
}

function Invoke-DataverseGet([string]$Origin, [string]$Token, [string]$RelativeUrl) {
    return Invoke-RestMethod -Method Get -Uri "$Origin/api/data/v9.2/$RelativeUrl" -Headers @{
        Authorization = "Bearer $Token"
        Accept = 'application/json'
        Prefer = 'odata.maxpagesize=5000'
    }
}

function Read-Jobs([string]$Origin, [string]$Token, [string[]]$JobIds) {
    $result = @{}
    for ($index = 0; $index -lt $JobIds.Count; $index += 20) {
        $last = [Math]::Min($index + 19, $JobIds.Count - 1)
        $batch = @($JobIds[$index..$last])
        $filter = @($batch | ForEach-Object { "gr_jobid eq $_" }) -join ' or '
        $query = [System.Web.HttpUtility]::ParseQueryString('')
        $query['$select'] = 'gr_jobid,gr_jobnumber,gr_jobtype,gr_servicetype,gr_status,gr_completeddate,statecode,gr_registrationvoid'
        $query['$filter'] = $filter
        $query['$top'] = '5000'
        $response = Invoke-DataverseGet $Origin $Token ("gr_jobs?" + $query.ToString())
        $nextLinkProperty = $response.PSObject.Properties['@odata.nextLink']
        Assert-Condition ($null -eq $nextLinkProperty -or [string]::IsNullOrWhiteSpace([string]$nextLinkProperty.Value)) 'The bounded Job query unexpectedly returned another page.'
        foreach ($job in @($response.value)) {
            $result[[string]$job.gr_jobid.ToLowerInvariant()] = $job
        }
    }
    return $result
}

function Get-PlanFingerprint($Candidates) {
    $candidateList = @($Candidates | Where-Object { $null -ne $_ })
    $normalized = @($candidateList | ForEach-Object {
        [ordered]@{
            jobId = $_.jobId
            jobNumber = $_.jobNumber
            currentJobType = $_.currentJobType
            targetJobType = $_.targetJobType
            currentServiceType = $_.currentServiceType
            targetServiceType = $_.targetServiceType
            patchJobType = $_.patchJobType
            patchServiceType = $_.patchServiceType
            etag = $_.etag
        }
    }) | ConvertTo-Json -Depth 4 -Compress
    $bytes = [Text.Encoding]::UTF8.GetBytes("job-service-type-only|id-and-number-verified|etag-bound|$normalized")
    return [Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($bytes)).ToLowerInvariant()
}

$resolvedSource = (Resolve-Path -LiteralPath $SourcePath).Path
$origin = ([Uri]$EnvironmentUrl).GetLeftPart([UriPartial]::Authority)
$rows = @(Import-Csv -LiteralPath $resolvedSource -Delimiter "`t" -Header $headers)
Assert-Condition ($rows.Count -gt 0) 'The correction source contains no rows.'

$duplicateIds = @($rows | Group-Object { [string]$_.JobId.ToLowerInvariant() } | Where-Object Count -gt 1)
Assert-Condition ($duplicateIds.Count -eq 0) 'The correction source contains duplicate Job IDs.'
$invalidIds = @($rows | Where-Object { [string]$_.JobId -notmatch '^[0-9a-fA-F]{8}(?:-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}$' })
Assert-Condition ($invalidIds.Count -eq 0) 'The correction source contains an invalid or missing Job ID.'

$invalidJobTypes = @($rows | Where-Object { -not $jobTypes.ContainsKey([string]$_.JobType) })
Assert-Condition ($invalidJobTypes.Count -eq 0) 'Every row must contain Service or Breakdown as its target Job Type.'
$serviceRows = @($rows | Where-Object { $_.JobType -eq 'Service' })
$nonServiceRows = @($rows | Where-Object { $_.JobType -ne 'Service' })
$invalidServiceRows = @($serviceRows | Where-Object { -not $serviceTypes.ContainsKey([string]$_.ServiceType) })
Assert-Condition ($invalidServiceRows.Count -eq 0) 'Every Service row must contain A Service, B Service, C Service or Checkover.'
$invalidNonServiceRows = @($nonServiceRows | Where-Object { -not [string]::IsNullOrWhiteSpace([string]$_.ServiceType) })
Assert-Condition ($invalidNonServiceRows.Count -eq 0) 'A non-Service row contains a Service Type and cannot be reconciled safely.'

$token = Get-AccessToken $origin
$jobIds = @($rows | ForEach-Object { [string]$_.JobId.ToLowerInvariant() })
$jobs = Read-Jobs $origin $token $jobIds
$exceptions = [Collections.Generic.List[object]]::new()
$alreadyCorrect = [Collections.Generic.List[object]]::new()
$candidates = [Collections.Generic.List[object]]::new()

foreach ($source in $rows) {
    $jobId = [string]$source.JobId.ToLowerInvariant()
    $job = $jobs[$jobId]
    if ($null -eq $job) {
        $exceptions.Add([ordered]@{ jobId = $jobId; jobNumber = [string]$source.JobNumber; reason = 'Job not found' })
        continue
    }
    $sourceNumber = [string]$source.JobNumber
    $liveNumber = [string]$job.gr_jobnumber
    if (-not [string]::IsNullOrWhiteSpace($sourceNumber) -and $sourceNumber -ne $liveNumber) {
        $exceptions.Add([ordered]@{ jobId = $jobId; jobNumber = $sourceNumber; liveJobNumber = $liveNumber; reason = 'Job number mismatch' })
        continue
    }
    if ([int]$job.statecode -ne 0 -or [bool]$job.gr_registrationvoid) {
        $exceptions.Add([ordered]@{ jobId = $jobId; jobNumber = $liveNumber; reason = 'Job is inactive or registration-void' })
        continue
    }
    $targetJobType = [int]$jobTypes[[string]$source.JobType]
    $targetServiceType = if ($targetJobType -eq $serviceJobType) { [int]$serviceTypes[[string]$source.ServiceType] } else { 122830003 }
    $currentJobType = if ($null -eq $job.gr_jobtype) { $null } else { [int]$job.gr_jobtype }
    $currentServiceType = if ($null -eq $job.gr_servicetype) { $null } else { [int]$job.gr_servicetype }
    $serviceTypeMatches = if ($targetJobType -eq $serviceJobType) {
        $currentServiceType -eq $targetServiceType
    } else {
        $null -eq $currentServiceType -or $currentServiceType -eq 122830003
    }
    $identity = [ordered]@{
        jobId = $jobId
        jobNumber = $liveNumber
        fleetNumber = [string]$source.FleetNumber
        jobType = [string]$source.JobType
        serviceType = [string]$source.ServiceType
        currentJobType = $currentJobType
        targetJobType = $targetJobType
        currentServiceType = $currentServiceType
        targetServiceType = $targetServiceType
        patchJobType = $currentJobType -ne $targetJobType
        patchServiceType = -not $serviceTypeMatches
        etag = [string]$job.'@odata.etag'
    }
    if (-not $identity.patchJobType -and -not $identity.patchServiceType) { $alreadyCorrect.Add($identity) } else { $candidates.Add($identity) }
}

$allCandidates = @($candidates | Sort-Object jobId)
$orderedCandidates = @(if ($MaxUpdates -gt 0) { $allCandidates | Select-Object -First $MaxUpdates } else { $allCandidates })
$fingerprint = Get-PlanFingerprint $orderedCandidates
$summary = [ordered]@{
    mode = $Mode
    sourceRows = $rows.Count
    serviceRows = $serviceRows.Count
    nonServiceRows = $nonServiceRows.Count
    liveJobsFound = $jobs.Count
    alreadyCorrect = $alreadyCorrect.Count
    correctionsRequired = $allCandidates.Count
    selectedCorrections = $orderedCandidates.Count
    correctionsAfterSelectedBatch = $allCandidates.Count - $orderedCandidates.Count
    exceptions = $exceptions.Count
    targetCounts = [ordered]@{
        A = @($orderedCandidates | Where-Object { $_.targetJobType -eq $serviceJobType -and $_.targetServiceType -eq 122830000 }).Count
        B = @($orderedCandidates | Where-Object { $_.targetJobType -eq $serviceJobType -and $_.targetServiceType -eq 122830001 }).Count
        C = @($orderedCandidates | Where-Object { $_.targetJobType -eq $serviceJobType -and $_.targetServiceType -eq 122830002 }).Count
        Checkover = @($orderedCandidates | Where-Object { $_.targetJobType -eq $serviceJobType -and $_.targetServiceType -eq 122830004 }).Count
        Breakdown = @($orderedCandidates | Where-Object targetJobType -eq 122830000).Count
    }
    jobTypeFieldsToCorrect = @($orderedCandidates | Where-Object patchJobType).Count
    serviceTypeFieldsToCorrect = @($orderedCandidates | Where-Object patchServiceType).Count
    planFingerprint = $fingerprint
    exceptionDetails = @($exceptions)
    mutationsPerformed = $false
}

if ($Mode -eq 'Plan') {
    $summary | ConvertTo-Json -Depth 7
    exit 0
}

Assert-Condition $ConfirmProductionCorrection.IsPresent 'Apply requires -ConfirmProductionCorrection.'
Assert-Condition ($exceptions.Count -eq 0) 'Apply is blocked while reconciliation exceptions remain.'
Assert-Condition ($ConfirmPlan -eq $fingerprint) 'Apply requires the exact current -ConfirmPlan fingerprint.'
Assert-Condition (-not [string]::IsNullOrWhiteSpace($BackupPath)) 'Apply requires a new -BackupPath.'
$resolvedBackupParent = (Resolve-Path -LiteralPath (Split-Path -Parent $BackupPath)).Path
$resolvedBackup = Join-Path $resolvedBackupParent (Split-Path -Leaf $BackupPath)
Assert-Condition (-not (Test-Path -LiteralPath $resolvedBackup)) 'The backup path already exists.'

$backup = [ordered]@{
    capturedUtc = [DateTime]::UtcNow.ToString('o')
    sourcePath = $resolvedSource
    environment = $origin
    planFingerprint = $fingerprint
    candidates = $orderedCandidates
}
$backup | ConvertTo-Json -Depth 7 | Set-Content -LiteralPath $resolvedBackup -Encoding utf8 -NoNewline

$applied = 0
foreach ($candidate in $orderedCandidates) {
    try {
        $patch = [ordered]@{}
        if ($candidate.patchJobType) { $patch.gr_jobtype = $candidate.targetJobType }
        if ($candidate.patchServiceType) { $patch.gr_servicetype = $candidate.targetServiceType }
        Invoke-WebRequest -Method Patch -Uri "$origin/api/data/v9.2/gr_jobs($($candidate.jobId))" -Headers @{
            Authorization = "Bearer $token"
            Accept = 'application/json'
            'Content-Type' = 'application/json'
            'If-Match' = $candidate.etag
        } -Body ($patch | ConvertTo-Json -Compress) -UseBasicParsing | Out-Null
        $applied += 1
    } catch {
        throw "Correction stopped after $applied updates at Job $($candidate.jobNumber): $($_.Exception.Message)"
    }
}

$verified = Read-Jobs $origin $token @($orderedCandidates | ForEach-Object jobId)
$mismatches = @($orderedCandidates | Where-Object {
    $job = $verified[$_.jobId]
    if ($null -eq $job -or [int]$job.gr_jobtype -ne [int]$_.targetJobType) { return $true }
    if ([int]$_.targetJobType -eq $serviceJobType) { return [int]$job.gr_servicetype -ne [int]$_.targetServiceType }
    return $null -ne $job.gr_servicetype -and [int]$job.gr_servicetype -ne 122830003
})
Assert-Condition ($mismatches.Count -eq 0) "$($mismatches.Count) post-write verification mismatches remain. Use the rollback snapshot before any repair."

$summary.mutationsPerformed = $true
$summary['applied'] = $applied
$summary['verified'] = $orderedCandidates.Count
$summary['backupPath'] = $resolvedBackup
$summary | ConvertTo-Json -Depth 7
