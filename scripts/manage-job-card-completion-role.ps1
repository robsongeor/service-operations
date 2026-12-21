param(
    [ValidateSet('Plan','Apply','Verify')][string]$Mode = 'Plan',
    [string]$EnvironmentUrl = 'https://org0d4246d7.crm6.dynamics.com',
    [string]$RoleName = 'Service Operations - Job Card Completion Writer',
    [string]$UserName = '',
    [ValidateSet('Never','Auto')][string]$LoginPrompt = 'Never'
)

# Creates/verifies only the dedicated Dataverse security role. It never creates an
# Entra application, application user, secret, plugin step or application setting.
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
function Require([bool]$Condition,[string]$Message) { if (-not $Condition) { throw $Message } }
$privilegeNames = @(
    'prvReadgr_Job','prvWritegr_Job','prvReadgr_Equipment','prvWritegr_Equipment',
    'prvReadUser','prvReadRole','prvReadTeam'
)

$sdkRoot = Join-Path $env:LOCALAPPDATA 'Microsoft\PowerAppsCLI'
$toolsPath = Get-ChildItem -LiteralPath $sdkRoot -Directory -Filter 'Microsoft.PowerApps.CLI.*' |
    Sort-Object Name -Descending | ForEach-Object { Join-Path $_.FullName 'tools' } |
    Where-Object { Test-Path -LiteralPath (Join-Path $_ 'Microsoft.Xrm.Sdk.dll') } | Select-Object -First 1
Require (-not [string]::IsNullOrWhiteSpace($toolsPath)) 'Power Apps CLI SDK assemblies were not found.'
'Microsoft.Xrm.Sdk.dll','Microsoft.Crm.Sdk.Proxy.dll','Microsoft.Xrm.Tooling.Connector.dll' |
    ForEach-Object { [Reflection.Assembly]::LoadFrom((Join-Path $toolsPath $_)) | Out-Null }
$connection = "AuthType=OAuth;Url=$($EnvironmentUrl.TrimEnd('/'));AppId=51f81489-12ee-4a9e-aaae-a2591f45987d;RedirectUri=app://58145B91-0C36-4500-8554-080854F2AC97;LoginPrompt=$LoginPrompt"
if ($UserName) { Require ($UserName -match '^[^;\s@]+@[^;\s@]+$') 'Invalid account hint.'; $connection += ";UserName=$UserName" }
$service = [Microsoft.Xrm.Tooling.Connector.CrmServiceClient]::new($connection)
Require $service.IsReady "Dataverse sign-in failed: $($service.LastCrmError)"
try {
    $roleQuery = [Microsoft.Xrm.Sdk.Query.QueryExpression]::new('role')
    $roleQuery.ColumnSet = [Microsoft.Xrm.Sdk.Query.ColumnSet]::new('roleid','name','ismanaged','businessunitid')
    $roleQuery.Criteria.AddCondition('name',[Microsoft.Xrm.Sdk.Query.ConditionOperator]::Equal,$RoleName)
    $roles = @($service.RetrieveMultiple($roleQuery).Entities)
    Require ($roles.Count -le 1) "Multiple $RoleName roles were found."

    $metadataQuery = [Microsoft.Xrm.Sdk.Query.QueryExpression]::new('privilege')
    $metadataQuery.ColumnSet = [Microsoft.Xrm.Sdk.Query.ColumnSet]::new('privilegeid','name')
    $filter = $metadataQuery.Criteria.AddFilter([Microsoft.Xrm.Sdk.Query.LogicalOperator]::Or)
    foreach ($name in $privilegeNames) { $filter.AddCondition('name',[Microsoft.Xrm.Sdk.Query.ConditionOperator]::Equal,$name) }
    $metadata = @($service.RetrieveMultiple($metadataQuery).Entities)
    foreach ($name in $privilegeNames) { Require (@($metadata | Where-Object { [string]$_['name'] -ieq $name }).Count -eq 1) "Privilege metadata not found: $name" }

    if ($Mode -eq 'Plan') {
        [pscustomobject]@{ roleName=$RoleName; roleExists=($roles.Count -eq 1); requiredPrivileges=$privilegeNames; mutationsPerformed=$false } | ConvertTo-Json -Depth 4
        return
    }
    if ($Mode -eq 'Apply' -and -not $roles.Count) {
        $businessQuery = [Microsoft.Xrm.Sdk.Query.QueryExpression]::new('businessunit')
        $businessQuery.ColumnSet = [Microsoft.Xrm.Sdk.Query.ColumnSet]::new('businessunitid')
        $businessQuery.Criteria.AddCondition('parentbusinessunitid',[Microsoft.Xrm.Sdk.Query.ConditionOperator]::Null)
        $units = @($service.RetrieveMultiple($businessQuery).Entities)
        Require ($units.Count -eq 1) 'Expected exactly one root business unit.'
        $role = [Microsoft.Xrm.Sdk.Entity]::new('role'); $role['name']=$RoleName; $role['businessunitid']=$units[0].ToEntityReference()
        $roleId = $service.Create($role)
        $roles = @($service.Retrieve('role',$roleId,[Microsoft.Xrm.Sdk.Query.ColumnSet]::new('roleid','name','ismanaged','businessunitid')))
    }
    Require ($roles.Count -eq 1 -and -not [bool]$roles[0]['ismanaged']) "An unmanaged $RoleName role is required."
    $request = [Microsoft.Crm.Sdk.Messages.RetrieveRolePrivilegesRoleRequest]::new(); $request.RoleId=$roles[0].Id
    $current = @($service.Execute($request).RolePrivileges)
    if ($Mode -eq 'Apply') {
        $add = [Collections.Generic.List[Microsoft.Crm.Sdk.Messages.RolePrivilege]]::new()
        foreach ($name in $privilegeNames) {
            $privilege = $metadata | Where-Object { [string]$_['name'] -ieq $name } | Select-Object -First 1
            $existing = $current | Where-Object PrivilegeId -eq $privilege.Id | Select-Object -First 1
            if ($existing) { Require ([string]$existing.Depth -eq 'Global') "$name exists at an incompatible depth."; continue }
            $grant=[Microsoft.Crm.Sdk.Messages.RolePrivilege]::new();$grant.PrivilegeId=$privilege.Id;$grant.Depth=[Microsoft.Crm.Sdk.Messages.PrivilegeDepth]::Global;$add.Add($grant)
        }
        if ($add.Count) { $grantRequest=[Microsoft.Crm.Sdk.Messages.AddPrivilegesRoleRequest]::new();$grantRequest.RoleId=$roles[0].Id;$grantRequest.Privileges=$add.ToArray();$service.Execute($grantRequest)|Out-Null }
        $request = [Microsoft.Crm.Sdk.Messages.RetrieveRolePrivilegesRoleRequest]::new(); $request.RoleId=$roles[0].Id
        $current = @($service.Execute($request).RolePrivileges)
    }
    foreach ($name in $privilegeNames) {
        $id = ($metadata | Where-Object { [string]$_['name'] -ieq $name } | Select-Object -First 1).Id
        $grant = $current | Where-Object PrivilegeId -eq $id | Select-Object -First 1
        Require ($null -ne $grant -and [string]$grant.Depth -eq 'Global') "$RoleName is missing organization privilege $name."
    }
    if ($Mode -eq 'Apply') {
        foreach ($grant in @($current)) {
            $name=[string]($service.Retrieve('privilege',$grant.PrivilegeId,[Microsoft.Xrm.Sdk.Query.ColumnSet]::new('name'))['name'])
            if ($privilegeNames -contains $name) { continue }
            $remove=[Microsoft.Crm.Sdk.Messages.RemovePrivilegeRoleRequest]::new();$remove.RoleId=$roles[0].Id;$remove.PrivilegeId=$grant.PrivilegeId
            $service.Execute($remove)|Out-Null
        }
        $request=[Microsoft.Crm.Sdk.Messages.RetrieveRolePrivilegesRoleRequest]::new();$request.RoleId=$roles[0].Id
        $current=@($service.Execute($request).RolePrivileges)
    }
    if ($current.Count -ne $privilegeNames.Count) {
        $actualNames=@($current|ForEach-Object{[string]($service.Retrieve('privilege',$_.PrivilegeId,[Microsoft.Xrm.Sdk.Query.ColumnSet]::new('name'))['name'])}|Sort-Object)
        $extra=@($actualNames|Where-Object{$privilegeNames -notcontains $_})
        throw "$RoleName contains privileges outside the reviewed completion contract: $($extra -join ', ')"
    }
    [pscustomobject]@{ roleId=$roles[0].Id; roleName=$RoleName; privilegeCount=$current.Count; verified=$true; mutationsPerformed=($Mode -eq 'Apply') } | ConvertTo-Json
} finally { if ($service -is [IDisposable]) { $service.Dispose() } }
