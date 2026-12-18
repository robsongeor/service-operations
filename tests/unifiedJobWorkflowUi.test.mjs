import assert from 'node:assert/strict'
import test from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'
import { readFileSync } from 'node:fs'

let server, Registration, Create, Table, Provider, EquipmentDrawer, detailsPatch, servicingStatusPatch
const originalWindow = globalThis.window
const originalFetch = globalThis.fetch
const values = new Map()
const storage = { getItem: (key) => values.get(key) ?? null, setItem: (key, value) => values.set(key, value), removeItem: (key) => values.delete(key) }
const unavailable = () => { throw new Error('Rendering must not send a request.') }
const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const job = { gr_jobid: id(1), createdon: '2026-10-03T00:00:00Z', gr_description: 'Sample work', gr_status: 122830001, gr_coordinatormanaged: false, '@odata.etag': 'W/"11"' }
test.before(async () => {
    globalThis.window = { sessionStorage: storage, location: { hostname: '127.0.0.1' } }
    globalThis.fetch = unavailable
    server = await createServer({ configFile: false, envDir: false, define: { 'import.meta.env.VITE_UNIFIED_JOB_WALKTHROUGH': '"true"' }, server: { middlewareMode: true, watch: null, hmr: false }, appType: 'custom' })
    Registration = (await server.ssrLoadModule('/src/alpha/jobs/components/JobRegistrationDialog.tsx')).default
    Create = (await server.ssrLoadModule('/src/alpha/jobs/components/JobCreateDrawer.tsx')).default
    Table = (await server.ssrLoadModule('/src/alpha/jobs/components/JobsTable.tsx')).default
    EquipmentDrawer = (await server.ssrLoadModule('/src/alpha/equipment/components/EquipmentDrawer.tsx')).default
    const equipmentDetails = await server.ssrLoadModule('/src/alpha/equipment/services/equipmentDetailsApi.ts')
    detailsPatch = equipmentDetails.equipmentDetailsPatch
    servicingStatusPatch = equipmentDetails.equipmentServicingStatusPatch
    Provider = (await server.ssrLoadModule('/src/alpha/shared/data/OperationalDataClientProvider.tsx')).OperationalDataClientProvider
})
test.after(async () => { globalThis.window = originalWindow; globalThis.fetch = originalFetch; await server?.close() })
test.beforeEach(() => values.clear())
const renderRegistration = (props = {}) => renderToStaticMarkup(createElement(Registration, { job, mode: 'allocate', getAccessToken: unavailable, onSaved: unavailable, onClose: unavailable, ...props }))

test('coordination tabs filter a progressively loaded worklist without becoming query dependencies', () => {
    const source = readFileSync(new URL('../src/alpha/jobs/hooks/useUnifiedJobWorklist.ts', import.meta.url), 'utf8')
    assert.match(source, /export function useUnifiedJobWorklist\(loadCompletedArchive = false, options:/)
    assert.match(source, /fetchUnifiedJobsPage\(token, scope, cursor, undefined, options\.operatingBranch\)/)
    assert.match(source, /fetchScope\(token, options\.workflowExceptions \? 'workflow-exceptions' : 'priority', current\)/)
    assert.match(source, /if \(!UNIFIED_JOB_WALKTHROUGH && !options\.workflowExceptions\)/)
    assert.match(source, /Promise\.all\(\[\s*fetchScope\(token, 'deferred', current\),\s*fetchScope\(token, 'recent-complete', current\)/)
    assert.match(source, /if \(loadCompletedArchive && !busy && !backgroundBusy\) void loadArchive\(\)/)
    assert.doesNotMatch(source, /scope: JobTypeFilter|\[getAccessToken, scope\]/)
})

test('allocation confirms permanence, all four regions and independent coordinator membership', () => {
    const html = renderRegistration()
    for (const label of ['Auckland', 'Waikato', 'Hastings', 'Christchurch']) assert.match(html, new RegExp(`aria-label="Allocate number from ${label} Job Book"[^>]*>${label}</button>`))
    assert.match(html, /Confirm Job Number allocation/)
    assert.match(html, /permanent regional Job Number/)
    assert.match(html, /role="group" aria-label="Select regional Job Book"/)
    assert.doesNotMatch(html, />Allocate number<\/button>/)
    assert.match(html, /Job remains in Service Coordination/)
    assert.match(html, /does not send an email, enter GreenTree or change its operational status/)
    assert.doesNotMatch(html, /Retry same request/)
    const source = readFileSync(new URL('../src/alpha/jobs/components/JobRegistrationDialog.tsx', import.meta.url), 'utf8')
    assert.match(source, /onClick=\{\(\) => \{ setBook\(key\); void save\(key\) \}\}/)
})
test('retained allocation can be retried after refresh even when its number is now visible', () => {
    storage.setItem('job-registration-attempt.v1.undefined.allocation', JSON.stringify({ kind: 'allocate', requestId: id(2), jobId: id(1), etag: 'W/"11"', book: 'waikato' }))
    const html = renderRegistration({ job: { ...job, gr_jobnumber: 'WJ910001' } })
    assert.match(html, /class="selected" aria-pressed="true" aria-label="Allocate number from Waikato Job Book" disabled="">Waikato<\/button>/)
    assert.equal((html.match(/disabled=""/g) ?? []).length >= 4, true)
    assert.match(html, /across closing or reloading this tab/)
    assert.match(html, /class="primary">Retry same request/)
    const other = renderRegistration({ job: { ...job, gr_jobid: id(3) } })
    assert.match(other, /class="primary" disabled="">Retry same request/)
})
test('numbered and Void Jobs cannot start another allocation; Service Coordination membership does not create another record', () => {
    for (const blocked of [renderRegistration({ job: { ...job, gr_jobnumber: '1' } }), renderRegistration({ job: { ...job, gr_registrationvoid: true } })]) {
        assert.equal((blocked.match(/aria-label="Allocate number from [^"]+ Job Book"[^>]*disabled=""/g) ?? []).length, 4)
        assert.doesNotMatch(blocked, />Allocate number<\/button>/)
    }
    const html = renderRegistration({ mode: 'manage' })
    assert.match(html, /No new Job or number is created/)
    assert.match(html, /Add to Service Coordination/)
    assert.doesNotMatch(html, /<select/)
})
test('Staging reuses the create drawer without exposing numbering or scheduling', () => {
    const html = renderToStaticMarkup(createElement(Provider, { scope: 'unified-qa' }, createElement(Create, {
        stagingOnly: true, mechanics: [], equipmentList: [], sites: [], customers: [], siteContacts: [], servicePlans: [],
        onCreateJob: unavailable, onCreateCustomer: unavailable, onCreateSite: unavailable, onCreateContact: unavailable, onCreateEquipment: unavailable, onCreateScheduleOption: unavailable, onClose: unavailable,
    })))
    assert.match(html, /Save to Staging. No number is allocated and no email is sent/)
    assert.doesNotMatch(html, /Job number|name="jobNumber"/)
    assert.doesNotMatch(html, /Add schedule|Schedule date|Time window/)
})
test('unified Void rows have no allocation, management, spreadsheet-export or sending actions', () => {
    const html = renderToStaticMarkup(createElement(Table, {
        unifiedWorklist: true, jobs: [{ ...job, gr_jobnumber: '910001', gr_registrationvoid: true }], visibleStatuses: [122830001],
        viewState: { searchText: '', selectedJobType: 'all', officeAttentionFilter: 'all', scheduledJobsVisibility: 'all', sort: { column: 'created', direction: 'descending' } },
        onAllocateNumber: unavailable, onManageJob: unavailable, onViewStateChange: unavailable, onToggleStatus: unavailable, onResetToDefault: unavailable,
        onStatusChange: unavailable, onJobFieldsChange: unavailable, onJobNumberAllocation: unavailable, onEmailTechnician: unavailable, emailDeliveryStates: {},
        onEditJob: unavailable, onOpenJobCard: unavailable, onOpenEquipment: unavailable, mechanics: [], officeUpdates: [], scheduleOptions: [], stickyThroughColumnId: null,
    }))
    assert.match(html, />Void</)
    assert.doesNotMatch(html, /Allocate job number|Manage job|Paste Job numbers|Job book spreadsheet export|Click the row to copy/)
    assert.match(html, /disabled="">Edit/)
    assert.match(html, /Void entries cannot be sent/)
})

function renderWorklist(rows, tab) {
    return renderToStaticMarkup(createElement(Table, {
        unifiedWorklist: true, jobs: rows, visibleStatuses: [122830001],
        viewState: { searchText: '', selectedJobType: tab, officeAttentionFilter: 'all', scheduledJobsVisibility: 'all', sort: { column: 'created', direction: 'descending' } },
        onAllocateNumber: unavailable, onManageJob: unavailable, onViewStateChange: unavailable, onToggleStatus: unavailable, onResetToDefault: unavailable,
        onStatusChange: unavailable, onJobFieldsChange: unavailable, onJobNumberAllocation: unavailable, onEmailTechnician: unavailable, emailDeliveryStates: {},
        onEditJob: unavailable, onOpenJobCard: unavailable, onOpenEquipment: unavailable, mechanics: [], officeUpdates: [], scheduleOptions: [], stickyThroughColumnId: null,
    }))
}

test('Service Coordination table retains type and status filters for its server-managed worklist', () => {
    const rows = [
        { ...job, gr_jobid: id(10), gr_description: 'Managed site check', gr_coordinatormanaged: true, gr_jobtype: 122830004 },
        { ...job, gr_jobid: id(11), gr_description: 'Unnumbered staging' },
        { ...job, gr_jobid: id(12), gr_description: 'Registered book work', gr_jobnumber: '910001' },
        { ...job, gr_jobid: id(13), gr_description: 'Legacy staging work', gr_status: 122830005 },
        { ...job, gr_jobid: id(14), gr_description: 'Historical ledger entry', legacyBookEntry: { void: false } },
    ]
    const operational = renderWorklist(rows, 'operational')
    for (const text of ['Managed site check', 'Unnumbered staging', 'Registered book work']) assert.match(operational, new RegExp(text))
    assert.doesNotMatch(operational, /jobs-table-muted">Managed</)
    assert.doesNotMatch(operational, /Historical ledger entry/)
    assert.equal((operational.match(/role="tablist"/g) ?? []).length, 1)
    assert.doesNotMatch(operational, />Unconfirmed</)
    assert.match(operational, />Unnumbered</)
    assert.match(operational, />All jobs</)
    assert.ok(operational.indexOf('>Unnumbered</button>') < operational.indexOf('>Operational</button>'))
    assert.doesNotMatch(operational, />All types</)
    const all = renderWorklist(rows, 'all')
    for (const row of rows) assert.ok(all.includes(row.gr_description))
    assert.doesNotMatch(all, /jobs-table-muted">(?:Staging|Job Book)</)
    assert.match(operational, /Legacy staging work/)
    const unnumbered = renderWorklist(rows, 'unnumbered')
    assert.match(unnumbered, /Unnumbered staging/)
    assert.match(unnumbered, />Allocate<\/button>/)
    assert.doesNotMatch(unnumbered, /Registered book work|Historical ledger entry/)
    const legacy = renderWorklist([rows[4]], 'all')
    assert.match(legacy, /read-only/)
    assert.doesNotMatch(legacy, /Allocate job number|Manage job|>Edit</)
})

test('Service Coordination has one operational edit path and a coordinator-only stop-managing action', () => {
    const screen = readFileSync(new URL('../src/alpha/jobs/JobsScreen.tsx', import.meta.url), 'utf8')
    const table = readFileSync(new URL('../src/alpha/jobs/components/JobsTable.tsx', import.meta.url), 'utf8')
    assert.doesNotMatch(screen, /JobCorrectionsDrawer|workflowJob|mode="manage"/)
    assert.match(screen, /\{editingJob && \(\s*<JobEditDrawer/)
    assert.doesNotMatch(table, /Manage job|onManageJob|!isCoordinatorManaged/)
    assert.doesNotMatch(table, /unifiedWorklist && !isCoordinatorManaged/)
    assert.match(screen, /onStopManaging=\{canManageJobs \? stopManagingJob : undefined\}/)
    assert.match(table, /Stop managing/)
})

test('restricted Equipment editor includes road compliance but excludes maintenance, ownership and deletion', () => {
    const html = renderToStaticMarkup(createElement(Provider, { scope: 'restricted-equipment-test' }, createElement(EquipmentDrawer, {
        mode: 'edit', detailsOnly: true, equipment: { gr_equipmentid: id(91), gr_fleet: 'F1', gr_make: 'Make', gr_model: 'Model', gr_serial: 'Serial', statecode: 0 },
        customers: [], sites: [], equipmentList: [], jobs: [], isSaving: false, saveError: '',
        onClose: unavailable, onSave: unavailable, onDelete: unavailable, onSaveMaintenanceHistory: unavailable,
    })))
    assert.match(html, /Serial number/)
    assert.match(html, /WOF \/ REGO/)
    assert.doesNotMatch(html, /Delete equipment|Equipment Ownership|Site Check Availability|>Maintenance<|>Job History</)
})

test('existing Equipment uses the shared Job location tile before relationship editing', () => {
    const customer = { gr_customerid: id(92), gr_name: 'Power Forklifts' }
    const site = { gr_siteid: id(93), gr_name: 'Henderson', gr_address: '134 Railside Avenue, Henderson', gr_Customer: customer }
    const html = renderToStaticMarkup(createElement(Provider, { scope: 'equipment-location-summary-test' }, createElement(EquipmentDrawer, {
        mode: 'edit', detailsOnly: true,
        equipment: { gr_equipmentid: id(91), gr_fleet: 'F1', gr_make: 'Make', gr_model: 'Model', gr_serial: 'Serial', gr_Site: site, statecode: 0 },
        customers: [customer], sites: [site], equipmentList: [], jobs: [], isSaving: false, saveError: '',
        onClose: unavailable, onSave: unavailable, onDelete: unavailable, onSaveMaintenanceHistory: unavailable,
    })))
    assert.match(html, /Customer &amp; site/)
    assert.match(html, /Power Forklifts/)
    assert.match(html, /Henderson/)
    assert.match(html, /134 Railside Avenue, Henderson/)
    assert.match(html, /aria-label="Edit location"/)
    assert.doesNotMatch(html, /id="equipment-customer"/)
})

test('Jobs retain the selected sort regardless of whether they have a number', () => {
    const rows = [
        { ...job, gr_jobid: id(21), gr_jobnumber: '910001', gr_description: 'Newest numbered', createdon: '2026-10-07T00:00:00Z' },
        { ...job, gr_jobid: id(22), gr_jobnumber: '', gr_description: 'Older unnumbered', createdon: '2026-10-05T00:00:00Z' },
        { ...job, gr_jobid: id(23), gr_jobnumber: null, gr_description: 'Newest unnumbered', createdon: '2026-10-06T00:00:00Z' },
    ]
    const html = renderWorklist(rows, 'all')
    assert.ok(html.indexOf('Newest numbered') < html.indexOf('Newest unnumbered'))
    assert.ok(html.indexOf('Newest unnumbered') < html.indexOf('Older unnumbered'))
})
test('Equipment correction payload includes road compliance, excludes unrelated fields and rejects unsaved Sites', () => {
    const input = { fleet: ' F1 ', alternateFleetNumbers: '', make: ' Make ', model: 'Model', serial: 'Serial', siteId: id(92), registrationNumber: 'ABC123', complianceStatus: 122830000, wofRequired: true, currentWofExpiry: '2030-01-01', regoExpiry: '2029-12-01', maintenanceProfile: 9, ownershipType: 3, servicingStatus: 122830001 }
    const patch = detailsPatch(input)
    assert.deepEqual(Object.keys(patch).sort(), ['gr_fleet','gr_alternatefleetnumbers','gr_make','gr_model','gr_serial','gr_registrationnumber','gr_compliancestatus','gr_wofrequired','gr_currentwofexpiry','gr_regoexpiry','gr_servicingstatus','gr_Site@odata.bind'].sort())
    assert.equal(patch.gr_fleet, 'F1')
    assert.equal(patch.gr_registrationnumber, 'ABC123')
    assert.equal(patch.gr_wofrequired, true)
    assert.equal(patch.gr_servicingstatus, 122830001)
    assert.throws(() => detailsPatch({ ...input, siteId: 'prototype-site' }), /saved Site/)
})

test('Customer servicing bulk status uses the bounded Equipment field contract', () => {
    assert.deepEqual(servicingStatusPatch(122830001), { gr_servicingstatus: 122830001 })
    assert.throws(() => servicingStatusPatch(999), /valid Servicing Status/)
})
