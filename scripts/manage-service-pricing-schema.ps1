param(
    [ValidateSet('Inspect', 'Provision', 'Verify')]
    [string]$Mode = 'Inspect',
    [string]$EnvironmentUrl = 'https://org0d4246d7.crm6.dynamics.com',
    [string]$SolutionUniqueName = 'ServiceOperationsNew',
    [string]$UserName,
    [ValidateSet('Never', 'Auto')]
    [string]$LoginPrompt = 'Never',
    [switch]$ValidateDefinition
)

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest

$tables = @(
    @{ Schema='gr_ServiceFamily'; Display='Service Family'; Collection='Service Families' },
    @{ Schema='gr_ServiceFamilyModel'; Display='Service Family Model'; Collection='Service Family Models' },
    @{ Schema='gr_ServiceLevel'; Display='Service Level'; Collection='Service Levels' },
    @{ Schema='gr_ServiceLevelLine'; Display='Service Level Line'; Collection='Service Level Lines' },
    @{ Schema='gr_ServiceLevelInheritance'; Display='Service Level Inheritance'; Collection='Service Level Inheritances' }
)

function C([string]$Entity,[string]$Schema,[string]$Display,[string]$Kind,[bool]$Required=$false,$Extra=$null) {
    @{ Entity=$Entity; Schema=$Schema; Display=$Display; Kind=$Kind; Required=$Required; Extra=$Extra }
}

$columns = @(
    C 'gr_pricingitem' 'gr_TyreSize' 'Tyre Size' String $false 100
    C 'gr_pricingitem' 'gr_TyreType' 'Tyre Type' Choice $false @('Non-marking standard','Black standard','Non-marking click','Black click')
    C 'gr_pricingitem' 'gr_CostPrice' 'Cost Price' Money
    C 'gr_pricingitem' 'gr_CostRecordedOn' 'Cost Recorded On' DateOnly
    C 'gr_pricingitem' 'gr_MarginPercent' 'Margin Percent' Decimal $false @(0,1000,2)
    C 'gr_servicefamily' 'gr_SortOrder' 'Sort Order' Integer $false @(0,100000)
    C 'gr_servicefamilymodel' 'gr_SortOrder' 'Sort Order' Integer $true @(0,100000)
    C 'gr_servicelevel' 'gr_CustomerCoverage' 'Customer Coverage' Memo $false 10000
    C 'gr_servicelevel' 'gr_CustomerExclusions' 'Customer Exclusions' Memo $false 10000
    C 'gr_servicelevel' 'gr_PriceMethod' 'Price Method' Choice $true @('Calculated total','Fixed package price','Percentage discount')
    C 'gr_servicelevel' 'gr_FixedPrice' 'Fixed Price' Money
    C 'gr_servicelevel' 'gr_DiscountPercent' 'Discount Percent' Decimal $false @(0,100,2)
    C 'gr_servicelevel' 'gr_SortOrder' 'Sort Order' Integer $true @(0,100000)
    C 'gr_servicelevelline' 'gr_Description' 'Description' Memo $false 10000
    C 'gr_servicelevelline' 'gr_Quantity' 'Quantity' Decimal $true @(0.01,1000000,4)
    C 'gr_servicelevelline' 'gr_UnitPriceOverride' 'Unit Price Override' Money
    C 'gr_servicelevelline' 'gr_SortOrder' 'Sort Order' Integer $true @(0,100000)
    C 'gr_servicelevelinheritance' 'gr_SortOrder' 'Sort Order' Integer $true @(0,100000)
)

function L([string]$From,[string]$Schema,[string]$Display,[string]$To,[string]$Relationship,[bool]$Required=$false,[string]$Delete='Restrict') {
    @{ From=$From; Schema=$Schema; Display=$Display; To=$To; Relationship=$Relationship; Required=$Required; Delete=$Delete }
}

$lookups = @(
    L 'gr_servicefamilymodel' 'gr_ServiceFamily' 'Service Family' 'gr_servicefamily' 'gr_servicefamily_ServiceFamilyModel_gr_servicefamilymodel' $true 'Cascade'
    L 'gr_servicelevel' 'gr_ServiceFamily' 'Service Family' 'gr_servicefamily' 'gr_servicefamily_ServiceLevel_gr_servicelevel' $true 'Cascade'
    L 'gr_servicelevelline' 'gr_ServiceLevel' 'Service Level' 'gr_servicelevel' 'gr_servicelevel_ServiceLevelLine_gr_servicelevelline' $true 'Cascade'
    L 'gr_servicelevelline' 'gr_PricingItem' 'Pricing Item' 'gr_pricingitem' 'gr_pricingitem_ServiceLevelLine_gr_servicelevelline' $true 'Restrict'
    L 'gr_servicelevelinheritance' 'gr_ServiceLevel' 'Service Level' 'gr_servicelevel' 'gr_servicelevel_ReceivingInheritance_gr_servicelevelinheritance' $true 'Cascade'
    L 'gr_servicelevelinheritance' 'gr_InheritedLevel' 'Inherited Level' 'gr_servicelevel' 'gr_servicelevel_SourceInheritance_gr_servicelevelinheritance' $true 'Restrict'
)

$keys = @(
    @{ Entity='gr_pricingitem'; Schema='gr_PricingItem_TyreSizeType_Key'; Attributes=@('gr_tyresize','gr_tyretype') }
    @{ Entity='gr_servicelevelinheritance'; Schema='gr_ServiceLevelInheritance_LevelPair_Key'; Attributes=@('gr_servicelevel','gr_inheritedlevel') }
)

if (($tables.Schema | Sort-Object -Unique).Count -ne $tables.Count -or ($lookups.Relationship | Sort-Object -Unique).Count -ne $lookups.Count) {
    throw 'Service Pricing schema definition contains duplicate table or relationship names.'
}
if ($ValidateDefinition) {
    Write-Output 'Service Pricing schema definition is valid. No connection was created.'
    return
}

function New-Label([string]$Text) { [Microsoft.Xrm.Sdk.Label]::new($Text,1033) }
function New-Required([bool]$Required) {
    [Microsoft.Xrm.Sdk.Metadata.AttributeRequiredLevelManagedProperty]::new(
        $(if($Required){[Microsoft.Xrm.Sdk.Metadata.AttributeRequiredLevel]::ApplicationRequired}else{[Microsoft.Xrm.Sdk.Metadata.AttributeRequiredLevel]::None})
    )
}
function Get-ToolsPath {
    $root=Join-Path $env:LOCALAPPDATA 'Microsoft\PowerAppsCLI'
    $path=Get-ChildItem $root -Directory -Filter 'Microsoft.PowerApps.CLI.*' | Sort-Object Name -Descending |
        ForEach-Object { Join-Path $_.FullName 'tools' } | Where-Object { Test-Path (Join-Path $_ 'Microsoft.Xrm.Sdk.dll') } | Select-Object -First 1
    if(-not $path){throw 'Power Apps CLI SDK assemblies were not found.'}
    $path
}
function Import-Sdk {
    $path=Get-ToolsPath
    'Microsoft.Xrm.Sdk.dll','Microsoft.Crm.Sdk.Proxy.dll','Microsoft.Xrm.Tooling.Connector.dll' |
        ForEach-Object { [Reflection.Assembly]::LoadFrom((Join-Path $path $_)) | Out-Null }
}
function Connect-Dataverse {
    $connection="AuthType=OAuth;Url=$($EnvironmentUrl.TrimEnd('/'));AppId=51f81489-12ee-4a9e-aaae-a2591f45987d;RedirectUri=app://58145B91-0C36-4500-8554-080854F2AC97;LoginPrompt=$LoginPrompt"
    if($UserName){$connection+=";UserName=$UserName"}
    $client=[Microsoft.Xrm.Tooling.Connector.CrmServiceClient]::new($connection)
    if(-not $client.IsReady){throw "Dataverse sign-in failed: $($client.LastCrmError)"}
    $client
}
function Get-Entity($Service,[string]$Name) {
    $request=[Microsoft.Xrm.Sdk.Messages.RetrieveEntityRequest]::new()
    $request.LogicalName=$Name
    $request.EntityFilters=[Microsoft.Xrm.Sdk.Metadata.EntityFilters]::All
    try{$Service.Execute($request).EntityMetadata}catch{if($_.Exception.Message -match 'not found|does not exist|Could not find'){return $null};throw}
}
function Get-Attribute($Service,[string]$Entity,[string]$Name) {
    $request=[Microsoft.Xrm.Sdk.Messages.RetrieveAttributeRequest]::new()
    $request.EntityLogicalName=$Entity
    $request.LogicalName=$Name
    $request.RetrieveAsIfPublished=$true
    try{$Service.Execute($request).AttributeMetadata}catch{if($_.Exception.Message -match 'not found|does not exist|Could not find'){return $null};throw}
}
function Ensure-Table($Service,$Definition,[bool]$Provision) {
    $logical=$Definition.Schema.ToLowerInvariant()
    $existing=Get-Entity $Service $logical
    if($existing){
        if($existing.PrimaryNameAttribute -ne 'gr_name'){throw "Conflict: $logical primary name is not gr_name."}
        return
    }
    if(-not $Provision){throw "Missing table: $logical"}
    $entity=[Microsoft.Xrm.Sdk.Metadata.EntityMetadata]::new()
    $entity.SchemaName=$Definition.Schema
    $entity.DisplayName=New-Label $Definition.Display
    $entity.DisplayCollectionName=New-Label $Definition.Collection
    $entity.OwnershipType=[Microsoft.Xrm.Sdk.Metadata.OwnershipTypes]::UserOwned
    $entity.IsActivity=$false
    $primary=[Microsoft.Xrm.Sdk.Metadata.StringAttributeMetadata]::new()
    $primary.SchemaName='gr_Name'
    $primary.DisplayName=New-Label 'Name'
    $primary.MaxLength=200
    $primary.RequiredLevel=New-Required $true
    $request=[Microsoft.Xrm.Sdk.Messages.CreateEntityRequest]::new()
    $request.Entity=$entity
    $request.PrimaryAttribute=$primary
    $request.SolutionUniqueName=$SolutionUniqueName
    $Service.Execute($request)|Out-Null
    Write-Output "Created table $logical"
}
function Ensure-Column($Service,$Definition,[bool]$Provision) {
    $logical=$Definition.Schema.ToLowerInvariant()
    $existing=Get-Attribute $Service $Definition.Entity $logical
    $expected=@{Integer='Integer';Memo='Memo';Choice='Picklist';Money='Money';Decimal='Decimal';String='String';DateOnly='DateTime'}[$Definition.Kind]
    if($existing){
        if([string]$existing.AttributeType -ne $expected){throw "Conflict: $($Definition.Entity).$logical must be $expected."}
        if($Definition.Kind -eq 'Choice'){
            $actual=@($existing.OptionSet.Options|Sort-Object Value)
            if($actual.Count-ne $Definition.Extra.Count){throw "Conflict: $($Definition.Entity).$logical choice count."}
            for($index=0;$index-lt$Definition.Extra.Count;$index++){
                if($actual[$index].Value-ne 122830000+$index -or [string]$actual[$index].Label.UserLocalizedLabel.Label-ne[string]$Definition.Extra[$index]){throw "Conflict: $($Definition.Entity).$logical choice option $index."}
            }
        }
        return
    }
    if(-not $Provision){throw "Missing column: $($Definition.Entity).$logical"}
    switch($Definition.Kind){
        Integer {$attribute=[Microsoft.Xrm.Sdk.Metadata.IntegerAttributeMetadata]::new();$attribute.MinValue=[int]$Definition.Extra[0];$attribute.MaxValue=[int]$Definition.Extra[1];$attribute.Format=[Microsoft.Xrm.Sdk.Metadata.IntegerFormat]::None}
        Memo {$attribute=[Microsoft.Xrm.Sdk.Metadata.MemoAttributeMetadata]::new();$attribute.MaxLength=[int]$Definition.Extra}
        String {$attribute=[Microsoft.Xrm.Sdk.Metadata.StringAttributeMetadata]::new();$attribute.MaxLength=[int]$Definition.Extra}
        Choice {$attribute=[Microsoft.Xrm.Sdk.Metadata.PicklistAttributeMetadata]::new();$attribute.OptionSet=[Microsoft.Xrm.Sdk.Metadata.OptionSetMetadata]::new();$attribute.OptionSet.IsGlobal=$false;for($index=0;$index-lt$Definition.Extra.Count;$index++){$attribute.OptionSet.Options.Add([Microsoft.Xrm.Sdk.Metadata.OptionMetadata]::new((New-Label $Definition.Extra[$index]),122830000+$index))}}
        Money {$attribute=[Microsoft.Xrm.Sdk.Metadata.MoneyAttributeMetadata]::new();$attribute.MinValue=[double]0;$attribute.MaxValue=[double]100000000000;$attribute.Precision=2}
        Decimal {$attribute=[Microsoft.Xrm.Sdk.Metadata.DecimalAttributeMetadata]::new();$attribute.MinValue=[decimal]$Definition.Extra[0];$attribute.MaxValue=[decimal]$Definition.Extra[1];$attribute.Precision=[int]$Definition.Extra[2]}
        DateOnly {$attribute=[Microsoft.Xrm.Sdk.Metadata.DateTimeAttributeMetadata]::new();$attribute.Format=[Microsoft.Xrm.Sdk.Metadata.DateTimeFormat]::DateOnly;$attribute.DateTimeBehavior=[Microsoft.Xrm.Sdk.Metadata.DateTimeBehavior]::DateOnly}
    }
    $attribute.SchemaName=$Definition.Schema
    $attribute.DisplayName=New-Label $Definition.Display
    $attribute.RequiredLevel=New-Required $Definition.Required
    $request=[Microsoft.Xrm.Sdk.Messages.CreateAttributeRequest]::new()
    $request.EntityName=$Definition.Entity
    $request.Attribute=$attribute
    $request.SolutionUniqueName=$SolutionUniqueName
    $Service.Execute($request)|Out-Null
    Write-Output "Created column $($Definition.Entity).$logical"
}
function New-Cascade([string]$Delete) {
    $configuration=[Microsoft.Xrm.Sdk.Metadata.CascadeConfiguration]::new()
    $configuration.Assign='NoCascade';$configuration.Share='NoCascade';$configuration.Unshare='NoCascade';$configuration.Reparent='NoCascade';$configuration.Merge='NoCascade';$configuration.Delete=$Delete
    $configuration
}
function Ensure-Lookup($Service,$Definition,[bool]$Provision) {
    $logical=$Definition.Schema.ToLowerInvariant()
    $existing=Get-Attribute $Service $Definition.From $logical
    if($existing){
        if([string]$existing.AttributeType -ne 'Lookup' -or @($existing.Targets) -notcontains $Definition.To){throw "Conflict: $($Definition.From).$logical lookup target."}
        return
    }
    if(-not $Provision){throw "Missing lookup: $($Definition.From).$logical"}
    $lookup=[Microsoft.Xrm.Sdk.Metadata.LookupAttributeMetadata]::new()
    $lookup.SchemaName=$Definition.Schema
    $lookup.DisplayName=New-Label $Definition.Display
    $lookup.RequiredLevel=New-Required $Definition.Required
    $relationship=[Microsoft.Xrm.Sdk.Metadata.OneToManyRelationshipMetadata]::new()
    $relationship.SchemaName=$Definition.Relationship
    $relationship.ReferencedEntity=$Definition.To
    $relationship.ReferencingEntity=$Definition.From
    $relationship.ReferencingEntityNavigationPropertyName=$Definition.Schema
    $relationship.ReferencedEntityNavigationPropertyName="$($Definition.To)_$($Definition.From)_$logical"
    $relationship.CascadeConfiguration=New-Cascade $Definition.Delete
    $request=[Microsoft.Xrm.Sdk.Messages.CreateOneToManyRequest]::new()
    $request.Lookup=$lookup
    $request.OneToManyRelationship=$relationship
    $request.SolutionUniqueName=$SolutionUniqueName
    $Service.Execute($request)|Out-Null
    Write-Output "Created lookup $($Definition.From).$logical"
}
function Ensure-Key($Service,$Definition,[bool]$Provision) {
    $entity=Get-Entity $Service $Definition.Entity
    $logical=$Definition.Schema.ToLowerInvariant()
    $existing=@($entity.Keys|Where-Object LogicalName -eq $logical)
    if($existing.Count){
        if((@($existing[0].KeyAttributes|Sort-Object)-join ',') -ne (@($Definition.Attributes|Sort-Object)-join ',')){throw "Conflict: key $logical"}
        return
    }
    if(-not $Provision){throw "Missing key: $logical"}
    $key=[Microsoft.Xrm.Sdk.Metadata.EntityKeyMetadata]::new()
    $key.SchemaName=$Definition.Schema
    $key.DisplayName=New-Label $Definition.Schema
    $key.KeyAttributes=$Definition.Attributes
    $request=[Microsoft.Xrm.Sdk.Messages.CreateEntityKeyRequest]::new()
    $request.EntityName=$Definition.Entity
    $request.EntityKey=$key
    $request.SolutionUniqueName=$SolutionUniqueName
    $Service.Execute($request)|Out-Null
    Write-Output "Created key $logical"
}
function Ensure-PricingCategoryOption($Service,[string]$Entity,[int]$Value,[string]$Label,[bool]$Provision) {
    $attribute=Get-Attribute $Service $Entity 'gr_category'
    if(-not $attribute -or [string]$attribute.AttributeType -ne 'Picklist'){throw "$Entity.gr_category must be an existing Choice."}
    $byValue=@($attribute.OptionSet.Options|Where-Object Value -eq $Value)
    $byLabel=@($attribute.OptionSet.Options|Where-Object {[string]$_.Label.UserLocalizedLabel.Label -eq $Label})
    if($byValue.Count -eq 1 -and [string]$byValue[0].Label.UserLocalizedLabel.Label -eq $Label){return}
    if($byValue.Count -or $byLabel.Count){throw "Conflict: $Entity.gr_category cannot add $Label as $Value."}
    if(-not $Provision){throw "Missing $Label option on $Entity.gr_category"}
    $request=[Microsoft.Xrm.Sdk.Messages.InsertOptionValueRequest]::new()
    if($attribute.OptionSet.IsGlobal){
        $request.OptionSetName=[string]$attribute.OptionSet.Name
    } else {
        $request.EntityLogicalName=$Entity
        $request.AttributeLogicalName='gr_category'
    }
    $request.Value=$Value
    $request.Label=New-Label $Label
    $request.SolutionUniqueName=$SolutionUniqueName
    $Service.Execute($request)|Out-Null
    Write-Output "Added $Label to $Entity.gr_category"
}
function Publish-All($Service) {
    $entityNames=@($tables.Schema|ForEach-Object{$_.ToLowerInvariant()}) + @('gr_pricingitem','gr_quoteline')
    $xml=($entityNames|ForEach-Object{"<entity>$_</entity>"}) -join ''
    $request=[Microsoft.Crm.Sdk.Messages.PublishXmlRequest]::new()
    $request.ParameterXml="<importexportxml><entities>$xml</entities></importexportxml>"
    $Service.Execute($request)|Out-Null
}
function Ensure-ServiceOperationsReadPrivileges($Service,[bool]$Provision) {
    $query=[Microsoft.Xrm.Sdk.Query.QueryExpression]::new('role')
    $query.ColumnSet=[Microsoft.Xrm.Sdk.Query.ColumnSet]::new('roleid','name','ismanaged')
    $query.Criteria.AddCondition('name',[Microsoft.Xrm.Sdk.Query.ConditionOperator]::Equal,'Service Operations')
    $roles=@($Service.RetrieveMultiple($query).Entities)
    if($roles.Count-ne 1 -or [bool]$roles[0]['ismanaged']){throw 'Expected exactly one unmanaged Service Operations role.'}
    # Service Coordinators consume approved packages while building Quotes, so the shared role
    # retains read-only access. Mutation rights are owned by the separately managed Service
    # Pricing Manager role; never add them here again.
    $names=@($tables|ForEach-Object{"prvRead$($_.Schema)"})
    $privilegeQuery=[Microsoft.Xrm.Sdk.Query.QueryExpression]::new('privilege')
    $privilegeQuery.ColumnSet=[Microsoft.Xrm.Sdk.Query.ColumnSet]::new('name')
    $privilegeQuery.Criteria.AddCondition('name',[Microsoft.Xrm.Sdk.Query.ConditionOperator]::In,[object[]]$names)
    $metadata=@($Service.RetrieveMultiple($privilegeQuery).Entities)
    if($metadata.Count-ne $names.Count){throw 'Generated Service Pricing privileges are incomplete.'}
    $request=[Microsoft.Crm.Sdk.Messages.RetrieveRolePrivilegesRoleRequest]::new();$request.RoleId=$roles[0].Id
    $current=@($Service.Execute($request).RolePrivileges)
    $add=[Collections.Generic.List[Microsoft.Crm.Sdk.Messages.RolePrivilege]]::new()
    foreach($name in $names){
        $privilege=$metadata|Where-Object{[string]$_['name']-ieq$name}|Select-Object -First 1
        $have=$current|Where-Object PrivilegeId -eq $privilege.Id|Select-Object -First 1
        if($have){if([string]$have.Depth-ne 'Global'){throw "Privilege $name must have organization depth."}}
        elseif($Provision){$grant=[Microsoft.Crm.Sdk.Messages.RolePrivilege]::new();$grant.PrivilegeId=$privilege.Id;$grant.Depth='Global';$add.Add($grant)}
        else{throw "Missing Service Operations read privilege: $name"}
    }
    if($add.Count){$grantRequest=[Microsoft.Crm.Sdk.Messages.AddPrivilegesRoleRequest]::new();$grantRequest.RoleId=$roles[0].Id;$grantRequest.Privileges=$add.ToArray();$Service.Execute($grantRequest)|Out-Null;Write-Output "Granted $($add.Count) read-only Service Pricing privileges."}
}
function Ensure-Contract($Service,[bool]$Provision) {
    foreach($table in $tables){Ensure-Table $Service $table $Provision}
    foreach($column in $columns){Ensure-Column $Service $column $Provision}
    foreach($lookup in $lookups){Ensure-Lookup $Service $lookup $Provision}
    foreach($entity in 'gr_pricingitem','gr_quoteline'){
        Ensure-PricingCategoryOption $Service $entity 122830006 'Fluids' $Provision
        Ensure-PricingCategoryOption $Service $entity 122830007 'Tyres' $Provision
    }
    if($Provision){Publish-All $Service}
    foreach($key in $keys){Ensure-Key $Service $key $Provision}
    if($Provision){Publish-All $Service}
    Ensure-ServiceOperationsReadPrivileges $Service $Provision
}

Import-Sdk
$service=Connect-Dataverse
try {
    if($Mode -eq 'Inspect'){
        foreach($table in $tables){$entity=Get-Entity $service $table.Schema.ToLowerInvariant();[pscustomobject]@{Table=$table.Schema.ToLowerInvariant();Exists=($null-ne$entity);Ownership=if($entity){[string]$entity.OwnershipType}else{$null}}}
    } elseif($Mode -eq 'Provision'){
        Ensure-Contract $service $true
        Ensure-Contract $service $false
        Write-Output 'Service Pricing schema, Fluids and Tyres categories, and Service Operations read privileges provisioned and verified.'
    } else {
        Ensure-Contract $service $false
        Write-Output 'Service Pricing schema and shared read privileges verified.'
    }
} finally {
    if($service -is [IDisposable]){$service.Dispose()}
}
