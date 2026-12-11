param(
    [ValidateSet('Inspect', 'Apply', 'Verify')]
    [string]$Mode = 'Inspect',
    [string]$EnvironmentUrl = 'https://org0d4246d7.crm6.dynamics.com',
    [string]$ManagerRoleName = 'Service Operations - Service Pricing Manager',
    [string[]]$ManagerEmails = @(),
    [string]$UserName,
    [ValidateSet('Never', 'Auto')]
    [string]$LoginPrompt = 'Never',
    [switch]$ValidateDefinition
)

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest

$tableSchemas = @(
    'gr_ServiceFamily',
    'gr_ServiceFamilyModel',
    'gr_ServiceLevel',
    'gr_ServiceLevelLine',
    'gr_ServiceLevelInheritance'
)
$managerVerbs = @('Create', 'Read', 'Write', 'Delete', 'Append', 'AppendTo')
$sharedRetainedNames = @($tableSchemas | ForEach-Object { "prvRead$_" })
$sharedRemovedNames = @(
    $tableSchemas | ForEach-Object {
        $schema = $_
        @('Create', 'Write', 'Delete', 'Append', 'AppendTo') | ForEach-Object { "prv$_$schema" }
    }
)
$managerPrivilegeNames = @(
    $tableSchemas | ForEach-Object {
        $schema = $_
        $managerVerbs | ForEach-Object { "prv$_$schema" }
    }
)

if (($managerPrivilegeNames | Sort-Object -Unique).Count -ne 30 -or
    ($sharedRetainedNames | Sort-Object -Unique).Count -ne 5 -or
    ($sharedRemovedNames | Sort-Object -Unique).Count -ne 25) {
    throw 'Service Pricing security definition is incomplete or contains duplicates.'
}

if ($ValidateDefinition) {
    [pscustomobject]@{
        ManagerRole = $ManagerRoleName
        ManagerPrivileges = $managerPrivilegeNames.Count
        SharedReadPrivileges = $sharedRetainedNames.Count
        SharedPrivilegesRemoved = $sharedRemovedNames.Count
    }
    return
}

function Get-ToolsPath {
    $root = Join-Path $env:LOCALAPPDATA 'Microsoft\PowerAppsCLI'
    $path = Get-ChildItem $root -Directory -Filter 'Microsoft.PowerApps.CLI.*' |
        Sort-Object Name -Descending |
        ForEach-Object { Join-Path $_.FullName 'tools' } |
        Where-Object { Test-Path (Join-Path $_ 'Microsoft.Xrm.Sdk.dll') } |
        Select-Object -First 1
    if (-not $path) { throw 'Power Apps CLI SDK assemblies were not found.' }
    return $path
}

function Import-Sdk {
    $path = Get-ToolsPath
    'Microsoft.Xrm.Sdk.dll', 'Microsoft.Crm.Sdk.Proxy.dll', 'Microsoft.Xrm.Tooling.Connector.dll' |
        ForEach-Object { [Reflection.Assembly]::LoadFrom((Join-Path $path $_)) | Out-Null }
}

function Connect-Dataverse {
    $connection = "AuthType=OAuth;Url=$($EnvironmentUrl.TrimEnd('/'));AppId=51f81489-12ee-4a9e-aaae-a2591f45987d;RedirectUri=app://58145B91-0C36-4500-8554-080854F2AC97;LoginPrompt=$LoginPrompt"
    if ($UserName) { $connection += ";UserName=$UserName" }
    $client = [Microsoft.Xrm.Tooling.Connector.CrmServiceClient]::new($connection)
    if (-not $client.IsReady) { throw "Dataverse sign-in failed: $($client.LastCrmError)" }
    return $client
}

function Get-RolesByName {
    param(
        [Parameter(Mandatory)]$Service,
        [Parameter(Mandatory)][string]$Name
    )
    $query = [Microsoft.Xrm.Sdk.Query.QueryExpression]::new('role')
    $query.ColumnSet = [Microsoft.Xrm.Sdk.Query.ColumnSet]::new(
        'roleid', 'name', 'ismanaged', 'businessunitid'
    )
    $query.Criteria.AddCondition(
        'name',
        [Microsoft.Xrm.Sdk.Query.ConditionOperator]::Equal,
        $Name
    )
    return @($Service.RetrieveMultiple($query).Entities)
}

function Get-HumanUser {
    param(
        [Parameter(Mandatory)]$Service,
        [Parameter(Mandatory)][string]$Email
    )
    $query = [Microsoft.Xrm.Sdk.Query.QueryExpression]::new('systemuser')
    $query.ColumnSet = [Microsoft.Xrm.Sdk.Query.ColumnSet]::new(
        'systemuserid', 'domainname', 'internalemailaddress', 'businessunitid',
        'isdisabled', 'applicationid'
    )
    $match = $query.Criteria.AddFilter([Microsoft.Xrm.Sdk.Query.LogicalOperator]::Or)
    $match.AddCondition('domainname', [Microsoft.Xrm.Sdk.Query.ConditionOperator]::Equal, $Email)
    $match.AddCondition('internalemailaddress', [Microsoft.Xrm.Sdk.Query.ConditionOperator]::Equal, $Email)
    $query.Criteria.AddCondition('isdisabled', [Microsoft.Xrm.Sdk.Query.ConditionOperator]::Equal, $false)
    $query.Criteria.AddCondition('applicationid', [Microsoft.Xrm.Sdk.Query.ConditionOperator]::Null)
    $users = @($Service.RetrieveMultiple($query).Entities)
    if ($users.Count -ne 1) {
        throw "Expected exactly one enabled human Dataverse user for $Email."
    }
    return $users[0]
}

function Get-PrivilegeMetadata {
    param(
        [Parameter(Mandatory)]$Service,
        [Parameter(Mandatory)][string[]]$Names
    )
    $query = [Microsoft.Xrm.Sdk.Query.QueryExpression]::new('privilege')
    $query.ColumnSet = [Microsoft.Xrm.Sdk.Query.ColumnSet]::new('name')
    $filter = $query.Criteria.AddFilter([Microsoft.Xrm.Sdk.Query.LogicalOperator]::Or)
    foreach ($name in ($Names | Sort-Object -Unique)) {
        $filter.AddCondition('name', [Microsoft.Xrm.Sdk.Query.ConditionOperator]::Equal, $name)
    }
    $rows = @($Service.RetrieveMultiple($query).Entities)
    foreach ($name in ($Names | Sort-Object -Unique)) {
        if (-not ($rows | Where-Object { [string]$_['name'] -ieq $name } | Select-Object -First 1)) {
            throw "Service Pricing privilege metadata was not found: $name"
        }
    }
    return $rows
}

function Get-RolePrivileges {
    param(
        [Parameter(Mandatory)]$Service,
        [Parameter(Mandatory)][Guid]$RoleId
    )
    $request = [Microsoft.Crm.Sdk.Messages.RetrieveRolePrivilegesRoleRequest]::new()
    $request.RoleId = $RoleId
    return @($Service.Execute($request).RolePrivileges)
}

function Test-RoleAssignment {
    param(
        [Parameter(Mandatory)]$Service,
        [Parameter(Mandatory)][Guid]$UserId,
        [Parameter(Mandatory)][Guid]$RoleId
    )
    $query = [Microsoft.Xrm.Sdk.Query.QueryExpression]::new('systemuserroles')
    $query.ColumnSet = [Microsoft.Xrm.Sdk.Query.ColumnSet]::new('systemuserid', 'roleid')
    $query.Criteria.AddCondition('systemuserid', [Microsoft.Xrm.Sdk.Query.ConditionOperator]::Equal, $UserId)
    $query.Criteria.AddCondition('roleid', [Microsoft.Xrm.Sdk.Query.ConditionOperator]::Equal, $RoleId)
    return @($Service.RetrieveMultiple($query).Entities).Count -eq 1
}

function Get-PrivilegeState {
    param(
        [Parameter(Mandatory)]$Service,
        [Parameter(Mandatory)]$Role,
        [Parameter(Mandatory)][object[]]$Metadata,
        [Parameter(Mandatory)][string[]]$Names
    )
    $current = @(Get-RolePrivileges -Service $Service -RoleId $Role.Id)
    return @($Names | ForEach-Object {
        $name = $_
        $metadataRow = $Metadata | Where-Object { [string]$_['name'] -ieq $name } | Select-Object -First 1
        $grant = $current | Where-Object PrivilegeId -eq $metadataRow.Id | Select-Object -First 1
        [pscustomobject]@{
            Name = $name
            Granted = $null -ne $grant
            Depth = if ($grant) { [string]$grant.Depth } else { $null }
        }
    })
}

function Get-AccessState {
    param([Parameter(Mandatory)]$Service)
    $sharedRoles = @(Get-RolesByName -Service $Service -Name 'Service Operations')
    if ($sharedRoles.Count -ne 1 -or [bool]$sharedRoles[0]['ismanaged']) {
        throw 'Expected exactly one unmanaged Service Operations role.'
    }
    $managerRoles = @(Get-RolesByName -Service $Service -Name $ManagerRoleName)
    if ($managerRoles.Count -gt 1) { throw "Multiple $ManagerRoleName roles were found." }
    if ($managerRoles.Count -eq 1 -and [bool]$managerRoles[0]['ismanaged']) {
        throw "$ManagerRoleName must be unmanaged."
    }
    $metadata = @(Get-PrivilegeMetadata -Service $Service -Names $managerPrivilegeNames)
    $shared = $sharedRoles[0]
    $manager = if ($managerRoles.Count) { $managerRoles[0] } else { $null }
    $assignments = @()
    foreach ($email in $ManagerEmails) {
        $user = Get-HumanUser -Service $Service -Email $email
        $assignments += [pscustomobject]@{
            Email = $email.ToLowerInvariant()
            Assigned = if ($manager) { Test-RoleAssignment -Service $Service -UserId $user.Id -RoleId $manager.Id } else { $false }
            SameBusinessUnit = if ($manager) {
                $user.Attributes['businessunitid'].Id -eq $manager.Attributes['businessunitid'].Id
            } else { $false }
        }
    }
    return [pscustomobject]@{
        SharedRole = $shared
        ManagerRole = $manager
        Metadata = $metadata
        SharedRead = @(Get-PrivilegeState -Service $Service -Role $shared -Metadata $metadata -Names $sharedRetainedNames)
        SharedMutation = @(Get-PrivilegeState -Service $Service -Role $shared -Metadata $metadata -Names $sharedRemovedNames)
        ManagerPrivileges = if ($manager) {
            @(Get-PrivilegeState -Service $Service -Role $manager -Metadata $metadata -Names $managerPrivilegeNames)
        } else { @() }
        Assignments = $assignments
    }
}

function Assert-AccessState {
    param([Parameter(Mandatory)]$State)
    if (-not $State.ManagerRole) { throw "$ManagerRoleName does not exist." }
    foreach ($grant in $State.SharedRead) {
        if (-not $grant.Granted -or $grant.Depth -ne 'Global') {
            throw "Service Operations must retain organization Read: $($grant.Name)"
        }
    }
    foreach ($grant in $State.SharedMutation) {
        if ($grant.Granted) { throw "Service Operations still has disallowed Service Pricing mutation: $($grant.Name)" }
    }
    foreach ($grant in $State.ManagerPrivileges) {
        if (-not $grant.Granted -or $grant.Depth -ne 'Global') {
            throw "$ManagerRoleName is missing organization privilege: $($grant.Name)"
        }
    }
    foreach ($assignment in $State.Assignments) {
        if (-not $assignment.SameBusinessUnit) { throw "$($assignment.Email) is in a different business unit from $ManagerRoleName." }
        if (-not $assignment.Assigned) { throw "$($assignment.Email) is not assigned $ManagerRoleName." }
    }
    Write-Output 'Verified the Service Pricing manager role, shared read-only boundary, and requested assignments.'
}

function Add-GlobalPrivileges {
    param(
        [Parameter(Mandatory)]$Service,
        [Parameter(Mandatory)]$Role,
        [Parameter(Mandatory)][object[]]$Metadata,
        [Parameter(Mandatory)][string[]]$Names
    )
    $current = @(Get-RolePrivileges -Service $Service -RoleId $Role.Id)
    $add = [Collections.Generic.List[Microsoft.Crm.Sdk.Messages.RolePrivilege]]::new()
    foreach ($name in $Names) {
        $privilege = $Metadata | Where-Object { [string]$_['name'] -ieq $name } | Select-Object -First 1
        $have = $current | Where-Object PrivilegeId -eq $privilege.Id | Select-Object -First 1
        if ($have) {
            if ([string]$have.Depth -ne 'Global') { throw "$($Role['name']) has $name at an incompatible depth." }
            continue
        }
        $grant = [Microsoft.Crm.Sdk.Messages.RolePrivilege]::new()
        $grant.PrivilegeId = $privilege.Id
        $grant.Depth = [Microsoft.Crm.Sdk.Messages.PrivilegeDepth]::Global
        $add.Add($grant)
    }
    if ($add.Count) {
        $request = [Microsoft.Crm.Sdk.Messages.AddPrivilegesRoleRequest]::new()
        $request.RoleId = $Role.Id
        $request.Privileges = $add.ToArray()
        $Service.Execute($request) | Out-Null
        Write-Output "Granted $($add.Count) organization privileges to $($Role['name'])."
    }
}

function Apply-AccessBoundary {
    param([Parameter(Mandatory)]$Service)
    if (-not $ManagerEmails.Count) {
        throw 'Apply requires at least one explicitly approved -ManagerEmails value.'
    }
    $sharedRoles = @(Get-RolesByName -Service $Service -Name 'Service Operations')
    if ($sharedRoles.Count -ne 1 -or [bool]$sharedRoles[0]['ismanaged']) {
        throw 'Expected exactly one unmanaged Service Operations role.'
    }
    $shared = $sharedRoles[0]
    $managerRoles = @(Get-RolesByName -Service $Service -Name $ManagerRoleName)
    if ($managerRoles.Count -gt 1) { throw "Multiple $ManagerRoleName roles were found." }
    if (-not $managerRoles.Count) {
        $role = [Microsoft.Xrm.Sdk.Entity]::new('role')
        $role['name'] = $ManagerRoleName
        $role['businessunitid'] = $shared.Attributes['businessunitid']
        $roleId = $Service.Create($role)
        $managerRoles = @($Service.Retrieve(
            'role',
            $roleId,
            [Microsoft.Xrm.Sdk.Query.ColumnSet]::new('roleid', 'name', 'ismanaged', 'businessunitid')
        ))
        Write-Output "Created $ManagerRoleName."
    }
    $manager = $managerRoles[0]
    if ([bool]$manager['ismanaged']) { throw "$ManagerRoleName must be unmanaged." }
    $managerBusinessUnit = $manager.Attributes['businessunitid'].Id
    $metadata = @(Get-PrivilegeMetadata -Service $Service -Names $managerPrivilegeNames)

    Add-GlobalPrivileges -Service $Service -Role $manager -Metadata $metadata -Names $managerPrivilegeNames
    Add-GlobalPrivileges -Service $Service -Role $shared -Metadata $metadata -Names $sharedRetainedNames

    foreach ($email in $ManagerEmails) {
        $user = Get-HumanUser -Service $Service -Email $email
        if ($user.Attributes['businessunitid'].Id -ne $managerBusinessUnit) {
            throw "$email is in a different business unit; no role changes were removed from Service Operations."
        }
        if (-not (Test-RoleAssignment -Service $Service -UserId $user.Id -RoleId $manager.Id)) {
            $references = [Microsoft.Xrm.Sdk.EntityReferenceCollection]::new()
            $references.Add([Microsoft.Xrm.Sdk.EntityReference]::new('role', $manager.Id))
            $Service.Associate(
                'systemuser',
                $user.Id,
                [Microsoft.Xrm.Sdk.Relationship]::new('systemuserroles_association'),
                $references
            )
            Write-Output "Assigned $ManagerRoleName to $($email.ToLowerInvariant())."
        }
    }

    # Assignment and manager grants happen first so an approved editor is never left without access.
    $sharedCurrent = @(Get-RolePrivileges -Service $Service -RoleId $shared.Id)
    foreach ($name in $sharedRemovedNames) {
        $privilege = $metadata | Where-Object { [string]$_['name'] -ieq $name } | Select-Object -First 1
        if (-not ($sharedCurrent | Where-Object PrivilegeId -eq $privilege.Id | Select-Object -First 1)) { continue }
        $remove = [Microsoft.Crm.Sdk.Messages.RemovePrivilegeRoleRequest]::new()
        $remove.RoleId = $shared.Id
        $remove.PrivilegeId = $privilege.Id
        $Service.Execute($remove) | Out-Null
        Write-Output "Removed $name from Service Operations."
    }
}

Import-Sdk
$service = Connect-Dataverse
try {
    if ($Mode -eq 'Apply') {
        Apply-AccessBoundary -Service $service
        Assert-AccessState -State (Get-AccessState -Service $service)
    } elseif ($Mode -eq 'Verify') {
        Assert-AccessState -State (Get-AccessState -Service $service)
    } else {
        $state = Get-AccessState -Service $service
        [pscustomobject]@{
            ManagerRoleExists = $null -ne $state.ManagerRole
            SharedReadGranted = @($state.SharedRead | Where-Object Granted).Count
            SharedMutationGranted = @($state.SharedMutation | Where-Object Granted).Count
            ManagerPrivilegesGranted = @($state.ManagerPrivileges | Where-Object Granted).Count
            RequestedAssignments = $state.Assignments
        }
    }
} finally {
    if ($service -is [IDisposable]) { $service.Dispose() }
}
