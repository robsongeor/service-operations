# Customer Dashboard Architecture

## Persistence boundary — 10 October 2026

The Customer Info draft editor does **not** persist every field. Some Customer name/accounts,
contact, notes and operating-hours draft values stay in browser memory; some Site changes use
real writes. A Save action must not imply the entire draft reached Dataverse.

**Owner decision:** hide unfinished editing until it has proper persistence. This audit records
the decision; the UI change remains to be implemented. Keep working Site settings, PO-contact
settings, inline Customer/Site creation and Equipment transfer. The direct Add Site header button
was intentionally removed; shared creation workflows are not obsolete.

GreenTree account name is Site-level reference data, separate from the operational Customer.
See [mapping ownership](../greentree-site-customer-mapping.md) and audit A07 in the
[application audit](../reviews/2026-10-10-application-audit.md).

## Purpose

Customer Dashboard provides a customer-centred operational view across Sites, Equipment,
Jobs, Quotes, and road compliance.

## Architecture

The dashboard composes data owned by other features. It may coordinate navigation and local
presentation state, but it does not create a separate Customer data model or reimplement
Equipment, Job, Quote, or WOF rules.

Jobs created from the Customer Dashboard are operational Service Coordination work. Creation marks
them `gr_coordinatormanaged=true` and records the signed-in user's Service Operations home branch in
`gr_operatingbranch`, using the same regional boundary as direct creation from V3 Service
Coordination. If branch resolution is enabled but the user's region cannot be resolved, creation is
blocked rather than saving a branchless Job that V3 cannot display. This applies before permanent
regional Job Number allocation; the new Job therefore appears immediately in that region's Staging
worklist.

## Major Dataverse Relationships

- Customer owns Sites.
- Sites relate to Contacts and Equipment.
- Equipment and Jobs expose operational history within the selected Customer.
- WOF summaries use the current Equipment relationship and compliance state.

## Shared Components and APIs

Customer selection uses the shared searchable selector. Customer and Site editing uses the
shared drawer presentation while retaining Customer-owned forms and services. Embedded Job
and Equipment actions delegate to their feature workflows.

Equipment maintenance rows and summary counters reuse the shared forecast-adjusted service-plan
projection. Completed Job hour readings already present in the dashboard's Jobs collection feed the
same 360-day usage forecast used by the Equipment drawer. At 40% confidence or higher, projected
hours determine the displayed status and primary next service; below that threshold, the saved
maintenance-profile calendar date remains the fallback. This avoids per-Equipment history requests
while keeping row status, customer totals, and Equipment details consistent.

The Customer **Servicing** tab is the account-onboarding surface for planned servicing. It reuses
the selected Customer's bounded Equipment, Job and Service Plan collections and the same maintenance
projection as Sites and `/servicing`. Rows show Site, explicit ownership, Servicing Status, last
known hour meter, next service, maintenance status and the shared data-quality indicator. Search,
Site, ownership and status filters support customer fleets containing both Liftrucks rentals and
customer-owned machines.

Activation is deliberately select-and-confirm. **Add to servicing**, **Mark not active** and
**Return to not configured** PATCH only `gr_servicingstatus` with each Equipment row's ETag. Missing
history or schedule evidence never blocks activation: the active machine remains visible with
Schedule unavailable, Needs setup and an amber warning explaining the missing evidence. Ownership,
maintenance configuration, plans, meters and history are not changed or inferred by the bulk action.
Successful writes invalidate the customer and servicing projections; conflicts remain selected for
refresh and retry.

The same selection supports a separate bulk Default Maintenance Profile action for High Usage,
Standard and Low Usage. It changes only `gr_maintenanceprofile`, then reconciles the selected
Equipment's existing service-plan due dates to the new timeframe without creating missing plans.
Servicing Status, ownership, power type,
programme, meters and historical baselines remain unchanged. Custom is intentionally excluded from
bulk selection because its A/B/C day intervals must be configured for each machine. The action is
available only to roles with full Equipment maintenance-edit permission; partial failures remain
selected for refresh and retry.

The Customer search opens with its input focused when the dashboard route mounts, so keyboard
input can begin immediately. The selected Customer ID is retained in account-scoped browser
session storage. Leaving the Customer route and returning during the same signed-in browser
session restores that Customer after the authoritative Customer collection loads, while an
explicit route `customerId` remains able to select a different Customer. Missing or stale stored
IDs are discarded without creating local Customer state or issuing an additional Dataverse request.

The Customer edit drawer owns Customer-default PO Contacts: exactly one primary emailed Contact
plus optional CC Contacts selected through the shared searchable selector. Site Settings reuses the
editor with an explicit inherit-or-override choice. Site overrides are limited to Contacts linked to
that Site and replace the complete Customer default. Both saves replace only their scope in one
ETag-guarded Dataverse changeset; removing an override restores inheritance.

Each persisted Site section can transfer multiple existing Equipment records to that Site.
The transfer uses the shared drawer and confirmation presentation, displays each machine's
current Customer and Site, and delegates the narrow Site-lookup mutation to the Equipment
workflow. Successful moves update the dashboard projection immediately; failures remain
selected for an individual retry.

Each persisted Site also owns an optional `gr_defaultmaintenanceprofile` Choice using the
same numeric values as Equipment `gr_maintenanceprofile`. Site Settings can save that
default and, only after explicit selection and confirmation, apply it to existing Equipment.
New Equipment inherits the selected Site default unless the user explicitly chooses another
profile. Transfers may explicitly adopt the destination default; otherwise the existing
Equipment profile is preserved.

Persisted Sites expose one settings-icon entry point for management. The combined Site
Settings drawer keeps Details and Settings form state mounted while switching tabs. Bulk Add
Equipment is launched from its tab with the current Customer and Site supplied automatically;
the existing bulk-import workflow remains responsible for parsing, review, validation,
correction, and creation.

The same drawer also includes an Inductions tab for a site-level induction requirement
toggle and free-text requirements text; this section persists `gr_inductionrequired` and
`gr_inductionrequirements` on the same site record and uses linked Dataverse `annotation`
documents for uploads and downloads.

The same combined drawer includes a mounted Site Checks tab. A single customer-scoped Site
Checks hook supplies the dashboard and the selected Site's settings, avoiding a second
loader or token request. It resolves the active account and acquires silently once. Enabled
schedules require a frequency and Date Only next-due value. First save
posts the schedule collection and relies on the active one-Site alternate key to reject
concurrent duplicates; later saves require the loaded ETag. The lookup alternate-key URL is
not addressable in the target environment. Disabling preserves cadence values, history,
generated Jobs, and any active occurrence, and requires confirmation when an occurrence is
active. Schedule persistence is independent from Site details and maintenance-profile
saves.

Each Schedule also owns an Equipment Scope. Existing/null scope means All Equipment.
Liftrucks Rentals Only includes only Equipment whose explicit Equipment Ownership is
Liftrucks Rental; Customer-owned and Not classified Equipment are excluded. If the
authoritative filtered query returns no Equipment, starting is blocked. Historical
occurrences and Jobs retain their original Equipment set when ownership or scope later
changes.

Manual Selection is a third scope. Site Settings must reuse the Transfer Equipment
searchable multi-select and selected-item summary, limited to Equipment currently assigned
to the Site. Persisted selection rows belong to the Schedule through
`gr_sitecheckscheduleequipment`; newly assigned Equipment is not automatically selected.
At creation time, the authoritative workflow intersects saved IDs with its fresh Site
Equipment query, so transferred-away or otherwise stale selections cannot generate Jobs.
Zero current matches blocks creation. Historical occurrences and Jobs are unaffected by
later selection changes.

The temporary-availability rule runs after Schedule scope filtering.
Equipment marked In Workshop or Temporarily Off-site receives no Job for that occurrence
and waits for the next normal occurrence after returning to Available at Site. The creation
transaction records an immutable exclusion snapshot. The Equipment marker is shown in the
Customer Dashboard Equipment drawer only when the Equipment's current Site has an enabled
Schedule. No catch-up workflow is created.

Enabled schedules appear as compact state summaries in their Site headers. Customer summary
counts cover Up to date, Due, Overdue, and In progress only; disabled and invalid schedules
are excluded. Each count is a keyboard-accessible toggle that filters the Sites tab, with an
announced result count and explicit clear action. The Site Checks domain projection owns
state, count, and operational-Job progress calculation; the dashboard only renders it.
Each enabled Site exposes one context-aware details action: an active occurrence is labelled
View Current Site Check and opens Summary; otherwise the same action is labelled Site Check
History and opens History. The header never renders separate current and history buttons.
Disabled schedules render no Site Check status, Run, Current, or History content in the Site
header. Their occurrence and Job history remains stored and becomes accessible again if the
Schedule is re-enabled.

Due and Overdue Sites expose Run Site Check. The Site Check-owned drawer reuses the shared
drawer shell and existing searchable technician selector. It keeps Customer, Site,
frequency, and due date concise, collapses the normally included Equipment list, and keeps
unavailable exceptions prominent. Managers can mark Equipment Available at Site,
Temporarily Off-site, or In Workshop inline rather than leaving the workflow. Submit
re-reads schedule, active mechanic, and Site Equipment authoritatively with one silent token.
Inline Equipment availability PATCHes, the occurrence, Schedule lock, Jobs, and exclusion
snapshots share one ETag-protected atomic change set. After success the existing details
drawer opens directly on Jobs & Equipment so Job Book copy/paste is immediately available.
A drawer-session UUID is retained
for safe explicit retry, and the creation action is disabled while the atomic transaction
and reconciliation run.

In-progress Sites expose the shared-pattern Site Check details drawer, and every persisted
Schedule exposes permanent History even when disabled. Summary, Jobs & Equipment, and
History tabs show snapshot cadence, technician, timestamps, operational-Job progress, and
integrity warnings. History and generated rows are newest-first/bounded Dataverse pages;
the Job query expands Equipment and current technician in one request. Row actions open the
canonical Job or Equipment drawer over the retained Site Check drawer and restore focus on
close. Successful creation opens the authoritative occurrence directly. Concurrent initial
drawer reads coalesce silent token acquisition and never trigger interactive sign-in.
Closing the combined Site Settings drawer also restores focus to the exact Site settings
button that invoked it.

The Jobs & Equipment tab also owns the Job Book handoff. It loads every generated Job in
stable creation order, exports headerless tab-separated Mechanic, Model, Fleet Number,
Company, Description, Address, Suburb, and City columns, and accepts one numeric Job number
per line in that same order. The update is one ETag-protected Dataverse change set and
reloads the authoritative rows after success. Site address parts use the existing
comma-separated `gr_address` convention; no separate address columns are inferred.

The details drawer exposes a permanent-delete action behind explicit confirmation. The
Site Check occurrence and every generated Job are deleted in one ETag-protected change set;
an active Schedule pointer is cleared first. The Schedule, due configuration, Equipment
scope, and manual selections remain. Successful deletion refreshes both dashboard Site
Checks and Jobs projections.

## Data Loading and Synchronization

The selected Customer is the query boundary. The dashboard loads the Customer's Sites first,
Equipment and Jobs through bounded Site-ID filters second, Equipment Service Plans through bounded
Equipment-ID filters, and Schedule Options plus Office Updates through bounded Job-ID filters.
Empty parent collections resolve to empty child collections without a Dataverse request. This
replaces the earlier pattern of starting full global collections and filtering them in the browser.

The Jobs tab presents that bounded Customer Job collection as a read-only register and opens the
canonical Job drawer for editing. It filters by open/closed state, text, and inclusive Created or
Completed Date Only ranges. A Closed last month shortcut selects completed Jobs from the previous
calendar month. Spreadsheet export downloads the currently filtered rows as an Excel-compatible
UTF-8 CSV; it performs no additional Dataverse read and does not export hidden Job Card details.
An optional Fleet Cost Centre CSV can be loaded in the Jobs tab before export. Its `Fleet` and
`Cost Centre` columns are matched case-insensitively to the Job Equipment's primary Fleet Number,
and the export writes the result to a Cost Centre column. A blank final Subtotal (excl GST) column
supports subsequent dollar-entry tracking. The export deliberately excludes Status, Created Date, Completed Date, Site,
and Site Address. Identical duplicate mappings are accepted, conflicting duplicates block the
reference import, and Jobs without a match retain a blank value.
The reference file remains browser-local and does not create or update Dataverse records.

Each Site card exposes a direct CSV export for every Equipment record currently assigned to that
Site, including inactive records. It uses the already-loaded bounded Customer Equipment projection
and performs no additional Dataverse read. Rows are ordered by Fleet Number and contain Fleet Number,
Serial Number, Make, Model, Operational Status, Customer, Site, Address, Last Known Hours, and Reading
Recorded Date. Customer, Site, and Address come from the Equipment's authoritative Site relationship;
missing meter values remain blank.

The selected-Customer collections are owned by the account-scoped Operational Data Client.
Concurrent consumers share a request, invalidation aborts or supersedes older work, and unobserved
data is retained for two minutes to make short navigation away and back fast. Query keys contain the
Customer ID and a normalized parent-ID fingerprint, but diagnostic metrics retain only the query
family and never Customer, Site, Equipment, or Job IDs.

Successful Site, Equipment, service-plan, and Job mutations invalidate the affected dashboard
families and revalidate the mounted Customer projection. Matching realtime events use the same
bounded invalidation path instead of starting a full Jobs or Equipment collection reload. This is
server-confirmed reconciliation; dashboard state and browser storage are not independent business
truth.

The scoped list is deliberately not sufficient for hour-meter completion. Before opening any Job
completion workflow from this dashboard, the Jobs coordinator loads the focused Equipment record,
all linked Jobs for that Equipment, and its service plans. This preserves chronological readings and
maintenance history when the Equipment has moved between Sites or Customers. After completion, the
same focused collections and the mounted dashboard projection are refreshed.

Customer directory and some editor/reference collections remain broad shared feature reads. They
are the next selector/search migration boundary. Scheduler and Job Map now use bounded shared
queries and do not start the global Jobs list.

## Important Business Rules

- Site Equipment is grouped by the actual Site relationship.
- Equipment Customer is derived through Site.
- Customer maintenance counters and Equipment rows resolve the same effective A/B/C service-plan
  hierarchy as the Equipment drawer. A higher-level completion therefore refreshes satisfied lower
  services consistently, and status considers both the recalculated hour threshold and due date.
- Opening Equipment from the Customer Dashboard shows the shared drawer immediately and starts the
  same focused, paged Equipment Job history load as Equipment Manager in the background. The History
  tab distinguishes loading, failure/retry, and a confirmed empty result. Closing the drawer clears
  that focused history and invalidates any in-flight response so another Equipment cannot inherit it.
- Opening an Open Job from Customer Open Jobs first fetches the full Job for the shared Job editor.
  The drawer therefore opens with complete Equipment/Site/customer context rather than stale row
  projections from the dashboard list.
- Job History cards in that Equipment drawer are mouse- and keyboard-activatable. Opening one uses
  the canonical focused Job refresh, which first prepares the complete shared editor reference data;
  a missing or failed Job remains closed with retry/cancel rather than opening a stale partial record.
- Completing a Job from an Equipment history card reconciles the focused lazy history with the
  authoritative Jobs collection immediately. It also reloads Equipment and service plans, so the
  completed status, recorded meter, and recalculated maintenance dates appear in the still-open
  Customer workspace without a browser refresh.
- Creating a Job from either the Customer header or an embedded Equipment drawer prepares the
  shared Job reference data before opening the form. Equipment-originated Jobs retain the selected
  Equipment and its current Site and Customer; a sole Site Contact is also selected automatically.
  A failed preparation keeps the source context open and offers retry/cancel rather than opening an
  empty relationship editor. Successful creation updates the shared Jobs collection and merges the
  new row into the retained Equipment history; it does not broadly reload Customer, Site, Equipment,
  or service-plan data or reset the dashboard workspace.
- Current WOF expiry comes from the loaded Equipment summary, not a historical inspection
  snapshot.
- Date Only values use shared WOF formatting.
- Disclosure and view state is keyed by durable Dataverse IDs and scoped to the selected
  Customer so local mutations do not reset unrelated sections.
- Equipment transfer changes the current Equipment Site lookup and may explicitly adopt the
  destination maintenance default. It never rewrites historical Jobs, service plans, or
  maintenance history.
- Customer servicing selection changes only explicit Equipment Servicing Status. It never changes
  ownership or treats ownership as servicing authority. Only Active Servicing contributes to the
  Customer's due-soon and overdue service totals.
- The Last Known Hour Meter recorded date is derived from the latest already-loaded completed
  Job containing an hour-meter reading, avoiding per-row Dataverse requests.
- Customer Servicing never treats a missing Equipment meter as zero: hour-based remaining values
  stay unavailable until a meter is recorded. If the saved meter is below the highest completed
  service reading, the table preserves and flags the stale saved value but uses the completed-service
  reading as the calculation floor. This is a display and sorting safeguard only; it does not write
  to Equipment or maintenance history.
- Disabled Site Check schedules do not participate in status reporting or allow new checks,
  but their historical data is never cleared.
- PO routing is current configuration. It never proves email delivery or PO receipt and does not
  rewrite historical invoices when recipients change.
- The PO Contacts editor can create an emailed Dataverse Contact inline through the canonical
  Contact workflow. Customer-default contacts belong to the Main customer by default and need no
  Site link; the manager chooses a Site only for a location-specific contact. A Site override fixes
  the new Contact to that Site through the existing Site Contact relationship. The new Contact is
  immediately selected as Primary or CC, but the routing rows are not changed until the manager
  separately saves PO recipients.

## Extension Points

Add new customer-centred summaries by composing existing typed feature data or shared query
expansions. New editing actions should open the owning feature workflow.

## Implementation Constraints

Avoid per-row requests when related values can be loaded through the parent query. Do not
copy domain calculations into dashboard components or use temporary UI IDs as durable keys.

## Related Files and Documents

- [`../../src/alpha/customers/CustomerDashboardScreen.tsx`](../../src/alpha/customers/CustomerDashboardScreen.tsx)
- [`../../src/alpha/customers/CustomerDrawer.tsx`](../../src/alpha/customers/CustomerDrawer.tsx)
- [`../../src/alpha/customers/SiteSettingsDrawer.tsx`](../../src/alpha/customers/SiteSettingsDrawer.tsx)
- [`../../src/alpha/customers/EquipmentTransferDrawer.tsx`](../../src/alpha/customers/EquipmentTransferDrawer.tsx)
- [Equipment](equipment.md)
- [Jobs](jobs.md)
- [Site Checks implementation tracker](../features/SITE_CHECKS_IMPLEMENTATION_PLAN.md)
- [Site Checks Dataverse schema](../site-checks-dataverse-schema.md)
- [Shared components](shared-components.md)
