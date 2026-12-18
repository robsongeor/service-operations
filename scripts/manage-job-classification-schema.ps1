param(
    [ValidateSet('Inspect', 'Provision', 'Verify')]
    [string]$Mode = 'Inspect',
    [string]$EnvironmentUrl = 'https://org0d4246d7.crm6.dynamics.com',
    [string]$SolutionUniqueName = 'ServiceOperationsNew',
    [ValidateSet('Never', 'Auto')]
    [string]$LoginPrompt = 'Never'
)

# Inspect and Verify are read-only. Provision is the only mode that changes Choice metadata.
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest

$expected = @{
    gr_jobtype = @(
        @{ Value = 122830000; Label = 'Breakdown' },
        @{ Value = 122830001; Label = 'Service' },
        @{ Value = 122830002; Label = 'Workshop/Prep' },
        @{ Value = 122830003; Label = 'WOF' },
        @{ Value = 122830004; Label = 'Site Check' },
        @{ Value = 122830005; Label = 'Transport' },
        @{ Value = 122830006; Label = 'Other' }
    )
    gr_servicetype = @(
        @{ Value = 122830000; Label = 'A' },
        @{ Value = 122830001; Label = 'B' },
        @{ Value = 122830002; Label = 'C' },
        @{ Value = 122830003; Label = 'none' },
        @{ Value = 122830004; Label = 'Checkover' }
    )
}

$pacTools = Get-ChildItem "$env:LOCALAPPDATA\Microsoft\PowerAppsCLI" -Directory -Recurse -ErrorAction SilentlyContinue |
    Where-Object { Test-Path (Join-Path $_.FullName 'Microsoft.Xrm.Sdk.dll') } |
    Select-Object -First 1 -ExpandProperty FullName
if (-not $pacTools) { throw 'Microsoft PowerApps CLI SDK files were not found.' }
foreach ($assemblyName in @('Microsoft.Xrm.Sdk.dll', 'Microsoft.Crm.Sdk.Proxy.dll', 'Microsoft.Xrm.Tooling.Connector.dll')) {
    [System.Reflection.Assembly]::LoadFrom((Join-Path $pacTools $assemblyName)) | Out-Null
}

$connectionString = @(
    'AuthType=OAuth'
    "Url=$EnvironmentUrl"
    'AppId=51f81489-12ee-4a9e-aaae-a2591f45987d'
    'RedirectUri=app://58145B91-0C36-4500-8554-080854F2AC97'
    "LoginPrompt=$LoginPrompt"
) -join ';'
$service = [Microsoft.Xrm.Tooling.Connector.CrmServiceClient]::new($connectionString)
if (-not $service.IsReady) { throw "Dataverse sign-in failed: $($service.LastCrmError)" }

function New-Label([string]$Text) { [Microsoft.Xrm.Sdk.Label]::new($Text, 1033) }

function Get-Choice([string]$LogicalName) {
    $request = [Microsoft.Xrm.Sdk.Messages.RetrieveAttributeRequest]::new()
    $request.EntityLogicalName = 'gr_job'
    $request.LogicalName = $LogicalName
    $request.RetrieveAsIfPublished = $true
    return [Microsoft.Xrm.Sdk.Metadata.PicklistAttributeMetadata]$service.Execute($request).AttributeMetadata
}

function Choice-Label($Option) {
    $localized = @($Option.Label.LocalizedLabels | Where-Object LanguageCode -eq 1033 | Select-Object -First 1)
    if ($localized.Count) { return [string]$localized[0].Label }
    return [string]$Option.Label.UserLocalizedLabel.Label
}

function Choice-Summary([string]$LogicalName) {
    $metadata = Get-Choice $LogicalName
    [pscustomobject]@{
        logicalName = $LogicalName
        isGlobal = [bool]$metadata.OptionSet.IsGlobal
        optionSetName = [string]$metadata.OptionSet.Name
        options = @($metadata.OptionSet.Options | Sort-Object Value | ForEach-Object {
            [pscustomobject]@{ value = [int]$_.Value; label = Choice-Label $_ }
        })
    }
}

function Assert-Expected([string]$LogicalName, [bool]$RequireComplete) {
    $summary = Choice-Summary $LogicalName
    foreach ($definition in @($expected[$LogicalName])) {
        $atValue = @($summary.options | Where-Object value -eq $definition.Value)
        $atLabel = @($summary.options | Where-Object label -eq $definition.Label)
        if ($atValue.Count -gt 1 -or $atLabel.Count -gt 1) { throw "Duplicate Choice metadata for $LogicalName $($definition.Label)." }
        if ($atValue.Count -eq 1 -and $atValue[0].label -ne $definition.Label) {
            # Workshop is the only reviewed in-place label update.
            if (-not ($LogicalName -eq 'gr_jobtype' -and $definition.Value -eq 122830002 -and $atValue[0].label -eq 'Workshop')) {
                throw "$LogicalName value $($definition.Value) is already used by '$($atValue[0].label)'."
            }
        }
        if ($atLabel.Count -eq 1 -and $atLabel[0].value -ne $definition.Value) {
            throw "$LogicalName label '$($definition.Label)' is already assigned to value $($atLabel[0].value)."
        }
        if ($RequireComplete -and ($atValue.Count -ne 1 -or $atValue[0].label -ne $definition.Label)) {
            throw "$LogicalName is missing $($definition.Value) '$($definition.Label)'."
        }
    }
    return $summary
}

function Add-Or-Update-Option([string]$LogicalName, [int]$Value, [string]$Label) {
    $metadata = Get-Choice $LogicalName
    $existing = @($metadata.OptionSet.Options | Where-Object Value -eq $Value)
    if ($existing.Count -gt 1) { throw "Duplicate $LogicalName value $Value." }
    if ($existing.Count -eq 1) {
        $current = Choice-Label $existing[0]
        if ($current -eq $Label) { return $false }
        if (-not ($LogicalName -eq 'gr_jobtype' -and $Value -eq 122830002 -and $current -eq 'Workshop')) {
            throw "$LogicalName value $Value is already used by '$current'."
        }
        $request = [Microsoft.Xrm.Sdk.Messages.UpdateOptionValueRequest]::new()
        if ($metadata.OptionSet.IsGlobal) { $request.OptionSetName = [string]$metadata.OptionSet.Name }
        else { $request.EntityLogicalName = 'gr_job'; $request.AttributeLogicalName = $LogicalName }
        $request.Value = $Value
        $request.Label = New-Label $Label
        $request.SolutionUniqueName = $SolutionUniqueName
        $service.Execute($request) | Out-Null
        Write-Output "Updated $LogicalName $Value to '$Label'."
        return $true
    }
    $request = [Microsoft.Xrm.Sdk.Messages.InsertOptionValueRequest]::new()
    if ($metadata.OptionSet.IsGlobal) { $request.OptionSetName = [string]$metadata.OptionSet.Name }
    else { $request.EntityLogicalName = 'gr_job'; $request.AttributeLogicalName = $LogicalName }
    $request.Value = $Value
    $request.Label = New-Label $Label
    $request.SolutionUniqueName = $SolutionUniqueName
    $service.Execute($request) | Out-Null
    Write-Output "Added $LogicalName $Value '$Label'."
    return $true
}

$before = @(
    Choice-Summary 'gr_jobtype'
    Choice-Summary 'gr_servicetype'
)
if ($Mode -eq 'Inspect') {
    $before | ConvertTo-Json -Depth 6
    exit 0
}

Assert-Expected 'gr_jobtype' $false | Out-Null
Assert-Expected 'gr_servicetype' $false | Out-Null

if ($Mode -eq 'Provision') {
    $changed = $false
    foreach ($logicalName in @('gr_jobtype', 'gr_servicetype')) {
        foreach ($definition in @($expected[$logicalName])) {
            if (Add-Or-Update-Option $logicalName $definition.Value $definition.Label) { $changed = $true }
        }
    }
    if ($changed) {
        $service.Execute([Microsoft.Crm.Sdk.Messages.PublishAllXmlRequest]::new()) | Out-Null
        Write-Output 'Published Choice metadata.'
    }
}

$verified = @(
    Assert-Expected 'gr_jobtype' $true
    Assert-Expected 'gr_servicetype' $true
)
$verified | ConvertTo-Json -Depth 6
