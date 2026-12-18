import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import {
    getCustomerDashboardViewStateKey,
    restoreCustomerDashboardSelection,
    saveCustomerDashboardSelection,
} from '../src/alpha/customers/customerDashboardViewState.ts'

const dashboardSource = readFileSync(new URL('../src/alpha/customers/CustomerDashboardScreen.tsx', import.meta.url), 'utf8')
const transferDrawerSource = readFileSync(new URL('../src/alpha/customers/EquipmentTransferDrawer.tsx', import.meta.url), 'utf8')
const drawerSource = readFileSync(new URL('../src/alpha/customers/SiteSettingsDrawer.tsx', import.meta.url), 'utf8')
const customerDrawerSource = readFileSync(new URL('../src/alpha/customers/CustomerDrawer.tsx', import.meta.url), 'utf8')
const runDrawerSource = readFileSync(new URL('../src/alpha/site-checks/components/RunSiteCheckDrawer.tsx', import.meta.url), 'utf8')
const siteCheckDetailsSource = readFileSync(new URL('../src/alpha/site-checks/components/SiteCheckDetailsDrawer.tsx', import.meta.url), 'utf8')
const scheduleSettingsSource = readFileSync(new URL('../src/alpha/site-checks/components/SiteCheckScheduleSettings.tsx', import.meta.url), 'utf8')
const searchableSelectSource = readFileSync(new URL('../src/alpha/shared/searchable-select/SearchableSelect.tsx', import.meta.url), 'utf8')
const customerDataSource = readFileSync(new URL('../src/alpha/customers/useCustomerDashboardData.ts', import.meta.url), 'utf8')
const equipmentManagerSource = readFileSync(new URL('../src/alpha/equipment/hooks/useEquipmentManager.ts', import.meta.url), 'utf8')
const sitesApiSource = readFileSync(new URL('../src/alpha/jobs/services/sitesApi.ts', import.meta.url), 'utf8')
const customersApiSource = readFileSync(new URL('../src/alpha/jobs/services/customersApi.ts', import.meta.url), 'utf8')
const mappingPlannerSource = readFileSync(new URL('../scripts/backfill-greentree-site-customers.mjs', import.meta.url), 'utf8')
const mappingApplySource = readFileSync(new URL('../scripts/apply-greentree-site-customer-backfill.ps1', import.meta.url), 'utf8')

function createStorage() {
    const values = new Map<string, string>()
    return {
        getItem: (key: string) => values.get(key) ?? null,
        setItem: (key: string, value: string) => { values.set(key, value) },
        removeItem: (key: string) => { values.delete(key) },
    }
}

test('Customer Dashboard selection persists per signed-in user for the browser session', () => {
    const storage = createStorage()
    const firstUserKey = getCustomerDashboardViewStateKey('first-user')
    const secondUserKey = getCustomerDashboardViewStateKey('second-user')

    saveCustomerDashboardSelection(firstUserKey, 'customer-123', storage)

    assert.equal(restoreCustomerDashboardSelection(firstUserKey, storage), 'customer-123')
    assert.equal(restoreCustomerDashboardSelection(secondUserKey, storage), '')
})

test('Customer Dashboard selection storage fails safely and clears an explicit deselection', () => {
    const storage = createStorage()
    const storageKey = getCustomerDashboardViewStateKey('user')
    saveCustomerDashboardSelection(storageKey, 'customer-123', storage)
    saveCustomerDashboardSelection(storageKey, '', storage)
    assert.equal(restoreCustomerDashboardSelection(storageKey, storage), '')

    storage.setItem(storageKey, '{invalid json')
    assert.equal(restoreCustomerDashboardSelection(storageKey, storage), '')
})

test('Customer Dashboard opens and focuses the Customer search when the page mounts', () => {
    assert.match(dashboardSource, /<SearchableSelect[\s\S]*?id="customer-dashboard-customer"[\s\S]*?autoFocus/)
    assert.match(searchableSelectSource, /const \[open, setOpen\] = useState\(autoFocus && !disabled\)/)
    assert.match(searchableSelectSource, /requestAnimationFrame\(\(\) => inputRef\.current\?\.focus\(\)\)/)
})

test('Customer Info is Dataverse-backed and restricted Customer creation remains name-only', () => {
    for (const field of ['gr_accountscontact', 'gr_accountsphone', 'gr_accountsemail', 'gr_purchaseorderrequirements', 'gr_customernotes']) {
        assert.match(customersApiSource, new RegExp(field))
    }
    assert.match(customersApiSource, /method: 'PATCH'/)
    assert.match(customersApiSource, /Object\.hasOwn\(customer, 'accountsContact'\)/)
    assert.match(dashboardSource, /updateDashboardCustomer\(selectedCustomer\.gr_customerid, draft\)/)
    assert.doesNotMatch(dashboardSource, /customerDrafts/)
    assert.doesNotMatch(customerDrawerSource, /remains a prototype|page-only|UI prototype/)
})

test('restricted Customer Dashboard uses one shared Customer picker without exposing capability text', () => {
    assert.match(dashboardSource, /canCreateRestricted \? <CustomerRelationshipPicker[\s\S]*?id="customer-dashboard-customer"/)
    assert.match(dashboardSource, /options=\{customerOptions\.map\(\(option\) => \(\{ id: option\.value, label: option\.label \}\)\)\}/)
    assert.doesNotMatch(dashboardSource, /restricted-customer-create|Customer \/ Site creation enabled/)
})

test('Sites tab uses one accessible settings-icon entry point', () => {
    assert.match(dashboardSource, /<PageSettingsButton/)
    assert.match(dashboardSource, /siteSettingsTriggerRefs\.current\[site\.gr_siteid\] = element/)
    assert.match(dashboardSource, /ariaLabel=\{`Site settings for \$\{site\.gr_name\}`\}/)
    assert.doesNotMatch(dashboardSource, />\s*Bulk Add Equipment\s*<\/button>/)
    assert.doesNotMatch(dashboardSource, />\s*Edit Site\s*<\/button>/)
    assert.match(dashboardSource, /<EquipmentTransferDrawer/)
    assert.match(dashboardSource, />\s*Transfer Equipment\s*<\/button>/)
    assert.match(transferDrawerSource, /<SearchableSelect/)
    assert.match(transferDrawerSource, /onSearchChange=\{\(query\) => \{\s*setSearchQuery\(query\)/)
    assert.match(transferDrawerSource, /if \(controller\.signal\.aborted\) return\s*setRemoteEquipment/)
    assert.match(transferDrawerSource, /!controller\.signal\.aborted &&/)
})

test('Customer Dashboard does not expose a direct Add Site action', () => {
    assert.doesNotMatch(dashboardSource, />\s*Add Site\s*<\/button>/)
})

test('Site Settings restores focus to the invoking Site action when it closes', () => {
    assert.match(dashboardSource, /const trigger = siteSettingsTriggerRefs\.current\[siteSettingsSite\.gr_siteid\]/)
    assert.match(dashboardSource, /window\.setTimeout\(\(\) => trigger\?\.focus\(\), 0\)/)
})

test('combined Site Settings drawer exposes only the retained state-preserving tabs', () => {
    assert.match(drawerSource, /title="Site Settings"/)
    assert.match(drawerSource, /label: 'Details'/)
    assert.match(drawerSource, /label: 'Bulk Add Equipment'/)
    assert.match(drawerSource, /hidden=\{activeTab !== 'details'\}/)
    assert.doesNotMatch(drawerSource, /label: 'Settings'|drawer-tab-settings/)
    assert.doesNotMatch(drawerSource, /label: 'PO Contacts'|drawer-tab-po-contacts/)
    assert.doesNotMatch(customerDrawerSource, /PO Contacts|po-contacts|PurchaseOrderRecipientEditor/)
    assert.doesNotMatch(drawerSource, /\{ id: 'site-checks' as const, label: 'Site Checks'/)
})

test('Site Checks settings use the focused hook and preserve the existing drawer workflows', () => {
    assert.match(dashboardSource, /useSiteChecks\(readOnly \? \[\] : persistedCustomerSiteIds\)/)
    assert.match(dashboardSource, /buildSiteCheckDashboardProjection/)
    assert.match(dashboardSource, /aria-live="polite"/)
    assert.match(dashboardSource, /sitesHeadingRef\.current\?\.focus/)
    assert.doesNotMatch(dashboardSource, /applySiteCheckFilter|Object\.fromEntries\(matchingSiteIds/)
    assert.match(siteCheckDetailsSource, /<SiteCheckScheduleSettings/)
    assert.match(scheduleSettingsSource, /<FormSwitch/)
    assert.match(scheduleSettingsSource, /SITE_CHECK_FREQUENCY_OPTIONS/)
    assert.match(scheduleSettingsSource, /type="date"/)
    assert.match(scheduleSettingsSource, /Initial check date/)
    assert.match(scheduleSettingsSource, /Next check date/)
    assert.match(scheduleSettingsSource, /not a completion deadline/)
    assert.match(scheduleSettingsSource, /frequency automatically schedules every later check/)
    assert.doesNotMatch(scheduleSettingsSource, /Following check date/)
    assert.doesNotMatch(scheduleSettingsSource, />Initial date</)
    assert.match(scheduleSettingsSource, /Existing Site Check history and generated Jobs are retained/)
    assert.match(scheduleSettingsSource, /Disable Site Checks/)
    assert.match(scheduleSettingsSource, /SITE_CHECK_EQUIPMENT_SCOPES\.MANUAL_SELECTION/)
    assert.match(scheduleSettingsSource, /multiple/)
    assert.match(scheduleSettingsSource, /Search fleet, serial, make or model/)
    assert.match(scheduleSettingsSource, /Select at least one Equipment record for Manual Selection/)
    assert.match(runDrawerSource, /selectedEquipmentIds/)
})

test('bulk import receives the selected Customer and Site context', () => {
    assert.match(dashboardSource, /customerId=\{selectedCustomer\.gr_customerid\}/)
    assert.match(dashboardSource, /siteId=\{bulkImportSite\.gr_siteid\}/)
    assert.match(dashboardSource, /onCreate=\{\(input\) => createDashboardEquipment\(input, bulkImportSite\)\}/)
    assert.match(dashboardSource, /setBulkImportSite\(siteSettingsSite\)/)
})

test('details retain the existing Site workflow without the removed maintenance settings action', () => {
    assert.match(dashboardSource, /onSaveDetails=\{\(name, address, greenTreeCustomerCode, greenTreeCustomerName\) => updateSites/)
    assert.match(drawerSource, /form="site-settings-details-form"/)
    assert.match(drawerSource, /title="Default GreenTree customer"/)
    assert.match(drawerSource, /does not change the[\s\S]*Service Operations Customer/)
    assert.doesNotMatch(dashboardSource, /onSaveSettings=/)
    assert.doesNotMatch(drawerSource, /requestSettingsSave|Default Maintenance Profile/)
})

test('GreenTree Site defaults stay separate from operational Customer and Site relationships', () => {
    assert.match(dashboardSource, /<small>GreenTree account<\/small>/)
    assert.match(dashboardSource, /site\.gr_greentreecustomername/)
    assert.doesNotMatch(dashboardSource, /`\$\{site\.gr_greentreecustomercode\}/)
    assert.match(dashboardSource, /'Not mapped'/)
    assert.match(sitesApiSource, /payload\.gr_greentreecustomercode/)
    assert.match(sitesApiSource, /payload\.gr_greentreecustomername/)
    assert.doesNotMatch(mappingPlannerSource, /webview\.liftrucks|\/api\/01\/JCJob/)
    assert.doesNotMatch(mappingPlannerSource, /method:\s*['"]PATCH['"]/)
    assert.match(mappingPlannerSource, /application identity is read-only/)
    assert.match(mappingApplySource, /if \(-not \$Apply\)/)
    assert.match(mappingApplySource, /gr_greentreecustomercode/)
    assert.match(mappingApplySource, /gr_greentreecustomername/)
    assert.doesNotMatch(mappingApplySource, /gr_Customer|gr_address|gr_name'\]/)
})

test('Customer Dashboard leaves Site Check actions to the dedicated workspace', () => {
    assert.match(siteCheckDetailsSource, />Start Site Check<\/button>/)
    assert.doesNotMatch(dashboardSource, /<RunSiteCheckDrawer|<SiteCheckDetailsDrawer/)
    assert.doesNotMatch(dashboardSource, />\s*Site Check\s*<\/button>/)
    assert.match(runDrawerSource, /<EditDrawerShell/)
    assert.match(runDrawerSource, /<SearchableMechanicSelect/)
    assert.match(runDrawerSource, /useRef\(crypto\.randomUUID\(\)\)/)
    assert.match(runDrawerSource, /requestKey: requestKey\.current/)
    assert.match(runDrawerSource, /role="alert"/)
    assert.match(runDrawerSource, /Inactive/)
    assert.match(runDrawerSource, /availabilityOverrides/)
    assert.match(runDrawerSource, /Site Check availability for/)
    assert.match(runDrawerSource, /Create \$\{includedEquipment\.length\} Site Check Job/)
})

test('Customer Dashboard keeps Site Check status passive', () => {
    assert.match(dashboardSource, /siteCheck\?\.schedule\.gr_enabled && <span className="customer-site-check-summary"/)
    assert.doesNotMatch(dashboardSource, /onActivate: \(\) => applySiteCheckFilter/)
    assert.doesNotMatch(dashboardSource, /View Current Site Check|Site Check History|>\s*(?:Run )?Site Check\s*<\/button>/)
})

test('Customer Dashboard retains exact-Job refresh without exposing Site Check history', () => {
    assert.match(dashboardSource, /fetchJobForDrawer,/)
    assert.match(dashboardSource, /onRefreshJob=\{fetchJobForDrawer\}/)
    assert.doesNotMatch(dashboardSource, /loadHistoryPage=\{siteChecks\.loadHistoryPage\}/)
})

test('Customer Dashboard loads selected-customer collections without starting global Jobs or Equipment reads', () => {
    assert.match(dashboardSource, /useCustomerDashboardData\(selectedCustomerId, \{[\s\S]*?loadQuotes: activeTab === 'quotes' && access\.canViewQuotes,[\s\S]*?loadManagementData: !readOnly/)
    assert.match(dashboardSource, /useEquipmentManager\(\{[\s\S]*?loadGlobalOperationalData: false/)
    assert.match(dashboardSource, /useJobs\(\{[\s\S]*?loadGlobalOperationalData: false/)
    assert.match(customerDataSource, /fetchCustomerSites/)
    assert.match(customerDataSource, /fetchEquipmentForSites/)
    assert.match(customerDataSource, /fetchJobsForSites/)
    assert.match(customerDataSource, /fetchEquipmentServicePlansForEquipment/)
    assert.match(customerDataSource, /const plansEnabled = loadManagementData && childQueriesEnabled/)
    assert.match(dashboardSource, /!readOnly && <><th>Next Service<\/th><th>Maintenance Status<\/th>/)
})

test('Customer Servicing tab keeps activation to select and confirm while retaining maintenance evidence', () => {
    const servicingSource = readFileSync(new URL('../src/alpha/customers/CustomerServicingTab.tsx', import.meta.url), 'utf8')
    assert.match(dashboardSource, /activeTab === 'servicing'/)
    assert.match(dashboardSource, /<CustomerServicingTab/)
    assert.match(dashboardSource, /loadManagementData: !readOnly \|\| activeTab === 'servicing'/)
    assert.match(servicingSource, /Select all \{filtered\.length\} shown/)
    assert.match(servicingSource, /All equipment/)
    assert.match(servicingSource, /const defaultServicingStatus = `\$\{EQUIPMENT_SERVICING_STATUSES\.ACTIVE\}` as const/)
    assert.match(servicingSource, /useState<'all' \| `\$\{EquipmentServicingStatus\}`>\(defaultServicingStatus\)/)
    assert.match(servicingSource, /setStatus\(defaultServicingStatus\)/)
    assert.match(servicingSource, /<th>Service status<\/th>/)
    assert.match(servicingSource, /'Unconfigured'/)
    assert.match(servicingSource, /'Active'/)
    assert.match(servicingSource, /'Inactive'/)
    assert.match(servicingSource, /Clear filters/)
    assert.match(servicingSource, /Export filtered CSV/)
    assert.match(servicingSource, /customerServicingCsvText\(filtered, maintenanceByEquipment\)/)
    assert.match(servicingSource, /Select equipment below to make changes/)
    assert.doesNotMatch(servicingSource, /<label>Status<select/)
    assert.match(servicingSource, /Add to servicing/)
    assert.match(servicingSource, /Maintenance profile/)
    assert.match(servicingSource, /Apply profile/)
    assert.match(servicingSource, /onUpdateProfiles/)
    assert.match(servicingSource, /refreshes their service-plan due dates/)
    const bulkProfileOptions = servicingSource.match(/const profileOptions = \[([\s\S]*?)\] as const/)?.[1] ?? ''
    assert.doesNotMatch(bulkProfileOptions, /MAINTENANCE_PROFILES\.CUSTOM/)
    assert.match(equipmentManagerSource, /updateEquipmentMaintenanceProfiles/)
    assert.match(equipmentManagerSource, /createMissing: false/)
    assert.match(equipmentManagerSource, /etag: record\['@odata\.etag'\]/)
    assert.match(servicingSource, /EditDrawerConfirmation/)
    assert.match(servicingSource, /Last known hour meter/)
    assert.match(servicingSource, /Last service completed/)
    assert.match(servicingSource, /Next service/)
    assert.match(servicingSource, />Hours remaining<\/TableSortButton>/)
    assert.match(servicingSource, />Due date<\/TableSortButton>/)
    assert.match(servicingSource, /TableSortButton/)
    assert.match(servicingSource, /column: 'fleet', direction: 'ascending'/)
    assert.match(servicingSource, /label="Sort by fleet number"/)
    assert.match(servicingSource, /aria-sort=\{sort\.column === 'fleet' \? sort\.direction : 'none'\}/)
    assert.match(servicingSource, /sort\.column === 'hoursRemaining' \|\| sort\.column === 'dueDate'/)
    assert.match(servicingSource, /label="Sort by hours remaining"/)
    assert.match(servicingSource, /label="Sort by due date"/)
    assert.match(servicingSource, /sort\.column === 'hoursRemaining' \? 'active' : ''/)
    assert.match(servicingSource, /sort\.column === 'dueDate' \? 'active' : ''/)
    assert.match(servicingSource, /numeric: true, sensitivity: 'base'/)
    assert.match(servicingSource, /leftRemaining - rightRemaining/)
    assert.match(servicingSource, /leftDueDate\.localeCompare\(rightDueDate\)/)
    assert.match(servicingSource, /resolveCustomerServicingMeterBasis/)
    assert.match(servicingSource, /Hours unavailable/)
    assert.match(servicingSource, /Below completed-service reading/)
    assert.match(servicingSource, /Calculated from \{numberFormatter\.format\(meterBasis\.highestCompletedHours\)\} h completed-service reading/)
    assert.match(servicingSource, /className=\{`customer-service-row status-\$\{maintenanceStatusClass\}`\}/)
    assert.match(servicingSource, /lastCompleted\.lastCompletionAwaitingReview \? 'Reported' : 'Completed'/)
    assert.match(servicingSource, /Awaiting office review/)
    assert.match(servicingSource, /Due \$\{formatWofDateOnly\(dueDate\)\}/)
    assert.match(servicingSource, /Schedule unavailable/)
    assert.match(servicingSource, /Needs setup/)
    assert.match(servicingSource, /EquipmentDataQualityIndicator/)
    assert.doesNotMatch(servicingSource, /disabled=.*primary/i)
})

test('Customer Dashboard scoped reads retain bounded cache and explicit mutation reconciliation', () => {
    assert.match(customerDataSource, /cacheTimeMs: 2 \* 60_000/)
    assert.match(customerDataSource, /staleTimeMs: 20_000/)
    assert.match(customerDataSource, /const scheduleOptionsKey = useMemo\(/)
    assert.match(customerDataSource, /const officeUpdatesKey = useMemo\(/)
    assert.match(customerDataSource, /key: scheduleOptionsKey/)
    assert.match(customerDataSource, /key: officeUpdatesKey/)
    assert.match(dashboardSource, /onScopedDataChanged: customerData\.refetch/)
    assert.match(dashboardSource, /await customerData\.refetch\(\)/)
})
