param(
    [ValidateSet('Inspect', 'Provision', 'Verify')]
    [string]$Mode = 'Inspect',
    [string]$EnvironmentUrl = 'https://org0d4246d7.crm6.dynamics.com',
    [string]$SolutionUniqueName = 'ServiceOperationsNew',
    [ValidateSet('Never', 'Auto')]
    [string]$LoginPrompt = 'Never',
    [switch]$ValidateDefinition
)

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest

$tables = @(
    @{ Schema = 'gr_GreenTreeTimesheetLine'; Logical = 'gr_greentreetimesheetline'; EntitySet = 'gr_greentreetimesheetlines'; Display = 'GreenTree Timesheet Line'; Collection = 'GreenTree Timesheet Lines' },
    @{ Schema = 'gr_GreenTreeJobLabour'; Logical = 'gr_greentreejoblabour'; EntitySet = 'gr_greentreejoblabours'; Display = 'GreenTree Job Labour'; Collection = 'GreenTree Job Labour' }
)

function C([string]$Table, [string]$Schema, [string]$Display, [string]$Kind, [bool]$Required = $false, $Extra = $null) {
    @{ Table = $Table; Schema = $Schema; Logical = $Schema.ToLowerInvariant(); Display = $Display; Kind = $Kind; Required = $Required; Extra = $Extra }
}

$columns = @(
    C 'gr_greentreetimesheetline' 'gr_SourceKey' 'Source Key' Text $true 64
    C 'gr_greentreetimesheetline' 'gr_TimesheetOid' 'Timesheet OID' Text $true 100
    C 'gr_greentreetimesheetline' 'gr_LineOid' 'Line OID' Text $false 100
    C 'gr_greentreetimesheetline' 'gr_EmployeeCode' 'Employee Code' Text $true 100
    C 'gr_greentreetimesheetline' 'gr_JobNumber' 'Job Number' Text $true 100
    C 'gr_greentreetimesheetline' 'gr_WeekEndingDate' 'Week Ending Date' DateOnly
    C 'gr_greentreetimesheetline' 'gr_WorkDate' 'Work Date' DateOnly $true
    C 'gr_greentreetimesheetline' 'gr_Hours' 'Hours' Decimal $true @(0, 1000, 4)
    C 'gr_greentreetimesheetline' 'gr_WorkCentre' 'Work Centre' Text $false 100
    C 'gr_greentreetimesheetline' 'gr_ActivityCode' 'Activity Code' Text $false 100
    C 'gr_greentreetimesheetline' 'gr_StandardText' 'Standard Text' Memo $false 4000
    C 'gr_greentreetimesheetline' 'gr_TimesheetEdition' 'Timesheet Edition' Integer $false @(0, 2147483647)
    C 'gr_greentreetimesheetline' 'gr_LineEdition' 'Line Edition' Integer $false @(0, 2147483647)
    C 'gr_greentreetimesheetline' 'gr_SourceModifiedTimestamp' 'Source Modified Timestamp' Text $false 40
    C 'gr_greentreetimesheetline' 'gr_LastSynchronisedOn' 'Last Synchronised On' DateTime $true

    C 'gr_greentreejoblabour' 'gr_SourceKey' 'Source Key' Text $true 64
    C 'gr_greentreejoblabour' 'gr_EmployeeCode' 'Employee Code' Text $true 100
    C 'gr_greentreejoblabour' 'gr_JobNumber' 'Job Number' Text $true 100
    C 'gr_greentreejoblabour' 'gr_TotalHours' 'Total Hours' Decimal $true @(0, 1000000, 4)
    C 'gr_greentreejoblabour' 'gr_LineCount' 'Line Count' Integer $true @(0, 2147483647)
    C 'gr_greentreejoblabour' 'gr_FirstWorkDate' 'First Work Date' DateOnly
    C 'gr_greentreejoblabour' 'gr_LatestWorkDate' 'Latest Work Date' DateOnly
    C 'gr_greentreejoblabour' 'gr_LatestSourceModifiedTimestamp' 'Latest Source Modified Timestamp' Text $false 40
    C 'gr_greentreejoblabour' 'gr_LastSynchronisedOn' 'Last Synchronised On' DateTime $true
    C 'gr_greentreejoblabour' 'gr_HasLabour' 'Has Labour' Boolean $true $false
)

$lookups = @(
    @{ Table = 'gr_greentreetimesheetline'; Schema = 'gr_Staff'; Logical = 'gr_staff'; Relationship = 'gr_greentreetimesheetline_Staff_gr_mechanic' },
    @{ Table = 'gr_greentreejoblabour'; Schema = 'gr_Staff'; Logical = 'gr_staff'; Relationship = 'gr_greentreejoblabour_Staff_gr_mechanic' }
)

$keys = @(
    @{ Table = 'gr_greentreetimesheetline'; Schema = 'gr_GreenTreeTimesheetLine_SourceKeyKey'; Columns = @('gr_sourcekey') },
    @{ Table = 'gr_greentreejoblabour'; Schema = 'gr_GreenTreeJobLabour_SourceKeyKey'; Columns = @('gr_sourcekey') }
)

if (($columns | ForEach-Object { "$($_.Table).$($_.Logical)" } | Sort-Object -Unique).Count -ne $columns.Count) { throw 'GreenTree timesheet schema contains duplicate columns.' }
if (($keys | ForEach-Object { $_.Schema.ToLowerInvariant() } | Sort-Object -Unique).Count -ne $keys.Count) { throw 'GreenTree timesheet schema contains duplicate keys.' }
if ($ValidateDefinition) { Write-Output 'GreenTree timesheet schema definition is valid. No Dataverse connection was created.'; return }

function New-Label([string]$Text) { [Microsoft.Xrm.Sdk.Label]::new($Text, 1033) }
function New-Required([bool]$Required) {
    [Microsoft.Xrm.Sdk.Metadata.AttributeRequiredLevelManagedProperty]::new(
        $(if ($Required) { [Microsoft.Xrm.Sdk.Metadata.AttributeRequiredLevel]::ApplicationRequired } else { [Microsoft.Xrm.Sdk.Metadata.AttributeRequiredLevel]::None })
    )
}
function Require([bool]$Condition, [string]$Message) { if (-not $Condition) { throw $Message } }
function Get-ToolsPath {
    $root = Join-Path $env:LOCALAPPDATA 'Microsoft\PowerAppsCLI'
    $path = Get-ChildItem -LiteralPath $root -Directory -Filter 'Microsoft.PowerApps.CLI.*' | Sort-Object Name -Descending |
        ForEach-Object { Join-Path $_.FullName 'tools' } | Where-Object { Test-Path -LiteralPath (Join-Path $_ 'Microsoft.Xrm.Sdk.dll') } | Select-Object -First 1
    if (-not $path) { throw 'Power Apps CLI SDK assemblies were not found.' }
    $path
}
function Import-Sdk {
    $path = Get-ToolsPath
    'Microsoft.Xrm.Sdk.dll', 'Microsoft.Crm.Sdk.Proxy.dll', 'Microsoft.Xrm.Tooling.Connector.dll' |
        ForEach-Object { [Reflection.Assembly]::LoadFrom((Join-Path $path $_)) | Out-Null }
}
function Connect-Dataverse {
    $connection = "AuthType=OAuth;Url=$($EnvironmentUrl.TrimEnd('/'));AppId=51f81489-12ee-4a9e-aaae-a2591f45987d;RedirectUri=app://58145B91-0C36-4500-8554-080854F2AC97;LoginPrompt=$LoginPrompt"
    $client = [Microsoft.Xrm.Tooling.Connector.CrmServiceClient]::new($connection)
    if (-not $client.IsReady) { throw "Dataverse sign-in failed: $($client.LastCrmError)" }
    $client
}
function Get-Entity($Service, [string]$Logical) {
    $request = [Microsoft.Xrm.Sdk.Messages.RetrieveEntityRequest]::new()
    $request.LogicalName = $Logical
    $request.EntityFilters = [Microsoft.Xrm.Sdk.Metadata.EntityFilters]::All
    $request.RetrieveAsIfPublished = $true
    try { $Service.Execute($request).EntityMetadata }
    catch { if ($_.Exception.Message -match 'not found|does not exist|Could not find') { return $null }; throw }
}
function Ensure-Table($Service, $Definition, [bool]$Provision) {
    $existing = Get-Entity $Service $Definition.Logical
    if ($existing) {
        Require ([string]$existing.OwnershipType -eq 'OrganizationOwned') "Conflict: $($Definition.Logical) must be organization owned."
        Require ([string]$existing.PrimaryNameAttribute -eq 'gr_name') "Conflict: $($Definition.Logical) primary name must be gr_name."
        Require ([string]$existing.EntitySetName -eq $Definition.EntitySet) "Conflict: $($Definition.Logical) entity set is $($existing.EntitySetName), expected $($Definition.EntitySet)."
        return
    }
    if (-not $Provision) { throw "Missing table: $($Definition.Logical)" }
    $entity = [Microsoft.Xrm.Sdk.Metadata.EntityMetadata]::new()
    $entity.SchemaName = $Definition.Schema
    $entity.DisplayName = New-Label $Definition.Display
    $entity.DisplayCollectionName = New-Label $Definition.Collection
    $entity.OwnershipType = [Microsoft.Xrm.Sdk.Metadata.OwnershipTypes]::OrganizationOwned
    $entity.IsActivity = $false
    $primary = [Microsoft.Xrm.Sdk.Metadata.StringAttributeMetadata]::new()
    $primary.SchemaName = 'gr_Name'
    $primary.DisplayName = New-Label 'Name'
    $primary.MaxLength = 200
    $primary.FormatName = [Microsoft.Xrm.Sdk.Metadata.StringFormatName]::Text
    $primary.RequiredLevel = New-Required $true
    $request = [Microsoft.Xrm.Sdk.Messages.CreateEntityRequest]::new()
    $request.Entity = $entity
    $request.PrimaryAttribute = $primary
    $request.SolutionUniqueName = $SolutionUniqueName
    $Service.Execute($request) | Out-Null
    Write-Output "Created table $($Definition.Logical)"
}
function Get-Attribute($Service, [string]$Table, [string]$Logical) {
    $request = [Microsoft.Xrm.Sdk.Messages.RetrieveAttributeRequest]::new()
    $request.EntityLogicalName = $Table
    $request.LogicalName = $Logical
    $request.RetrieveAsIfPublished = $true
    try { $Service.Execute($request).AttributeMetadata }
    catch { if ($_.Exception.Message -match 'not found|does not exist|Could not find') { return $null }; throw }
}
function Assert-Column($Attribute, $Definition) {
    $expected = @{ Text = 'String'; Memo = 'Memo'; DateOnly = 'DateTime'; DateTime = 'DateTime'; Decimal = 'Decimal'; Integer = 'Integer'; Boolean = 'Boolean' }[$Definition.Kind]
    Require ([string]$Attribute.AttributeType -eq $expected) "Conflict: $($Definition.Table).$($Definition.Logical) must be $expected."
    Require ([string]$Attribute.RequiredLevel.Value -eq $(if ($Definition.Required) { 'ApplicationRequired' } else { 'None' })) "Conflict: $($Definition.Table).$($Definition.Logical) required level."
    if ($Definition.Kind -in @('Text', 'Memo')) { Require ($Attribute.MaxLength -eq $Definition.Extra) "Conflict: $($Definition.Table).$($Definition.Logical) length." }
    if ($Definition.Kind -eq 'DateOnly') { Require ([string]$Attribute.DateTimeBehavior.Value -eq 'DateOnly') "Conflict: $($Definition.Table).$($Definition.Logical) must be Date Only." }
    if ($Definition.Kind -eq 'DateTime') { Require ([string]$Attribute.DateTimeBehavior.Value -eq 'TimeZoneIndependent') "Conflict: $($Definition.Table).$($Definition.Logical) must be timezone independent." }
    if ($Definition.Kind -eq 'Decimal') { Require ($Attribute.Precision -eq $Definition.Extra[2]) "Conflict: $($Definition.Table).$($Definition.Logical) precision." }
    if ($Definition.Kind -eq 'Boolean') { Require ($Attribute.DefaultValue -eq $Definition.Extra) "Conflict: $($Definition.Table).$($Definition.Logical) default." }
}
function Ensure-Column($Service, $Definition, [bool]$Provision) {
    $existing = Get-Attribute $Service $Definition.Table $Definition.Logical
    if ($existing) { Assert-Column $existing $Definition; return }
    if (-not $Provision) { throw "Missing column: $($Definition.Table).$($Definition.Logical)" }
    switch ($Definition.Kind) {
        'Text' { $attribute = [Microsoft.Xrm.Sdk.Metadata.StringAttributeMetadata]::new(); $attribute.MaxLength = $Definition.Extra; $attribute.FormatName = [Microsoft.Xrm.Sdk.Metadata.StringFormatName]::Text }
        'Memo' { $attribute = [Microsoft.Xrm.Sdk.Metadata.MemoAttributeMetadata]::new(); $attribute.MaxLength = $Definition.Extra }
        'DateOnly' { $attribute = [Microsoft.Xrm.Sdk.Metadata.DateTimeAttributeMetadata]::new(); $attribute.Format = [Microsoft.Xrm.Sdk.Metadata.DateTimeFormat]::DateOnly; $behavior = [Microsoft.Xrm.Sdk.Metadata.DateTimeBehavior]::new(); $behavior.Value = 'DateOnly'; $attribute.DateTimeBehavior = $behavior }
        'DateTime' { $attribute = [Microsoft.Xrm.Sdk.Metadata.DateTimeAttributeMetadata]::new(); $attribute.Format = [Microsoft.Xrm.Sdk.Metadata.DateTimeFormat]::DateAndTime; $behavior = [Microsoft.Xrm.Sdk.Metadata.DateTimeBehavior]::new(); $behavior.Value = 'TimeZoneIndependent'; $attribute.DateTimeBehavior = $behavior }
        'Decimal' { $attribute = [Microsoft.Xrm.Sdk.Metadata.DecimalAttributeMetadata]::new(); $attribute.MinValue = [decimal]$Definition.Extra[0]; $attribute.MaxValue = [decimal]$Definition.Extra[1]; $attribute.Precision = [int]$Definition.Extra[2] }
        'Integer' { $attribute = [Microsoft.Xrm.Sdk.Metadata.IntegerAttributeMetadata]::new(); $attribute.MinValue = [int]$Definition.Extra[0]; $attribute.MaxValue = [int]$Definition.Extra[1] }
        'Boolean' { $attribute = [Microsoft.Xrm.Sdk.Metadata.BooleanAttributeMetadata]::new(); $attribute.DefaultValue = [bool]$Definition.Extra; $attribute.OptionSet = [Microsoft.Xrm.Sdk.Metadata.BooleanOptionSetMetadata]::new([Microsoft.Xrm.Sdk.Metadata.OptionMetadata]::new((New-Label 'Yes'), 1), [Microsoft.Xrm.Sdk.Metadata.OptionMetadata]::new((New-Label 'No'), 0)) }
        default { throw "Unsupported column kind $($Definition.Kind)." }
    }
    $attribute.SchemaName = $Definition.Schema
    $attribute.DisplayName = New-Label $Definition.Display
    $attribute.RequiredLevel = New-Required $Definition.Required
    $request = [Microsoft.Xrm.Sdk.Messages.CreateAttributeRequest]::new()
    $request.EntityName = $Definition.Table
    $request.Attribute = $attribute
    $request.SolutionUniqueName = $SolutionUniqueName
    $Service.Execute($request) | Out-Null
    Write-Output "Created column $($Definition.Table).$($Definition.Logical)"
}
function Ensure-Lookup($Service, $Definition, [bool]$Provision) {
    $existing = Get-Attribute $Service $Definition.Table $Definition.Logical
    if ($existing) {
        Require ([string]$existing.AttributeType -eq 'Lookup') "Conflict: $($Definition.Table).$($Definition.Logical) must be a lookup."
        Require ($existing.Targets -contains 'gr_mechanic') "Conflict: $($Definition.Table).$($Definition.Logical) must target Staff."
        return
    }
    if (-not $Provision) { throw "Missing lookup: $($Definition.Table).$($Definition.Logical)" }
    $relationship = [Microsoft.Xrm.Sdk.Metadata.OneToManyRelationshipMetadata]::new()
    $relationship.SchemaName = $Definition.Relationship
    $relationship.ReferencedEntity = 'gr_mechanic'
    $relationship.ReferencingEntity = $Definition.Table
    $lookup = [Microsoft.Xrm.Sdk.Metadata.LookupAttributeMetadata]::new()
    $lookup.SchemaName = $Definition.Schema
    $lookup.DisplayName = New-Label 'Staff'
    $lookup.RequiredLevel = New-Required $true
    $request = [Microsoft.Xrm.Sdk.Messages.CreateOneToManyRequest]::new()
    $request.OneToManyRelationship = $relationship
    $request.Lookup = $lookup
    $request.SolutionUniqueName = $SolutionUniqueName
    $Service.Execute($request) | Out-Null
    Write-Output "Created lookup $($Definition.Table).$($Definition.Logical)"
}
function Ensure-Key($Service, $Definition, [bool]$Provision) {
    $entity = Get-Entity $Service $Definition.Table
    $existing = @($entity.Keys | Where-Object { [string]$_.SchemaName -ieq $Definition.Schema })
    if ($existing.Count -eq 1) {
        Require ((@($existing[0].KeyAttributes) -join ',') -eq (@($Definition.Columns) -join ',')) "Conflict: key $($Definition.Schema) columns."
        return
    }
    if ($existing.Count -gt 1) { throw "Duplicate key metadata: $($Definition.Schema)" }
    if (-not $Provision) { throw "Missing alternate key: $($Definition.Schema)" }
    $key = [Microsoft.Xrm.Sdk.Metadata.EntityKeyMetadata]::new()
    $key.SchemaName = $Definition.Schema
    $key.DisplayName = New-Label ($Definition.Schema -replace '^gr_', '' -replace '_', ' ')
    $key.KeyAttributes = [string[]]$Definition.Columns
    $request = [Microsoft.Xrm.Sdk.Messages.CreateEntityKeyRequest]::new()
    $request.EntityName = $Definition.Table
    $request.EntityKey = $key
    $request.SolutionUniqueName = $SolutionUniqueName
    $Service.Execute($request) | Out-Null
    Write-Output "Created alternate key $($Definition.Schema)"
}
function Publish-Tables($Service) {
    $xml = ($tables | ForEach-Object { "<entity>$($_.Logical)</entity>" }) -join ''
    $request = [Microsoft.Crm.Sdk.Messages.PublishXmlRequest]::new()
    $request.ParameterXml = "<importexportxml><entities>$xml</entities></importexportxml>"
    $Service.Execute($request) | Out-Null
}
function Get-Role($Service, [string]$RoleName) {
    $query = [Microsoft.Xrm.Sdk.Query.QueryExpression]::new('role')
    $query.ColumnSet = [Microsoft.Xrm.Sdk.Query.ColumnSet]::new('roleid', 'name', 'ismanaged')
    $query.Criteria.AddCondition('name', [Microsoft.Xrm.Sdk.Query.ConditionOperator]::Equal, $RoleName)
    @($Service.RetrieveMultiple($query).Entities)
}
function Ensure-RolePrivileges($Service, [string]$RoleName, [string[]]$PrivilegeNames, [bool]$Provision) {
    $roles = @(Get-Role $Service $RoleName)
    Require ($roles.Count -eq 1) "Expected exactly one role named $RoleName."
    Require (-not [bool]$roles[0]['ismanaged']) "Role $RoleName must be unmanaged."
    $query = [Microsoft.Xrm.Sdk.Query.QueryExpression]::new('privilege')
    $query.ColumnSet = [Microsoft.Xrm.Sdk.Query.ColumnSet]::new('name')
    $query.Criteria.AddCondition('name', [Microsoft.Xrm.Sdk.Query.ConditionOperator]::In, [object[]]$PrivilegeNames)
    $metadata = @($Service.RetrieveMultiple($query).Entities)
    $metadataNames = @($metadata | ForEach-Object { [string]$_['name'] })
    $missingMetadata = @($PrivilegeNames | Where-Object { $metadataNames -notcontains $_ })
    Require ($missingMetadata.Count -eq 0) "Missing generated privileges: $($missingMetadata -join ', ')."
    $request = [Microsoft.Crm.Sdk.Messages.RetrieveRolePrivilegesRoleRequest]::new()
    $request.RoleId = $roles[0].Id
    $current = @($Service.Execute($request).RolePrivileges)
    $add = [Collections.Generic.List[Microsoft.Crm.Sdk.Messages.RolePrivilege]]::new()
    foreach ($name in $PrivilegeNames) {
        $privilege = $metadata | Where-Object { [string]$_['name'] -ieq $name } | Select-Object -First 1
        $held = $current | Where-Object PrivilegeId -eq $privilege.Id | Select-Object -First 1
        if ($held) { Require ([string]$held.Depth -eq 'Global') "Privilege $name on $RoleName must be organization depth."; continue }
        if (-not $Provision) { throw "Missing role privilege: $RoleName / $name" }
        $grant = [Microsoft.Crm.Sdk.Messages.RolePrivilege]::new()
        $grant.PrivilegeId = $privilege.Id
        $grant.Depth = 'Global'
        $add.Add($grant)
    }
    if ($add.Count) {
        $grantRequest = [Microsoft.Crm.Sdk.Messages.AddPrivilegesRoleRequest]::new()
        $grantRequest.RoleId = $roles[0].Id
        $grantRequest.Privileges = $add.ToArray()
        $Service.Execute($grantRequest) | Out-Null
        Write-Output "Granted $($add.Count) privileges to $RoleName."
    }
}
function Ensure-Security($Service, [bool]$Provision) {
    $readPrivileges = @('prvReadgr_GreenTreeTimesheetLine', 'prvReadgr_GreenTreeJobLabour')
    Ensure-RolePrivileges $Service 'Service Operations' $readPrivileges $Provision
    $officeRoles = @(Get-Role $Service 'Service Operations - Office Admin')
    if ($officeRoles.Count -eq 1) { Ensure-RolePrivileges $Service 'Service Operations - Office Admin' $readPrivileges $Provision }
    $writerPrivileges = @()
    foreach ($table in @('gr_GreenTreeTimesheetLine', 'gr_GreenTreeJobLabour')) {
        foreach ($operation in @('Create', 'Read', 'Write', 'Delete', 'Append', 'AppendTo')) { $writerPrivileges += "prv$operation$table" }
    }
    $writerPrivileges += @('prvReadgr_Mechanic', 'prvAppendTogr_Mechanic')
    Ensure-RolePrivileges $Service 'Service Operations GreenTree Sync' $writerPrivileges $Provision
}
function Ensure-Contract($Service, [bool]$Provision) {
    foreach ($table in $tables) { Ensure-Table $Service $table $Provision }
    foreach ($column in $columns) { Ensure-Column $Service $column $Provision }
    foreach ($lookup in $lookups) { Ensure-Lookup $Service $lookup $Provision }
    if ($Provision) { Publish-Tables $Service }
    foreach ($key in $keys) { Ensure-Key $Service $key $Provision }
    if ($Provision) { Publish-Tables $Service }
    Ensure-Security $Service $Provision
}

Import-Sdk
$service = Connect-Dataverse
try {
    if ($Mode -eq 'Inspect') {
        foreach ($table in $tables) {
            $entity = Get-Entity $service $table.Logical
            [pscustomobject]@{ Table = $table.Logical; Exists = ($null -ne $entity); Ownership = if ($entity) { [string]$entity.OwnershipType } else { $null } }
        }
    } else {
        Ensure-Contract $service ($Mode -eq 'Provision')
        if ($Mode -eq 'Provision') { Ensure-Contract $service $false }
        Write-Output $(if ($Mode -eq 'Provision') { 'GreenTree timesheet schema provisioned and verified successfully.' } else { 'GreenTree timesheet schema verified successfully.' })
    }
} finally { if ($service -is [IDisposable]) { $service.Dispose() } }
