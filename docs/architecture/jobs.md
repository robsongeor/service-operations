# Jobs Architecture

## Current status — 21 October 2026

The 10 October audit remains the source for findings A01–A06, but several of its deployment facts
are superseded. Signed assembly `1.0.24.0`, unified registration/workflow and the V3 managed
Service Coordination worklist are deployed. Registration now remains Staging when a mechanic is
selected and moves to With Technician only after confirmed dispatch. Job Book is the complete
numbered record; Service Coordination contains only explicitly managed, GreenTree-active Jobs.
Branch and personal-watch features are enabled, while Job Card progress summaries and automatic
Completion Review → Complete remain disabled. Real restricted-account, two-browser freshness and
completion/reconciliation acceptance remain open. See [current state](../../CURRENT_STATE.md),
[release readiness](../../RELEASE_READINESS.md) and the
[V3 release plan](../features/SERVICE_COORDINATION_V3_MANAGED_WORKLIST.md).

## Purpose

Jobs are the operational backbone for breakdown, service, and workshop work. A Job records
what must be done, where it occurs, its operational state, and the relationships needed for
scheduling, assignment, dispatch, completion, quoting, and history.

## Architecture

The Jobs feature separates presentation components, workflow hooks, Dataverse services,
typed domain constants, and completion orchestration. Other screens may open the shared Job
editing workflow, but they must not maintain an independent version of Job rules.

Job Status, Office Action, technician assignment, scheduling, Job Card progress, and Quote
linkage are separate concerns. A change in one must not implicitly rewrite another unless a
documented workflow coordinates them.

Scheduling is an operational capability. Only Full Access and Service Coordinator users may
view or create schedule options. Job Book Admin, Office Admin/Job Card Admin, Job Book Only, and
denied modes must not render scheduling controls or submit schedule-option writes from Job Book.
Route visibility and drawer visibility use the same `canScheduleJobs` access capability.

Initial technician selection is a Job Book capability, not a scheduling or dispatch capability.
Every role admitted to Job Book may select a mechanic while creating or correcting an entry;
denied users may not. Selecting the mechanic does not grant access to Scheduling, technician
email dispatch, Job Card review, or the Service Coordination worklist.

## External supplier assignment

Jobs may be assigned to an ad-hoc outside supplier without creating a fake Staff record. The
canonical `JobDetailsFields` mechanic selector exposes **Other supplier** in both Job Book and
Service Coordination drawers. Selecting it clears the internal `gr_Mechanic` lookup and requires
`gr_externalsupplierdetails` (up to 1,000 characters); selecting Staff or Unassigned clears the
external details. The API and registration plugin enforce the same mutual-exclusion rule.

The UI and every Dataverse query/write are guarded by
`VITE_EXTERNAL_SUPPLIER_ASSIGNMENT_ENABLED`. It defaults off so a frontend release cannot query a
missing Dataverse column. Enable it only after `gr_externalsupplierdetails`, the registration action
parameter, and the matching signed registration/restricted-access plugins have been deployed as one
compatible backend release.

External suppliers are deliberately outside the technician workflow: they do not appear in Staff
workload, cannot receive an Azure technician Job Card, do not create Job Assignment or submission
rows, and do not participate in the “all technician submissions received” transition. The saved
details remain visible and searchable in Job Book and in the canonical operational editor. Saving
an external supplier is treated as allocation because there is no in-app technician dispatch; users
should select it only after the supplier has been arranged, and use Action Required while booking or
follow-up is still outstanding. The local GreenTree safeguard routes closure to Completion Review;
operational completion remains an explicit canonical workflow. Repeated
suppliers can later be promoted to a dedicated
supplier directory without reinterpreting them as employees.

The server contract adds the optional `ExternalSupplierDetails` registration parameter and
`gr_job.gr_externalsupplierdetails` multiline text column. The regional ledger continues using its
existing `gr_mechanictext` snapshot for either the internal technician name or a bounded external
supplier snapshot. Schema, Custom API parameter, plugin assembly, guard and frontend must be
verified as one compatible release; the frontend flag must not be enabled before the column and
action parameter exist.

## Admin corrections (updated 1 December 2026, local implementation)

`canCorrectJobDetails` is separate from `canManageJobs`. `JobCorrectionsDrawer` adapts the canonical
`JobEditDrawer` in corrections-only mode, hosted by Legacy Job Book without navigating to `/jobs`.
`useJobCorrections` owns exact-record loading, bounded Customer/Equipment searches and scoped
Site/Contact choices. It never loads schedules, assignments, Quotes or submission evidence.

`jobCorrectionsApi` projects only changed description, order/PO, standard Job Book classification,
Equipment, Site, Contact and mechanic/other-supplier bindings. Service classification requires
Checkover/A/B/C; WOF and Site Check remain protected specialist workflows. Customer is represented through Site; its consistency is
validated, not separately written. Address displays the selected Site's address, without editing
a shared Site or moving Equipment. Historical unchanged Contact links are retained; changed links
must belong to the Site. The restricted Dataverse guard revalidates selected Staff as active and
assignment-enabled and keeps Staff mutually exclusive with another supplier. Opening does not
auto-select a previously empty Contact or change Job state. The shared editor's Job number,
status and office values never reach the correction PATCH.

Writes require the original exact ETag. A conflict blocks subsequent saves and offers explicit
reload/discard confirmation; no automatic retry or wildcard overwrite. A successful write with
failed readback is labelled saved and likewise requires reload. Successful saves invalidate shared
Job queries and replace the matching managed Job Book row; promoted Intake snapshots stay historic.
Technician snapshots/evidence, completion/maintenance history and operational children are untouched.
The ordinary coordinator editor retains its existing controls and save path. Dataverse write
authority and column-level enforcement remain separately approval-gated, not provided by UI roles.

Job Book is the complete numbered regional record. Service Coordination is the smaller shared
management worklist chosen by service coordinators. A Job appears there only when
`gr_coordinatormanaged` is explicitly `true`; null is not treated as managed. Job Book creation
explicitly saves `false`, while Service Coordination creation explicitly saves `true`.

The owner-only Analytics screen reports Job Book volume over a selected inclusive date range. It
reads minimal numbered-Job and regional-ledger projections, follows every bounded date-filtered
page, and de-duplicates only explicit registered/promoted Job links. It never infers linkage from
matching numbers. Short ranges group by day, medium ranges by week, and longer ranges by month;
void entries remain visible as retained history but are excluded from incoming-work totals and
trend calculations. Analytics is read-only and does not use Schedule Options as a proxy for work.

The same owner-only workspace has a **By technician** view backed by active positive-hour
`gr_greentreetimesheetline` rows. It uses the Staff lookup as technician identity, the GreenTree
work date as the activity date and Job number as the unit of work. Repeated lines for the same
technician and Job count once in a selected period; the same Job worked by two technicians counts
once for each technician. Daily averages use technician-days with posted labour, so weekends,
leave and dates before the 20 October 2026 import boundary are not treated as zero output. The
view supports day, week and month periods, technician and regional Job Book filters, sortable
technician comparisons and total posted hours. It remains read-only and does not interpret labour
as Job or Job Card completion.

Full Access and Service Coordinator users can add an existing numbered Job Book Job to Service
Coordination through the guarded `gr_ManageJobBookJob` action. They can use **Stop managing** on a
numbered Job through the guarded `gr_UnmanageJobBookJob` action. Stopping management changes only
membership: the regional Job Book record, permanent number, status, assignment, scheduling and
history remain. Unnumbered managed drafts cannot be unmanaged; they use the existing draft-delete
workflow. Office Admin and Job Book Admin have neither action. Personal watches are permitted only
for currently managed, non-Void and GreenTree-active Jobs, so an unmanaged Job also leaves every
watchlist response.

Operational and specialist type tabs are client-side views of the managed set and always open the
canonical `JobEditDrawer`; they never invoke `JobCorrectionsDrawer`. The corrections-only adapter
remains a restricted Job Book capability.

## Job Book quick actions (3 October 2026, local implementation)

Jobs and Legacy Job Book share `JobQuickActions`, `JobEmailComposer`, `usePrimaryJobEmail` and
`primaryJobEmailWorkflow`. The canonical numbered clipboard builder in `jobBookClipboard` copies
six tab-separated columns: technician, Job number, Fleet/alternate Fleets (or W/S), Customer,
blank, technician. Job Book adapts its existing row projection, including Intake snapshots;
copying does not fetch a directory, allocate a number, promote Intake or write a record.

Job Book presents one compact horizontal action row: **Edit entry** (including restricted managed-
Job corrections), icon-only copy/email controls and a permission-gated Void icon with a confirmation
dialog. Icons retain accessible labels and explanatory tooltips. Job Book retains its explicitly
permission-gated Intake handoff actions. The edit button styling is shared with Jobs. This
label/layout change does not unify Intake and managed-Job persistence or grant additional editing
authority.

`canEmailAssignedTechnician` grants FullAccess and JobCardAdmin the separate Job Book row action.
JobBookOnly cannot email. It requires a numbered managed Job, a linked technician with a valid
email, and an ordinary Job; Intake, Void and Site Check rows are not dispatched. The retired
Unconfirmed value is treated as Staging during migration.
Admins can edit the subject and email-only comments, not the recipient or technician allocation.
The corrections drawer itself still has no dispatch controls. Coordinators retain their existing
Jobs composer recipient controls.

The shared composer now performs a bounded assignment and Job Card history check when it opens.
With no prior activity it retains the existing compact first-send layout. If a request or additional
assignment exists, the same window widens with **Assigned technicians** attached on the right; it
does not open a second dialog. Coordinators can select an existing participant, add another
technician, prepare that assignment's scoped email, withdraw an active request with a reason, or
remove an additional assignment only when it has no request or submission evidence. Restricted
Admins see the same history for context but cannot change the allocation or select another
recipient. An unavailable or truncated roster/history read disables sending and requires retry.

Opening a Job Book preview performs one focused current-Job read, with no link or dispatch writes.
Sending rereads that Job and checks its ETag, assignment/email and rendered message data against
the preview, rejecting stale details with a reopen instruction. This is a preflight check, not an
atomic server-side allocation lock. The existing dispatch service queues delivery and the shared
hook monitors it in the background; duplicate clicks are blocked while delivery is pending.
Ordinary Job sends never modify Job status, assignment, GT/Timecloud markers or saved evidence.

## TimeCloud Job creation

New unified Job Book registrations and Service Coordination regional-number allocations call the
managed `/api/timecloudjobs` backend only after Dataverse has committed the permanent regional Job
Number. An unnumbered Service Coordination staging save cannot create a TimeCloud item; its
successful number-allocation step owns that call. The backend accepts only a regional
ledger ID and its linked Job ID, validates the caller against Dataverse, verifies the registered
ledger/Job pair, and uses a dedicated Dataverse application identity for the narrow confirmation
write.

TimeCloud authentication and the integrator key remain server-only. Creation is disabled unless
`TIMECLOUD_JOB_CREATION_ENABLED=true` is explicitly configured. During validation,
`TIMECLOUD_JOB_MODE=test` (also the fail-safe default) names every created item
`<Job Number> [TEST ONLY - SAFE TO DELETE] <Description>` and sets its custom code to
`JOBBOOK-TEST-ONLY`, making the test population easy to identify and remove. Test mode creates these
clearly marked disposable items automatically after registration/allocation. Production naming is
unlocked only by deliberately setting the mode to `production`. A disabled integration returns a verified no-op so
deploying it cannot turn a successful Job save into a misleading TimeCloud error. The backend obtains and caches
the temporary Bearer token, searches active Job Items by the exact Job Number prefix, and creates a
Job Item only when no exact match exists. The payload uses `<Job Number> <Description>`, the
configured `Job Number` layer, an empty group/children/export-code set, and no geofence. TimeCloud
assigns `code`.

The V2 production environment was promoted on 20 October 2026 and now uses
`TIMECLOUD_JOB_MODE=production`. Production items use `<Job Number> <Description>` and a blank
integration custom code. The test-mode behaviour above remains available only for controlled
validation and rollback-safe testing.

On confirmation, `gr_job.gr_timecloudentered`, `gr_timecloudjobitemid`, and `gr_timecloudcode` are
written together under the Job ETag. A lost response or failed Dataverse write is recoverable: the
next attempt finds the exact existing TimeCloud item and reconciles it instead of creating a
duplicate. Multiple exact matches or an existing match with different details stop for review.
The Job Book shows this confirmation as a read-only **TimeCloud Status**: **Uploading…** while a new
Job's automatic request is in flight, **Entered** only when the server has saved the returned
TimeCloud identity, and **Error** only after that request fails. Users cannot manually tick or clear
the confirmation. A retained Service Coordination allocation request remains an idempotent
recovery path when allocation succeeded but TimeCloud confirmation did not.

Required server settings are `TIMECLOUD_CLIENT_ID`, `TIMECLOUD_API_USERNAME`,
`TIMECLOUD_API_PASSWORD`, `TIMECLOUD_INTEGRATOR_KEY`, `TIMECLOUD_JOB_LAYER_ID`, and
`TIMECLOUD_JOB_MODE`; `TIMECLOUD_JOB_CREATION_ENABLED=true` is the independent release gate. Optional URL
overrides are `TIMECLOUD_API_URL`, `TIMECLOUD_AUTH_URL`, and `TIMECLOUD_AUDIENCE`. None are Vite
variables. Provision or verify the two identity columns with
`scripts/manage-timecloud-job-schema.ps1` before enabling the deployed endpoint. The controlled
test, cleanup, production-promotion and rollback procedure is in
[`../timecloud-job-integration-rollout.md`](../timecloud-job-integration-rollout.md).

Existing pilot-recipient restrictions, secure-link replacement confirmation and localhost send
blocking remain intact. No sending was tested against live services.

Before live use, approval-gated role work must verify Email Dispatch Create/Read/relationship
privileges and secure-link API authority, including server-side assigned-recipient validation for
restricted Admins. Browser capabilities and the preflight check alone cannot enforce that boundary.
See [email delivery](../email-dispatch-flow.md) for transport ownership.

The unified-workflow contract includes `gr_QueueInitialJobDispatch`. Behind the
`VITE_UNIFIED_JOB_WORKFLOW_ENABLED` gate, restricted Admin sends use a retained request ID and the
exact rendered message. The caller-scoped plugin rereads the Job and assigned technician, verifies
the Job row version and recipient, rejects Site Check/Void/unnumbered work and creates
one fingerprinted Email Dispatch row. Same-session uncertain retries reuse the identical request and
body. The Azure secure-link call remains separate. Provisioning is recorded in the rollout
documents. Nargiza's real-role delivery succeeded on 23 November; post-delivery allocation still
requires the local retained-request replay release and acceptance.
The V2 workflow enables this gate; default-off behavior applies to builds that omit it.

Nargiza's 23 November 2026 acceptance confirmed the former `1.0.26.0` restricted guard rejected the
Email Dispatch child because Dataverse added platform-owned Create metadata before PreOperation.
The deployed `1.0.27.0` guard now permits only the existing platform-managed field allowlist in
addition to the exact dispatch business fields; parent API, request, Job, recipient, subject, body
and fingerprint checks remain mandatory, and arbitrary/direct Email Dispatch creation remains
denied. The signed assembly-only update was verified against its live version/hash and all 29
enabled guards. A fresh restricted named-user send remains required for acceptance.

That fresh send delivered successfully and exposed the remaining lifecycle defect: V2 directly
PATCHed `gr_job.gr_status` after delivery, which the restricted guard correctly denied. Deployed
`1.0.30.0` source instead replays the exact retained dispatch request after `gr_emailsent = true`.
The caller-scoped transactional plug-in then changes only Staging or legacy Unconfirmed to With
Technician. It performs no update for Action Required, Complete, inactive, Void or already-updated
Jobs, and direct Office Admin status writes remain denied. The assembly is live; the compatible V2
client deployment and named-user acceptance remain open.

## Job number safety foundation (3 October 2026)

The [unified Job Book decision](../features/JOB_BOOK_INTAKE_DESIGN.md#unified-workflow-decision-3-october-2026)
separates registration, numbering and coordinator membership. Its first local implementation
protects existing numbers without switching persistence or requiring unprovisioned columns.
The next server/client slice now exists as local source and offline tests; see the authoritative
[transactional registration contract](../features/JOB_BOOK_INTAKE_DESIGN.md#transactional-registration-implementation-local-only).
Registration/plugin provisioning is recorded and the V2 workflow enables the feature; earlier
local-only headings describe history, not current activation. The production feature gate wires the same
screen boundary to 100-row Dataverse pages, validates continuation links, and applies server-side
Operational and Job Type filters. Legacy Unconfirmed rows are included with Staging-priority work. The
[isolated unified walkthrough](../features/JOB_BOOK_INTAKE_DESIGN.md#unified-screen-walkthrough-3-october-2026-sample-data-only)
retains its fixture endpoints and shared creation/correction controls. This is not a substitute for
the remaining schema, privilege, migration and specialist-workflow rollout.

`jobNumberPolicy` owns allocated-number detection, immutable editor checks, first-allocation
eligibility, retained-number deletion protection and the transitional regional import format.
`JobCoreFields` makes the number read-only for existing Jobs, and `JobsTable` no longer writes it
on blur. `buildJobUpdateFields` deliberately omits it for ordinary and completion saves;
`updateJobFields` rejects attempts to include it. Optimistic Job state never replaces the saved
number from an editor draft. Creation/import still preserves its existing initial-number contract.

`jobNumberGuard` reads only ID, number and ETag in batches of at most 40 selected IDs. Ordinary
bulk allocation is limited to 100 rows and rejects already-numbered, missing or changed Jobs before
the existing atomic changeset. Every PATCH still uses the displayed exact ETag, so a race after
preflight returns a conflict with no automatic retry. Dataverse's existing unique number key is
still required to reject a number already used by a different Job. Number strings retain leading
zeros and allow regional sequences to grow beyond four/five digits, up to the schema's 30 characters.

The canonical drawer hides ordinary Delete for numbered Jobs. The API rereads the exact record
and rejects numbered deletion; an unnumbered deletion uses that current ETag, protecting a concurrent
allocation. This is not a new cancellation action. When the unified runtime gate is enabled, remaining
direct number paste/create/import paths fail closed, Site Check number clearing is unavailable, and an
occurrence containing a numbered Job cannot be deleted. WOF corrections omit the number field and new
WOF Jobs remain unnumbered until the applicable guarded workflow allocates them. Specialist work uses
the guarded regional allocator from its owning workflow; allocation preserves type, evidence and
source relationships while creating the ledger. The signed `1.0.24.0` server package now enforces the
number invariants, and all 15 invariant steps are enabled and independently verified. Current V2/V3
clients therefore rely on both frontend fail-closed controls and server enforcement; any older manual
number writer is incompatible with the Auckland cutover. `tests/jobNumberPolicy.test.ts` covers
payload exclusions, permissions presentation, regional formats, bounded preflight, stale callers,
allocation/deletion races and fail-closed responses; drawer rendering is also covered by the
corrections UI tests.

## Major Dataverse Relationships


- A Job references a Customer and Site.
- Equipment is optional.
- The primary technician remains on the Job.
- Additional technicians are represented by Job Assignment child records.
- Schedule options and Office Updates are child records.
- Quotes may link to Jobs without becoming required for Job creation.

Detailed tables, columns, and relationship names belong in the relevant schema documents.

## Shared Components and APIs

The Jobs table restores an account- and Dataverse-environment-scoped IndexedDB snapshot for a fast
first render, while Dataverse remains authoritative. It refreshes every paged Job row in the
background and replaces the saved snapshot after success. SignalR carries bounded invalidation
events only; clients debounce those events and refresh from Dataverse. Technician time, materials,
and photos are selected-Job details rather than table-wide reads. Ordinary Jobs defer old evidence
until Historical submissions is opened; Site Check drawers retain eager evidence loading.

The authenticated app shell owns one connection for bounded Job, Equipment, and Staff invalidation
events. An active Jobs screen re-reads only `gr_mechanics` after a short debounce for a Staff event,
so technician names and assignment choices update across PCs without reloading the Job collection
or the browser page.

Job invalidations are not replayable while a laptop is asleep or disconnected. The app-shell
provider therefore invalidates currently observed Job-dependent queries after SignalR reconnects and
when a hidden tab becomes visible; a mounted legacy global Jobs list performs one debounced
authoritative refresh. This closes missed-event gaps without background polling or constant
Dataverse queries.

Jobs startup is deliberately split into progressive phases. The table phase loads Jobs plus the shared,
account-scoped Staff directory and the Schedule Options and Office Updates that directly drive visible
table filtering and summaries. It
does not request the full Equipment, Customer, Site, Site Contact, Quote, Assignment, or Equipment
Service Plan collections. Job create opens immediately from its supplied context; its Staff selector,
exact Equipment refresh, maintenance plans, selected-Customer Sites, and selected-Site Contacts each
have independent loading/error/retry state. Job edit
opens immediately from the selected summary, refreshes one exact Job independently, loads Equipment,
Customer, Site, Site Contact, and Service Plan editor data through bounded search or selected-parent
queries, loads at most 50 linked Quotes only when the Quotes tab opens, loads at most 50 linked
Assignments only when the Job Card tab opens,
and fetches Job Card child rows and photo metadata only when that tab is selected. The exact Job core
and Job Card metadata are shared by stable focused query keys across Jobs, Scheduler, Customer
Dashboard, Equipment, and WOF entry points. A photo body is fetched only when the operator opens that
photo and is released shortly after the preview is no longer observed. Core, editor-reference,
Quote, Assignment, Job Card metadata, and photo-body failures have scoped retry states. Save is unavailable until exact Job
core and relationship choices are ready, preventing a partial reference load from clearing a valid
Dataverse relationship. Concurrent reference opens share their respective in-flight request and
focused values use bounded stale and cache windows rather than route-local lifetime.

Scoped `useJobs()` consumers do not inherit those two full-table reads. Customer Dashboard supplies
Schedule Options and Office Updates filtered to its selected Customer's loaded Job IDs, while
Scheduler supplies its visible-window Schedule Options and Office Updates filtered to the Jobs in
that window. A smaller scoped consumer that supplies neither receives empty supporting collections
instead of silently requesting every Schedule Option and Office Update in Dataverse.

Job create/edit drawers use shared drawer presentation and shared searchable selectors.
Creation additionally composes the shared Equipment location tile/editor: choosing a machine
fills its current Customer/Site; explicit location edits update the asset before Job creation.
See [Equipment location during Job creation](equipment.md#equipment-location-during-job-creation)
for concurrency, immediate-save semantics, history preservation, and restricted-role boundaries.

For new Jobs without Equipment, Customer, Site and the Site's non-empty address are required.
`jobCreationLocationErrors` is the shared rule used by Create Job and new Job Book Intake.
The existing Customer and Site components expose required labels and field errors; the address
is shown read-only from the selected Site rather than collected as duplicate Job data. Changing
Customer clears the dependent Site/address. Contact remains optional. Before a single managed
Job is written, `createJob` reuses the exact Site reader to verify its Customer and address;
failed verification prevents the POST. Equipment-linked creation adds no extra location read.
Existing Job/Intake edits and batch historical imports are unchanged. These client service guards
are not a Dataverse security boundary or a new table-level requirement.

Their Equipment and Customer comboboxes debounce remote Dataverse search and cap results at eight;
Customer Sites, Site Contacts, the exact selected Equipment, and its Service Plans load only after
their parent is selected. Superseded requests abort, the source screen's exact Equipment/Customer/Site
defaults render immediately, and a secondary dependency failure does not blank or close the drawer.
The shared Staff directory is reused across mounted Job consumers instead of being fetched separately
by every drawer entry point. Existing relationships remain visible while scoped results merge into
the editor.
The Scheduling tab expands its canonical schedule section immediately: an existing visit is shown
without another click, while an unscheduled Job opens directly on the add-schedule fields.
Their inline New Equipment panel accepts primary Fleet Number, alternate Fleet Number, and Serial;
any one identifier is sufficient for creation. Alternate Fleet input is normalized through the
canonical Equipment identifier rules and saved to the existing `gr_alternatefleetnumbers` column.
Scheduling and Customer Dashboard entry points reuse the Jobs workflow. Completion is routed
through the completion framework rather than screen-specific writes.
The Jobs-table email action opens the feature-owned Job Card composer instead of handing off to a
desktop email client. Recipient, subject, and optional email-only technician comments remain
editable, while a bounded preview shows the Outlook-safe HTML card. Technician comments are bounded,
escaped, stored only as part of the Email Dispatch body, and do not rewrite the Job description.
On localhost and other loopback hostnames, the composer remains available as a preview but every
primary and additional-technician send path is disabled before link generation or Email Dispatch
creation. Operators must open the deployed application to send a real Job Card, preventing local
origins or development configuration from reaching technicians.
The composer uses an 840px desktop width with a viewport-safe responsive limit so subjects, comments,
contact details, and the card preview remain readable without changing shared dialog dimensions.
The email preview and delivered card use the same combined Fleet Number presentation as Job Book:
primary followed by normalized alternates separated by ` / `.
The secure technician portal includes a client-side **Download filled Job sheet PDF** action. It
reuses the tracked interactive template and current unsaved technician form values without changing
Job state or storing a generated document.
Open Job Card is enabled as a bounded pilot only when the actual email recipient is Mou
(`mou@liftrucks.co.nz`), Ricardo (`ricardo@liftrucks.co.nz`), Lasantha (`lasak2013@yahoo.com`),
Shalvin (`shalvin2017prasad@gmail.com`), Sabbi (`sabbi@liftrucks.co.nz`), Nilanga
(`nilanga@liftrucks.co.nz`), Anura (`anura@liftrucks.co.nz`), Asneel
(`asneel_kumar98@yahoo.co.nz`), Nuwan (`nuwansampath911@gmail.com`), Rocky
(`rocky@liftrucks.co.nz`), Anthony (`anthonyc@liftrucks.co.nz`), Richard
(`richardc@liftrucks.co.nz`) or George's manually entered test address (`georger@liftrucks.co.nz`).
Mou's obsolete personal address is no longer accepted.
Every other recipient remains disabled, generates no secure link, and receives no portal URL. The
authenticated server endpoint enforces the same allowlist. Editing the recipient away from an
approved address disables the action immediately. The preview and delivered card show the Job's linked Site Contact name,
phone, and email when those values exist, or state that no Site Contact is assigned. Confirmed sends create an Email Dispatch
request and return immediately; Power Automate performs delivery asynchronously and the table shows
Sending, Sent, or Failed. Existing unused links for non-pilot recipients remain unchanged while
broader online Job Card access is paused.
Email Dispatch owns confirmed delivery. Ordinary Job dispatch no longer writes legacy Job Card
Status; Site Check dispatch retains its existing status updates. Azure link creation alone is not
evidence of successful delivery.
Jobs action feedback is announced as a bottom-right toast, can be dismissed explicitly, and clears
automatically after five seconds. A new message replaces the previous timer safely.
Canonical operational completion dialogs require linked Equipment and a whole-number hour-meter
reading. This is not a universal server invariant for all writers. GreenTree reconciliation now
routes closure to Completion Review locally, without invoking type-specific effects; deployment
and historical-state checks remain (audit A03). Jobs may exist without Equipment.
Every completion dialog also displays a required Job Completion Date, initially today and editable
to a valid non-future date. The selected calendar date is stored in the existing Job Completed Date
column for every Job type. That same calendar date is stored as the Job's meter-recorded date, so the
completion dialog does not ask for a duplicate date. The latest dated completed Job with usable meter evidence
(or a valid office-processed open-Job reading when that feature is enabled) is the operational current
reading. The Equipment current-meter fields are used only when no completed Job reading exists.
For every completion type, the hour-meter input is the first editable field and receives initial
focus. Job Completion Date is the adjacent field immediately after it in DOM and keyboard order, so
Tab moves directly from Hours to Date. Estimate controls follow that primary pair; an active estimate
is displayed in the hour field as read-only.
Completion advances the Equipment snapshot only when the new reading date is the same as or later
than that operational date; meter value and form-submission order do not determine which reading is current.
Before a non-Service completion updates Equipment, the shared write service re-reads the Dataverse
row and uses its ETag so a stale browser or concurrent completion cannot replace a newer-dated
reading. Breakdown, Workshop/Prep, and Site Check completions use the general hour-meter dialog; WOF
collects the hour meter alongside its new expiry. Service completes only the Job; completed A/B/C
Service Jobs are then read as maintenance history and Checkover remains usage-only. Generated Site
Check Jobs retain their occurrence/schedule completion orchestration.
After any completion workflow succeeds, reconciliation is bounded to the completed Job and its
Equipment. The client re-reads the exact Job, exact Equipment, that Equipment's complete linked Job
history, and only that Equipment's Service Plans; it then recalculates due dates and patches the
matching row in any mounted Jobs register. Error recovery uses those same focused reads. This keeps
historical hour-meter and maintenance calculations authoritative without reloading the global Jobs,
Equipment, or Service Plan collections, and the completed status is visible without reopening the
focused Job editor.
When the optional Hour Meter Reading Type schema is enabled, a manager may use a clearly marked
estimate when a physical reading is unavailable. Actual is the default; estimated values remain in
history and forecasting with a confidence penalty. Both columns are provisioned in the target
Dataverse environment, but the application still omits them unless its release gate is enabled.
The completion control is worded for the operational case where a technician did not record hours.
It is enabled only when an accepted previous completed Job reading exists. With sufficient history
the value is projected to the completion date; with limited history the last accepted Job value is
carried forward conservatively. With no usable prior Job evidence the application refuses to invent
an estimate. One combined control owns this choice and, when selected, displays the calculated value,
confidence, non-editable state, and Estimated classification together. The classification remains
visible in later history. Both actual and estimated readings use the selected Job Completion Date.
The same gated schema stores that value as a Date Only meter-recorded date, and—not Job number or
office processing order—it owns forecast chronology. A late-entered historical Job is retained
without replacing a newer Equipment current reading.
When that optional schema gate is disabled, the visible Job Completion Date is also the effective
meter reading date. Lower readings from an earlier completion date are therefore accepted as
historical evidence without a reset warning or regression of the Equipment current meter.
The completion dialog shows the value and date from the latest dated completed Job reading. It falls
back to the Equipment current-meter snapshot only when no completed Job has usable meter evidence.
  The Service completion hour-meter dialog uses a bounded two-column layout at normal widths and a
  single-column layout on narrow viewports; long Equipment labels and native number inputs must shrink
  inside the dialog rather than expanding its grid tracks. It displays the effective Job Number as a
  prominent full-width reference so office users can match the completion to external systems; an
  unsaved edited Job Number takes precedence over the last loaded Dataverse value.
It preflights every service-plan level that the selected service will satisfy. Missing plans disable
completion and expose the canonical Power Type, Service Programme, Maintenance Profile, and custom
configuration controls inline. Saving patches only those Equipment maintenance fields and runs the
shared service-programme synchronizer; the dialog remains open and enables completion only after all
required active plan rows exist. Until then, plan-dependent content—including the schedule summary,
hour-meter entry, completion effects, and completion action—is not rendered.
Chargeable Invoice intake also reuses the canonical Job-create drawer when an extracted Our Ref
has no exact Job match. That entry point requires a Job Number, leaves authoritative relationship
selection with the manager, and returns the created Job through the invoice feature's existing
exact-match API before the invoice can be imported. Extracted equipment identifiers initialise the
shared Equipment selector: one exact compatible fleet/serial match automatically selects the
existing Equipment and its authoritative Customer/Site; ambiguous or conflicting matches remain
unselected. No exact identifier match opens the existing new-Equipment panel with invoice values
prefilled for confirmation. Neither path silently creates Equipment. Its initial Job Description
uses the concise final segment of the extracted GreenTree headline rather than Work Completed. This
historical invoice-recovery entry point defaults Job Status to Complete and copies only a meaningful
extracted GreenTree Order No into the editable Job Order Number; standard Job creation retains its
existing Unallocated default. The invoice entry point awaits a bounded Equipment identifier lookup
before resolving a match or rendering the editor; it does not load the global Equipment register.

Spreadsheet Job Import is a separate authenticated management screen at `/job-import` for controlled
historical migration. It accepts the seven-column Excel clipboard contract Job Number, Date,
Mechanic, Model, Fleet, Customer, and Description. The browser parses Date Only values without a
timezone conversion and reviews every row against the authoritative Jobs, Equipment, and Staff
collections before any write. Fleet matching covers primary and alternate Fleet Numbers. Customer
is always derived from the matched Equipment's Site; spreadsheet Customer and Model values are
ignored because the matched Equipment record is authoritative. Equipment without a Site or Customer,
plus missing, ambiguous, or duplicate relationships, block a row. The spreadsheet Job Number is a
read-only source reference and is never written to the new Job. Review can
be filtered to every non-imported row containing either an error or warning. Row-level correction
remains available for Date, Fleet, Mechanic, and Description.

Selected ready rows are created as unnumbered historical Complete Breakdown or Workshop Jobs in one
Dataverse changeset. All selected creates succeed or none do. Only the regional allocation system may
later assign their permanent Job Numbers. Spreadsheet Date becomes
Completed Date. This controlled migration does not synthesize hour-meter evidence or run current
Equipment maintenance completion effects; it therefore must not be used in place of the normal
Job-completion workflow. A source row containing several Fleet Numbers remains blocked because one
managed Job can reference only one Equipment and the importer never invents Job-number suffixes.

The Jobs table does not accept copied or pasted Job Numbers. Existing numbers remain visible and
searchable, while all new permanent numbers are assigned only by the regional allocation system.

Job Book Intake is a separate organization-owned Dataverse ledger, not an Unset Job type. Creating
an Intake row atomically receives its Job Number from the `gr_jobbookentry.gr_jobnumber` AutoNumber;
the browser never calculates the next number. Intake, Legacy, Void, and Promoted stages remain
outside managed Job type tabs. The GreenTree entry marker and Timecloud Entry are independent
administrative booleans on both Intake and managed Job records; neither is inferred from Job status
or from the other marker. `gr_greentreestatus` stores only `open`, `closed` or `finalised` and is
displayed as **Open**, **Closed** or **Finalised**; an unset entry marker displays **Not entered**.
The Job Book Legacy table saves them individually with ETag concurrency protection. Promotion is
intentionally disabled until one server-side idempotent operation can create the Job and mark the
Intake row Promoted together; both Job Number alternate keys are Active.

Job Book uses a dedicated lightweight Equipment picker projection rather than the full Equipment
management payload. That index contains Equipment identity plus its authoritative Site/Customer
display context, is scoped by Dataverse environment and signed-in account, and uses an IndexedDB
snapshot for immediate repeat loads followed by a background refresh. Staff is an independent shared
query and cannot block the Job/Equipment shell. Customer selectors issue debounced, abortable bounded
searches and seed the currently saved Customer so a delayed response cannot clear it. The add-machine
dialog loads Sites only after a Customer record is selected, cancels superseded Customer/Site reads,
and exposes independent retries. Free-text Customer details remain permitted for unconfigured legacy
intake, but Site suggestions require a linked Customer.

## Operational Job Status Lifecycle

| Status | Intended meaning | Intended entry rule |
| --- | --- | --- |
| Staging (stored as `Unallocated`) | The Job is being prepared and has not yet been successfully dispatched. A technician may be tentatively selected without changing this lifecycle state. | New operational Jobs begin here. A final technician withdrawal may return a With Technician Job here when no current technician ownership remains. |
| With Technician (stored as `Allocated`) | At least one technician has been successfully sent the Job. This covers queued, travelling and in-progress work; it does not claim that work has physically started. | A confirmed Job Card dispatch moves only a Staging Job to With Technician. Selecting a mechanic without dispatching does not move the Job. |
| Action Required | Legacy lifecycle value for a Job deliberately diverted from the normal workflow. | This is the user-facing name of the existing `Waiting for parts` Dataverse option. New follow-up uses Office Attention/current office action instead of freely changing lifecycle status. Its numeric option-set value is unchanged. |
| Completion Review | Every current required technician return has been received and the submitted evidence needs office processing before operational completion. A classified A/B/C Service may already supply provisional service hours and date at this stage. | The latest lifecycle for every required current assignment must be received or explicitly withdrawn. Action Required is never automatically overridden. |
| Complete | Operational completion is accepted with required evidence and type-specific side effects. | GreenTree closure alone must not complete a job with missing evidence (owner decision 10 October). Technician answers/submission alone never set Complete. |

**Staging** and **With Technician** are the agreed coordinator-facing labels. The existing
`Unallocated` and `Allocated` Dataverse Choice values remain the active storage contract. Legacy
Unconfirmed `122830005` is no longer an active status: it is displayed/filtered as Staging until a
controlled migration rewrites it to `122830001`, after which the Choice option can be retired.
Assignment, schedule and Job Card progress
are facts shown alongside the lifecycle rather than additional operational statuses. Service
Coordination should expose progress such as **Not sent**, **Awaiting 2 cards**, **1 of 2 received**,
**All cards received** and **Link expired** without requiring the coordinator to open every Job.
The target also renames the existing Dataverse labels `Waiting for parts` to **Action Required** and
`Review` to **Completion Review**, while retaining the five active numeric values. Label publication
and evidence-based correction of historical rows are separate operations; see
[Job Status Lifecycle Schema and Historical Migration](../job-status-lifecycle-migration.md).

Office attention and personal watching are separate concerns. Existing
`gr_officeattentionrequired` remains a shared operational signal for every coordinator working that
branch. A dedicated user-owned Job Watch keeps a Job on one signed-in user's personal list without
leaving its lifecycle incorrectly in Staging or changing the shared attention state. Branch work is
shared: Auckland's coordinators see the same Auckland queue while keeping independent watchlists;
Christchurch sees Christchurch work by default. The schema, identity, migration and security
boundary are defined in [Job Branch Scope and Personal Watchlist](../job-branch-and-personal-watchlist.md).

Operational status is workflow-owned in the current local release candidate. The Service
Coordination table and ordinary Job editor display status but do not offer a status selector. A
normal Job save omits `gr_status`, completion date and hour-meter evidence, preventing a stale
drawer from overwriting a dispatch, submission or review transition. New Jobs start in Staging;
confirmed dispatch, final required submission and final required office processing own the later
transitions. The only creation exception is the explicit historical-invoice recovery path, which
may create an already-completed historical Job.

The normal worklist continues to exclude GreenTree Closed/Finalised rows. A separate **Workflow
exceptions** view loads only coordinator-managed, GreenTree-terminal Jobs that are not operationally
Complete, so external closure no longer makes an incomplete Job invisible to coordinators.

### Reviewed Job Card completion

The current manual WOF completion dialog remains a transition mechanism until its replacement Job
Card evidence and atomic processor are implemented and accepted. Service classification is now
required when the Job is created, and office-processed Job Card hours provide the completion meter.

The target design gives each completion-sensitive Job type a completable technician Job Card:

- A **Service Job** carries Checkover/A/B/C on the Job before dispatch. Its processed Job Card
  supplies the dated completion meter. Completing it changes the Job only; maintenance reads
  completed A/B/C Jobs instead of requiring A/B/C plan-baseline writes.
- A **WOF Job Card** must capture every value required by the existing WOF completion operation,
  including the Job Completion Date, completion hour meter and its recorded date/classification,
  and the new WOF expiry date. Accepted evidence must remain tied to the explicit WOF Inspection and
  Equipment so the inspection history and authoritative Equipment expiry can be updated atomically.
- Shared time, parts, story, photos, further-work and safety evidence continue to use the normal Job
  Card contract. Type-specific completion answers extend that contract; they do not create a second
  unrelated submission workflow.

Automatic **Completion Review → Complete** processing runs after every current required Job Card
lifecycle is submitted and office-processed. The final action selects the latest dated reading from
the current technician lifecycles, rejects different readings on the same latest date, and verifies
that the saved Job Card Equipment still matches the Job. It then completes the Job and, when the
submitted date is not older than the Equipment snapshot, advances `gr_currenthourmeter` and
`gr_currenthourmeterrecordeddate` in the same ETag-protected Dataverse change set. A newer Equipment
snapshot is retained while the completed Job still keeps its historical reading. The transition
accepts With Technician or Completion Review, stamps the server completion date, and does not depend
on GreenTree Closed/Finalised. It does not invent missing readings or perform WOF side effects.

Classified A/B/C Service Jobs publish an earlier provisional maintenance event when every current
required Job Card is submitted. The server selects the same latest dated current-lifecycle reading,
rejects invalid or conflicting evidence, verifies Job and Equipment identity, and atomically writes
the Job reading/provisional provenance, Completion Review status and a not-older Equipment current
meter. It deliberately does not write `gr_completeddate` or mark the Job Complete. The maintenance
resolver can therefore show the reported service and recalculate its next due point immediately,
with an **Awaiting office review** label, while office staff finish GreenTree entry. Final office
processing replaces the provisional provenance and records authoritative completion. Missing or
conflicting meter evidence never blocks the lifecycle move to Completion Review, but it does block
the provisional meter and service-history update.

For Service work, Checkover/A/B/C must already be saved on the Job. Completing an A/B/C Job makes
that Job available to the existing cumulative servicing-history resolver; no Equipment Service Plan
baseline is rewritten. Checkover updates usage/current-meter evidence but does not satisfy a planned
service level. Scheduled reconciliation uses the same completion transaction for filed cards, so a
transient failure can be retried without splitting Job and Equipment state.

The one-time production reconciliation on 1 December 2026 applied the same evidence boundary to
historical data. Its exact ETag-bound plan changed and re-read 223 eligible Jobs; 12 were already
Complete, so the post-apply audit reports 235 qualifying Complete Jobs and no remaining candidate.
The reusable plan/apply script also verifies the current Dataverse technician roster and requires an
exact fingerprint plus a new rollback backup before writing. It intentionally leaves Staging,
unsettled-meter, roster-conflict and not-fully-processed records unchanged. This historical data
correction is not evidence that the compatible automatic backend release or its dedicated meter
writer has been deployed.

Retiring the remaining WOF manual completion dialog is a later cutover step after its schema,
technician form, review/correction handling, atomic processing, retry/idempotency, migration
compatibility and live acceptance are complete. See [Technician Job Card Submission](technician-job-submission.md),
[Maintenance](maintenance.md), [WOF](wof.md) and the active backlog in [`TODO.md`](../../TODO.md).

The registration exception was corrected in source on 19 October 2026: ordinary registration and
WOF creation now remain Staging even when a technician or supplier is selected, and the restricted
guard enforces the same payload. Deployment and historical reconciliation remain separate approved
phases. Current exceptions must be fixed rather than treated as accepted lifecycle rules:

- GreenTree reconciliation records only the factual external state (`open`, `closed` or `finalised`)
  and the GreenTree-entry marker. It must not change the operational Job status or perform
  completion side effects.
- Card reconciliation checks current Azure assignment/link lifecycles and fails closed when the
  roster cannot be verified. Cursor-aware discovery advances through pending and filed cards.
- Office processing attempts the direct transition. The Job Card reviews screen also exposes an
  authenticated, bounded **Reconcile Job statuses** action that retries safe Completion Review and
  Complete transitions and reports moved/completed/failed counts. This remains an explicit operator
  tool; deployment, shared-store acceptance, scheduling and alerting are separate release gates.
- Job Book also invokes the shared reconciliation endpoint. The scheduler is not its only caller.

The missing-evidence gate and multi-technician checks are implemented and locally tested. Review the
[release checklist](../../RELEASE_READINESS.md) for deployment, named-record, partial-failure and
monitoring acceptance.

Job Number allocation and GreenTree confirmation are separate events. Admin may need time to create
the newly numbered Job in GreenTree, so allocation must not immediately interpret a GreenTree `404`
as a meaningful failure. GreenTree delta reconciliation is shared by Job Book and Service
Coordination. A future delayed direct-lookup/retry policy will provide an explicit grace period;
absence from a `modifiedSince` delta response is never evidence that a Job does not exist.
The Job Book displays the stored external state as **Open**, **Closed** or **Finalised**; unmatched
rows display **Not entered**. This status is independent from the operational Job lifecycle.
The status-specific polling and provisioning contract is documented in
[GreenTree Job Status Synchronisation](../greentree-job-status-sync.md).

## Important Business Rules

- Job descriptions support up to 4,000 characters across managed Jobs and Job Book Intake. The
  shared UI and service boundary enforce the same limit as the Dataverse columns.
- Opening a Job from Jobs, Scheduler, Customer Dashboard, Equipment history, or WOF displays the
  canonical drawer immediately from the available summary. The drawer then refreshes the exact Job;
  editing and saving unlock only after that authoritative core arrives, preserving complete
  Customer/Site/Equipment context without delaying the shell for unrelated lookups or photos.
- Ordinary creation and historical import must submit an empty Job Number. Existing numbers are
  read-only and permanent. The regional allocation system is the only approved writer, and the
  Active `gr_job_jobnumber_key` alternate key remains a uniqueness safeguard.
- Breakdown, Service, and Workshop Jobs may exist without Equipment.
- Site Check is a protected Job Type created only by the Site Check workflow. It is excluded
  from ordinary Job creation options, requires Equipment, and reuses the canonical Job
  payload mapping inside an atomic Site Check transaction.
- Service Coordination excludes Site Check Type and no longer exposes a Site Check tab. The
  dedicated Site Checks workflow owns generated Site Check work. Versioned view migration moves an
  old saved Site Check selection to the supported managed-work view while preserving status,
  search, sorting, office/scheduled filters, reset behavior and sticky-column preferences.
- Job Status and Job Card Status are never interchangeable.
- Completion Review is not completion. A classified A/B/C Service may provide visibly provisional
  servicing evidence after every required submission, but every current required card must still be
  office-processed before the Job becomes Complete.
- Every Job completed through an operational completion workflow must have linked Equipment and
  capture its completion hour meter. Controlled historical spreadsheet migration may create a
  completed record without meter evidence, but never updates Equipment meter or maintenance state.
- Completed Job readings are accepted by default. Sequence analysis may display an isolated value
  as Potentially incorrect, an unresolved drop as Possible reset, or a sustained lower increasing
  sequence as Confirmed reset; these assessments are derived and do not rewrite history.
- Historical Unconfirmed Jobs are compatibility-mapped to Staging and remain visible, assignable,
  schedulable and dispatchable until migration. Unconfirmed is absent from tabs and editable choices.
- Office attention is independent of operational Job Status, and Office Update history is
  append-only.
- Assignment instructions, dispatch state, and Job Card state are assignment-specific.
- Dispatch state changes only after successful dispatch.
- Successful dispatch moves only an Unallocated Job to Allocated. When the latest lifecycle for
  every non-withdrawn technician assignment has submitted evidence, an Allocated Job moves to
  Completion Review. Active, expired, replacement and truncated lifecycle histories block that
  transition conservatively. After office processing completes every current card, the backend
  atomically records the selected reading on the Job, advances the Equipment snapshot when it is not
  older, and marks the Job Complete. GreenTree status does not determine this operational outcome.
- Generated Site Check Job status changes from both the Jobs table and Job drawer route
  through `siteCheckCompletionApi`. It reloads the parent and every sibling, blocks progress
  on expected-count mismatch, and atomically completes the final Job, occurrence, and
  Schedule rollover with ETags. Post-write reconciliation handles concurrent final Jobs and
  idempotent retry. Reopening a completed generated Job atomically reopens its parent
  occurrence but does not roll the recurring Schedule backward. Its technician may be
  reassigned, but its protected Job Type and original Site/Equipment
  relationships cannot be changed. Job Card Status remains outside this workflow.
- Generated Site Check Jobs remain unnumbered until the regional allocation system assigns their
  permanent numbers. The Site Check drawer cannot paste, replace or clear Job Numbers.
- New Site Check Jobs share an occurrence description in the form
  `<Frequency> checks for <dd/mm/yyyy>`, where the date is the Monday starting the
  occurrence's New Zealand-local week. Historical descriptions are not backfilled.
- A confirmed Site Check occurrence deletion removes all of that occurrence's generated
  Jobs atomically before removing the parent. It does not use ordinary per-Job deletion and
  cannot partially preserve a generated set.
- The public technician Job Card route is `/portal/job/:token`. It validates a random token
  through the server API and returns a deliberately minimal Job projection. The browser
  never receives Dataverse credentials or direct anonymous Dataverse access.
- Existing technician email actions generate a fresh secure submission link before
  preparing or dispatching the email. The primary technician's existing email address is
  required before token generation. Replacing an active unused link requires confirmation
  because only the newest token hash remains valid. Resending after a technician has already
  submitted or the office has closed their card preserves that immutable evidence and creates
  a new submission cycle for the same Job and technician; it never reopens or overwrites the
  earlier card.
- Primary technician Job Card email uses the Email Dispatch/Power Automate delivery path from both
  the Jobs table and Job drawer. The table uses a non-blocking in-app composer and formatted HTML;
  assignment sends reuse the same formatted card. Generating a link does not change operational Job
  Status. Azure owns ordinary Job Card lifecycle; legacy Sent updates are retained only for Site Checks.
- Ordinary technician submissions retain story, hour meter, time/travel, parts and observations in
  Azure Table with private Blob photos. Submission creates pending-review evidence without changing
  Dataverse Job Status, legacy Card Status, Completed Date, Equipment hours, maintenance or assignments.
- The neutral Job cards table action opens the canonical Job drawer. Its ordinary Job Card tab shows
  authenticated Azure link/submission history and links to the office review screen, without a legacy
  status selector, legacy submission counter or status-based email lockout. Old Dataverse submissions,
  photos and PDFs remain explicitly historical and read-only. See
  [Technician Job Card Submission](technician-job-submission.md) for the API and lifecycle contract.
- Site Check occurrence submissions retain their separate Dataverse child records, File photos and
  existing office controls. Their service identity and schema are not retired by the ordinary Job Card
  cleanup. No historical evidence or generic Job Photo capability is deleted.
- Historical Jobs and their relationships are preserved.

## Extension Points

Add new Job types, completion workflows, assignment capabilities, or office actions through
typed domain modules and shared orchestration. Extend all entry points together when a rule
is cross-feature.

## Implementation Constraints

Use named Dataverse Choice constants. Keep Dataverse requests in services and multi-record
transitions in workflow APIs. Update local state after mutations. Do not duplicate completion,
allocation, or schedule logic inside tables or drawers.
Job creation must call the shared duplicate-number preflight; feature entry points must not issue a
Job POST directly.

## Related Files and Documents

- [`../../src/alpha/jobs/JobsScreen.tsx`](../../src/alpha/jobs/JobsScreen.tsx)
- [`../../src/alpha/jobs/hooks/useJobs.ts`](../../src/alpha/jobs/hooks/useJobs.ts)
- [`../../src/alpha/jobs/services/jobsApi.ts`](../../src/alpha/jobs/services/jobsApi.ts)
- [`../../src/alpha/jobs/components/JobEditDrawer.tsx`](../../src/alpha/jobs/components/JobEditDrawer.tsx)
- [Technician Job Card Submission](technician-job-submission.md)
- [Scheduler](scheduler.md)
- [Dataverse](dataverse.md)
- [Hour-meter reading classification schema](../hour-meter-reading-classification-schema.md)
