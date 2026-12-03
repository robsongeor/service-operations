param(
    [ValidateSet('Plan', 'Apply', 'Verify')]
    [string]$Mode = 'Plan',
    [string]$EnvironmentUrl = 'https://org0d4246d7.crm6.dynamics.com',
    [string]$OperatorUpn = 'georger@liftrucks.co.nz',
    [string]$TargetUpn = 'jessamynb@liftrucks.co.nz'
)

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest

$tenantId = 'a348f38c-33d0-4ce9-a0df-6a66cc0562a1'
$applicationObjectId = 'e92b67d2-7fce-4e0f-a511-f6b111afc2fa'
$applicationClientId = '9e9edbea-dfee-4995-aa1f-e9d10d16e093'
$enterpriseApplicationId = '2026a5a5-70a4-43fb-bc61-f4de80c3f550'
$quoteRoleId = '785b718c-e0b1-4dff-a3d2-7eebcdf16e4a'
$quoteRoleValue = 'ServiceOperations.QuoteCreator'
$dataverseRoleName = 'Service Operations - Quote Creator'

$requiredPrivileges = @(
    'prvCreategr_Quote', 'prvReadgr_Quote', 'prvWritegr_Quote', 'prvDeletegr_Quote', 'prvAppendgr_Quote', 'prvAppendTogr_Quote',
    'prvCreategr_QuoteLine', 'prvReadgr_QuoteLine', 'prvWritegr_QuoteLine', 'prvDeletegr_QuoteLine', 'prvAppendgr_QuoteLine', 'prvAppendTogr_QuoteLine',
    'prvReadgr_PricingItem', 'prvAppendTogr_PricingItem',
    'prvReadgr_ServiceFamily', 'prvReadgr_ServiceFamilyModel', 'prvReadgr_ServiceLevel',
    'prvReadgr_ServiceLevelInheritance', 'prvReadgr_ServiceLevelLine'
)

function Require([bool]$Condition, [string]$Message) {
    if (-not $Condition) { throw $Message }
}

function Get-AzToken([string]$Resource) {
    $json = & az account get-access-token --resource $Resource --tenant $tenantId --output json
    Require ($LASTEXITCODE -eq 0 -and -not [string]::IsNullOrWhiteSpace(($json -join "`n"))) "Azure CLI could not obtain a token for $Resource."
    $token = [string](($json -join "`n" | ConvertFrom-Json).accessToken)
    Require (-not [string]::IsNullOrWhiteSpace($token)) "Azure CLI returned an empty token for $Resource."
    $token
}

function Escape-ODataString([string]$Value) { $Value.Replace("'", "''") }

$graphHeaders = @{
    Authorization = "Bearer $(Get-AzToken 'https://graph.microsoft.com/')"
    Accept = 'application/json'
}
$graphRoot = 'https://graph.microsoft.com/v1.0'

function Invoke-Graph([string]$Method, [string]$Path, $Body = $null) {
    $parameters = @{
        Method = $Method
        Uri = "$graphRoot/$Path"
        Headers = $graphHeaders
    }
    if ($null -ne $Body) {
        $parameters.ContentType = 'application/json'
        $parameters.Body = $Body | ConvertTo-Json -Depth 12
    }
    Invoke-RestMethod @parameters
}

$application = Invoke-Graph GET "applications/$applicationObjectId`?`$select=id,appId,displayName,appRoles"
Require ([string]$application.appId -eq $applicationClientId) 'The Entra application object does not match the reviewed client ID.'
$servicePrincipal = Invoke-Graph GET "servicePrincipals/$enterpriseApplicationId`?`$select=id,appId,displayName,appRoles"
Require ([string]$servicePrincipal.appId -eq $applicationClientId) 'The enterprise application does not match the reviewed client ID.'
$target = Invoke-Graph GET "users/$([Uri]::EscapeDataString($TargetUpn))`?`$select=id,userPrincipalName,displayName,accountEnabled"
Require ([string]$target.userPrincipalName -ieq $TargetUpn) 'Resolved Entra user does not match the requested target UPN.'
Require ([bool]$target.accountEnabled) 'The target Entra user is disabled.'

$appRoles = @($application.appRoles)
$quoteRoleDefinitions = @($appRoles | Where-Object { [string]$_.value -ceq $quoteRoleValue })
Require ($quoteRoleDefinitions.Count -le 1) 'Duplicate Quote Creator application-role definitions found.'
if ($quoteRoleDefinitions.Count -eq 1) {
    Require ([string]$quoteRoleDefinitions[0].id -eq $quoteRoleId) 'The Quote Creator application role uses an unexpected immutable ID.'
    Require ([bool]$quoteRoleDefinitions[0].isEnabled) 'The Quote Creator application role is disabled.'
    Require (@($quoteRoleDefinitions[0].allowedMemberTypes) -contains 'User') 'The Quote Creator application role is not assignable to users.'
}

$targetAssignments = @((Invoke-Graph GET "users/$($target.id)/appRoleAssignments").value | Where-Object { [string]$_.resourceId -eq $enterpriseApplicationId })
$targetQuoteAssignments = @($targetAssignments | Where-Object { [string]$_.appRoleId -eq $quoteRoleId })
Require ($targetQuoteAssignments.Count -le 1) 'Duplicate Quote Creator assignments found for Jess.'

$environmentRoot = $EnvironmentUrl.TrimEnd('/')
$apiRoot = "$environmentRoot/api/data/v9.2"
$dvHeaders = @{
    Authorization = "Bearer $(Get-AzToken $environmentRoot)"
    Accept = 'application/json'
    'OData-Version' = '4.0'
    'OData-MaxVersion' = '4.0'
}

function Invoke-Dataverse([string]$Method, [string]$Path, $Body = $null) {
    $parameters = @{
        Method = $Method
        Uri = "$apiRoot/$Path"
        Headers = $dvHeaders
    }
    if ($null -ne $Body) {
        $parameters.ContentType = 'application/json'
        $parameters.Body = $Body | ConvertTo-Json -Depth 8
    }
    Invoke-RestMethod @parameters
}

function Get-DataverseRows([string]$EntitySet, [string]$Filter, [string]$Select) {
    $encodedFilter = [Uri]::EscapeDataString($Filter)
    @((Invoke-Dataverse GET "$EntitySet`?`$select=$Select&`$filter=$encodedFilter").value)
}

$who = Invoke-Dataverse GET 'WhoAmI'
$operator = Invoke-Dataverse GET "systemusers($($who.UserId))`?`$select=systemuserid,domainname,internalemailaddress,isdisabled"
Require (-not [bool]$operator.isdisabled) 'The authenticated Dataverse operator is disabled.'
Require (([string]$operator.domainname -ieq $OperatorUpn) -or ([string]$operator.internalemailaddress -ieq $OperatorUpn)) "The active Azure session is not the reviewed operator $OperatorUpn."

$safeTargetUpn = Escape-ODataString $TargetUpn
$dvUsers = @(Get-DataverseRows 'systemusers' "domainname eq '$safeTargetUpn' or internalemailaddress eq '$safeTargetUpn'" 'systemuserid,fullname,domainname,internalemailaddress,isdisabled,_businessunitid_value')
Require ($dvUsers.Count -eq 1) "Expected exactly one Dataverse user for $TargetUpn; found $($dvUsers.Count)."
$dvUser = $dvUsers[0]
Require (-not [bool]$dvUser.isdisabled) 'The target Dataverse user is disabled.'
Require (-not [string]::IsNullOrWhiteSpace([string]$dvUser._businessunitid_value)) 'The target Dataverse user has no verifiable business unit.'
$businessUnitId = [string]$dvUser._businessunitid_value

function Find-DataverseQuoteRole {
    $safeRoleName = Escape-ODataString $dataverseRoleName
    @(Get-DataverseRows 'roles' "name eq '$safeRoleName' and _businessunitid_value eq $businessUnitId" 'roleid,name,ismanaged,_businessunitid_value')
}

$dataverseRoles = @(Find-DataverseQuoteRole)
Require ($dataverseRoles.Count -le 1) 'Duplicate Quote Creator Dataverse roles found in the target business unit.'
if ($dataverseRoles.Count -eq 1) { Require (-not [bool]$dataverseRoles[0].ismanaged) 'The Quote Creator Dataverse role is managed; refusing to alter it.' }

$privilegeMetadata = @{}
foreach ($privilegeName in $requiredPrivileges) {
    $safeName = Escape-ODataString $privilegeName
    $rows = @(Get-DataverseRows 'privileges' "name eq '$safeName'" 'privilegeid,name')
    Require ($rows.Count -eq 1) "Expected exactly one Dataverse privilege named $privilegeName; found $($rows.Count)."
    $privilegeMetadata[$privilegeName] = $rows[0]
}

function Get-RoleGrants($Role) {
    if ($null -eq $Role) { return @() }
    @((Invoke-Dataverse GET "RetrieveRolePrivilegesRole(RoleId=$($Role.roleid))").RolePrivileges)
}

function Get-DirectDataverseRoles {
    @((Invoke-Dataverse GET "systemusers($($dvUser.systemuserid))/systemuserroles_association`?`$select=roleid,name,_businessunitid_value").value)
}

$currentDvRole = if ($dataverseRoles.Count -eq 1) { $dataverseRoles[0] } else { $null }
$currentGrants = @(Get-RoleGrants $currentDvRole)
$heldByName = @{}
foreach ($grant in $currentGrants) { $heldByName[[string]$grant.PrivilegeName] = $grant }
$missingPrivileges = @($requiredPrivileges | Where-Object { -not $heldByName.ContainsKey($_) })
$wrongDepth = @($requiredPrivileges | Where-Object { $heldByName.ContainsKey($_) -and [string]$heldByName[$_].Depth -ne 'Global' })
Require ($wrongDepth.Count -eq 0) "Quote Creator privileges exist at an unexpected depth: $($wrongDepth -join ', ')."
$directDvRoles = @(Get-DirectDataverseRoles)
$targetDvAssignments = @(if ($null -ne $currentDvRole) { $directDvRoles | Where-Object { [string]$_.roleid -eq [string]$currentDvRole.roleid } })
Require ($targetDvAssignments.Count -le 1) 'Duplicate Quote Creator Dataverse assignments found for Jess.'

$plan = [ordered]@{
    mode = $Mode
    target = [ordered]@{ upn = [string]$target.userPrincipalName; displayName = [string]$target.displayName; entraObjectId = [string]$target.id; dataverseUserId = [string]$dvUser.systemuserid }
    entra = [ordered]@{ roleExists = $quoteRoleDefinitions.Count -eq 1; assignmentExists = $targetQuoteAssignments.Count -eq 1; roleValue = $quoteRoleValue; roleId = $quoteRoleId }
    dataverse = [ordered]@{ roleExists = $dataverseRoles.Count -eq 1; assignmentExists = $targetDvAssignments.Count -eq 1; roleName = $dataverseRoleName; missingPrivileges = $missingPrivileges; requiredPrivilegeCount = $requiredPrivileges.Count }
}
$plan | ConvertTo-Json -Depth 6

if ($Mode -eq 'Plan') {
    Write-Output 'Plan complete. No Entra role, Dataverse role, privilege or user assignment was changed.'
    exit 0
}

if ($Mode -eq 'Apply') {
    if ($null -eq $currentDvRole) {
        $createdRoleId = [Guid]::NewGuid().ToString()
        Invoke-Dataverse POST 'roles' @{
            roleid = $createdRoleId
            name = $dataverseRoleName
            'businessunitid@odata.bind' = "/businessunits($businessUnitId)"
        } | Out-Null
        $dataverseRoles = @(Find-DataverseQuoteRole)
        Require ($dataverseRoles.Count -eq 1 -and [string]$dataverseRoles[0].roleid -eq $createdRoleId) 'The Quote Creator Dataverse role could not be verified after creation.'
        $currentDvRole = $dataverseRoles[0]
        Write-Output "Created Dataverse role $dataverseRoleName [$createdRoleId]."
    }

    $currentGrants = @(Get-RoleGrants $currentDvRole)
    $heldByName = @{}
    foreach ($grant in $currentGrants) { $heldByName[[string]$grant.PrivilegeName] = $grant }
    $missingPrivileges = @($requiredPrivileges | Where-Object { -not $heldByName.ContainsKey($_) })
    if ($missingPrivileges.Count -gt 0) {
        $grants = @($missingPrivileges | ForEach-Object {
            @{
                Depth = 'Global'
                PrivilegeId = [string]$privilegeMetadata[$_].privilegeid
                BusinessUnitId = $businessUnitId
                PrivilegeName = $_
            }
        })
        Invoke-Dataverse POST "roles($($currentDvRole.roleid))/Microsoft.Dynamics.CRM.AddPrivilegesRole" @{ Privileges = $grants } | Out-Null
        Write-Output "Added $($missingPrivileges.Count) organization-depth privileges to $dataverseRoleName."
    }

    $directDvRoles = @(Get-DirectDataverseRoles)
    if (@($directDvRoles | Where-Object { [string]$_.roleid -eq [string]$currentDvRole.roleid }).Count -eq 0) {
        Invoke-Dataverse POST "systemusers($($dvUser.systemuserid))/systemuserroles_association/`$ref" @{
            '@odata.id' = "$apiRoot/roles($($currentDvRole.roleid))"
        } | Out-Null
        Write-Output "Assigned $dataverseRoleName to $TargetUpn."
    }

    if ($quoteRoleDefinitions.Count -eq 0) {
        $preservedRoles = @($appRoles | ForEach-Object {
            [ordered]@{
                allowedMemberTypes = @($_.allowedMemberTypes)
                description = [string]$_.description
                displayName = [string]$_.displayName
                id = [string]$_.id
                isEnabled = [bool]$_.isEnabled
                value = [string]$_.value
            }
        })
        $newRole = [ordered]@{
            allowedMemberTypes = @('User')
            description = 'Additive Quote authoring access for an admitted Service Operations user without Pricing, Job or master-data administration.'
            displayName = 'Quote Creator'
            id = $quoteRoleId
            isEnabled = $true
            value = $quoteRoleValue
        }
        Invoke-Graph PATCH "applications/$applicationObjectId" @{ appRoles = @($preservedRoles) + @($newRole) } | Out-Null
        Write-Output "Created Entra application role $quoteRoleValue [$quoteRoleId]."
    }

    $application = Invoke-Graph GET "applications/$applicationObjectId`?`$select=id,appId,appRoles"
    $quoteRoleDefinitions = @($application.appRoles | Where-Object { [string]$_.value -ceq $quoteRoleValue })
    Require ($quoteRoleDefinitions.Count -eq 1 -and [string]$quoteRoleDefinitions[0].id -eq $quoteRoleId) 'The Quote Creator Entra role could not be verified after provisioning.'
    $targetAssignments = @((Invoke-Graph GET "users/$($target.id)/appRoleAssignments").value | Where-Object { [string]$_.resourceId -eq $enterpriseApplicationId })
    if (@($targetAssignments | Where-Object { [string]$_.appRoleId -eq $quoteRoleId }).Count -eq 0) {
        Invoke-Graph POST "users/$($target.id)/appRoleAssignments" @{
            principalId = [string]$target.id
            resourceId = $enterpriseApplicationId
            appRoleId = $quoteRoleId
        } | Out-Null
        Write-Output "Assigned $quoteRoleValue to $TargetUpn."
    }
}

# Final verification is identical for Apply and Verify.
$application = Invoke-Graph GET "applications/$applicationObjectId`?`$select=id,appId,appRoles"
$quoteRoleDefinitions = @($application.appRoles | Where-Object { [string]$_.value -ceq $quoteRoleValue })
Require ($quoteRoleDefinitions.Count -eq 1 -and [string]$quoteRoleDefinitions[0].id -eq $quoteRoleId -and [bool]$quoteRoleDefinitions[0].isEnabled) 'Quote Creator Entra role verification failed.'
$targetAssignments = @((Invoke-Graph GET "users/$($target.id)/appRoleAssignments").value | Where-Object { [string]$_.resourceId -eq $enterpriseApplicationId })
Require (@($targetAssignments | Where-Object { [string]$_.appRoleId -eq $quoteRoleId }).Count -eq 1) 'Jess does not have exactly one Quote Creator application-role assignment.'
$quoteRoleAssignees = @((Invoke-Graph GET "servicePrincipals/$enterpriseApplicationId/appRoleAssignedTo").value | Where-Object { [string]$_.appRoleId -eq $quoteRoleId })
Require ($quoteRoleAssignees.Count -eq 1 -and [string]$quoteRoleAssignees[0].principalId -eq [string]$target.id) 'Quote Creator must be assigned only to Jess.'
$officeRole = @($application.appRoles | Where-Object { [string]$_.value -ceq 'ServiceOperations.JobCardAdmin' })
Require ($officeRole.Count -eq 1) 'The Office Admin application-role definition is missing or duplicated.'
Require (@($targetAssignments | Where-Object { [string]$_.appRoleId -eq [string]$officeRole[0].id }).Count -eq 1) 'Jess no longer has exactly one Office Admin application-role assignment.'

$dataverseRoles = @(Find-DataverseQuoteRole)
Require ($dataverseRoles.Count -eq 1) 'Quote Creator Dataverse role verification failed.'
$currentDvRole = $dataverseRoles[0]
$currentGrants = @(Get-RoleGrants $currentDvRole)
foreach ($privilegeName in $requiredPrivileges) {
    $grant = @($currentGrants | Where-Object { [string]$_.PrivilegeName -eq $privilegeName })
    Require ($grant.Count -eq 1 -and [string]$grant[0].Depth -eq 'Global') "$privilegeName is not assigned exactly once at organization depth."
}
$unexpectedBusinessPrivileges = @($currentGrants | Where-Object { [string]$_.PrivilegeName -match '^prv(?:Create|Read|Write|Delete|Append|AppendTo)gr_' -and [string]$_.PrivilegeName -notin $requiredPrivileges })
$unexpectedBusinessPrivilegeNames = @($unexpectedBusinessPrivileges | ForEach-Object { [string]$_.PrivilegeName })
Require ($unexpectedBusinessPrivileges.Count -eq 0) "Quote Creator has unexpected Service Operations privileges: $($unexpectedBusinessPrivilegeNames -join ', ')."
$directDvRoles = @(Get-DirectDataverseRoles)
Require (@($directDvRoles | Where-Object { [string]$_.roleid -eq [string]$currentDvRole.roleid }).Count -eq 1) 'Jess does not have exactly one Quote Creator Dataverse role assignment.'
$quoteRoleMembers = @((Invoke-Dataverse GET "roles($($currentDvRole.roleid))/systemuserroles_association`?`$select=systemuserid,domainname,internalemailaddress").value)
Require ($quoteRoleMembers.Count -eq 1 -and [string]$quoteRoleMembers[0].systemuserid -eq [string]$dvUser.systemuserid) 'The Quote Creator Dataverse role must be assigned only to Jess.'
Require (@($directDvRoles | Where-Object { [string]$_.name -ceq 'Service Operations - Office Admin' }).Count -eq 1) 'Jess no longer has exactly one Office Admin Dataverse role assignment.'
Require (@($directDvRoles | Where-Object { [string]$_.name -ceq 'Service Operations' }).Count -eq 0) 'Jess has the broader Service Operations Dataverse role; stop and inspect the account.'

Write-Output 'Verified Jess Quote Creator access: Office Admin preserved, additive Entra and Dataverse roles present, all required privileges are Global, and no broader Service Operations role is assigned.'
