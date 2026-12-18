# Changelog

## 2026-12-18 — V3 feature promotion to V2 Live

- Promoted the tested V3 application and managed API to V2 Live in merge commit `34574ed`, retaining
  V2's production workflow values and shared Job Card backend bridge.
- Published the permanent pre-cutover rollback tag `v2-live-before-v3-cutover-2026-12-18` at V2
  commit `18c9ec9`; rollback is performed with a new audited commit rather than a force-push.
- Verified the live release label, REGO and Servicing routes, invalid Job Card handling and anonymous
  Service Coordination/Job Card review boundaries after the successful Azure deployment.

## 2026-12-02 — Electric A/C maintenance interval update

- Changed Electric Standard to A Service every 500 hours or 6 months and C Service every
  3,000 hours or 36 months. High and Low Usage continue to halve or double only the calendar
  timeframe, producing Electric A/C calendars of 3/18 and 12/72 months respectively.
- Existing Electric Service Plans are reconciled from their retained completion baselines; no
  maintenance completion date, completion hour, Job history or current hour meter is invented.
- When more than one service level is currently Due or Overdue, the Servicing action now creates
  the highest applicable level (C before B before A). The next-threshold display still shows the
  earliest maintenance limit, and an in-progress Service Job still takes precedence.
- Added confirmed bulk Service Job creation to Servicing. Selected ready machines are created in
  one transaction as unnumbered Staging Service Jobs, marked for Service Coordination and stamped
  with the signed-in user's authoritative home branch. Existing active Jobs, incomplete maintenance
  setup, missing Sites and machines that are not Due Soon/Due/Overdue cannot be selected.
- Regional Job Number allocation now preselects the Job Book matching the Job's operating branch:
  Auckland, Waikato, Hastings or Christchurch. Permanent numbers remain a separate confirmed action
  in Service Coordination and are never fabricated by the bulk create.
- Replaced the regional Job Book dropdown in the Service Coordination allocation confirmation with
  four direct region buttons, while retaining the operating-branch default and saved-request lock.

## 2026-12-02 — Jess Quote Creator access

- Added an additive `ServiceOperations.QuoteCreator` capability so Jess can create and edit Quotes
  while retaining the Office Admin route boundary. The claim alone cannot admit a user or grant Job,
  Customer, Equipment, Pricing or Service Pricing administration.
- Added a matching least-privilege Dataverse Quote Creator role definition: Quote/Quote Line
  authoring, the relationship privileges required by the editor, and read-only packaged-service
  references. Explicit Quote/Quote Line delete remains required for line removal, confirmed Quote
  deletion and cleanup after a failed multi-step create.
- Kept Nargiza and all other Office Admins read-only for Quotes. Quote authoring is available from
  both the Quotes register and the Customer Quotes tab only when the additive claim is present.

## 2026-12-01 — explicit Equipment servicing participation

- Added a three-state Equipment Servicing Status: Active Servicing, Not Active and Not Configured.
  Missing/unknown values resolve safely to Not Configured; service plans, Job history, ownership and
  customers never opt a machine in implicitly.
- Reworked the Servicing register into Active Servicing, Due Soon, Overdue, In Progress, Not Active
  and Not Configured views. Due calculations and operational queues now include only explicitly
  Active machines.
- Published the Dataverse Choice and backfilled all 5,427 Equipment records to Not Configured.
  Live verification found zero missing values and zero accidental Active/Not Active assignments.
- Added the bounded Equipment-detail permission to the restricted guard for the agreed operational
  roles. Application, access-guard and maintenance tests plus the production build pass; the guard
  addition remains part of the pending compatible `1.0.33.0` application/assembly release.
- Added a Customer Servicing tab for account-by-account onboarding. It supports Customer-bounded
  search, Site/ownership/status filters, row selection, Select all filtered and one confirmation for
  each status change. Rows retain last known hours, next service, maintenance status and the shared
  warning indicator; missing history is labelled Needs setup and never blocks activation.
- Added confirmed bulk Default Maintenance Profile changes to the Customer Servicing selection.
  High Usage, Standard and Low Usage refresh each successful machine's existing service-plan due
  dates without creating missing plans, while leaving Servicing Status, ownership and maintenance
  history unchanged; failures remain selected.
- Changed Equipment names and Configure actions in the Servicing register to open the canonical
  Equipment drawer in place, retaining the register context while exposing Details, Maintenance and
  focused Job History.
- Added a Setup Required Servicing tab for active machines whose incomplete programme or plans do
  not yet produce a complete schedule, with direct in-page configuration. Every service level in
  the selected programme must now have a usable active plan, so a configured A plan cannot hide a
  missing C plan on Electric equipment or missing B/C plans on ICE equipment.
- Fixed historical baseline entry copying B/C completion hours and dates into lower service levels.
  A, B and C evidence is now stored and reloaded independently while cumulative service rules remain
  part of the effective due-state calculation.
- Split the Servicing table status into independent Hours and Date indicators so calendar-overdue
  machines remain understandable when their hour threshold is still current, and vice versa.
- Changed Equipment opened from Servicing to start on Maintenance and added an administrator-only
  expanded Maintenance drawer ready for the reviewed GreenTree lookup panel.
- Standardised GreenTree access on the backend-only Azure Function settings used by Job Book status.
  Removed the legacy API-key fallbacks from the Job Book endpoint, shared GreenTree service and local
  proxy; missing credentials now fail closed and the browser never receives the key.
- Added George-only GreenTree baseline evidence to the expanded Servicing Equipment drawer. The
  read-only lookup loads the selected fleet's subjobs and shows only Job Number, GreenTree job title,
  completion date, actual story and extracted SMR beside the existing historical-baseline workflow.
  Its wide-screen sidecar now uses 80% of the available workspace up to 984 px while preserving the
  baseline editor and Equipment drawer. Server-side Dataverse identity verification protects the
  endpoint; no Equipment, Job or baseline is written.
- Positioned the persistent historical-baseline editor between the GreenTree evidence sidecar and
  Equipment drawer so evidence can be reviewed left-to-right before entry.
- Increased the GreenTree historical-job date size and contrast, with a subtle scan-friendly date badge.
- Prefilled a missing historical-baseline hour meter and recorded date from the newest dated exact
  GreenTree SMR. Existing Dataverse and completed-Job readings remain authoritative, and the
  GreenTree value is not written until the operator saves the baseline.
- Synchronized the historical-baseline editor's hidden current-meter value when asynchronous Job
  history supplies the authoritative reading, preventing valid older service hours from being
  blocked by the stale “Last Known Hour Meter cannot be less” validation message.
- Added **Use for A Service** and **Use for C Service** to every dated GreenTree history card. Each
  action prefills the matching historical baseline with the job date and exact SMR, or zero hours
  when no reliable SMR exists; the operator must still review and save the baseline.
- Reworked that baseline workflow into a wide-screen three-panel workspace: the canonical Equipment
  drawer remains on the right, GreenTree evidence sits in its own sidecar immediately to the left,
  and a persistent baseline editor is available by default to the left of GreenTree. The original
  **Set historical baseline** button still opens its original modal; narrower screens retain the
  existing inline GreenTree panel and modal baseline form.
- Fixed the GreenTree history client to carry the delegated Dataverse token through the application's
  reserved-header-safe channel. Localhost must run with outbound network access because the server
  independently validates the signed-in owner against Dataverse before contacting GreenTree.

## 2026-12-01 — reviewed Equipment maintenance configuration

- Applied the reviewed exact Make + Model classification to 5,040 active machines: 2,505 Electric
  on A/C and 2,535 ICE on A/B/C. Left all 387 machines in unclassified model groups unchanged.
- Preserved valid High, Standard and Low profiles, defaulting only missing/invalid profiles to
  Standard. The final reviewed population is 28 High Usage, 4,980 Standard and 32 Low Usage.
- Applied ETag-bound plan `48c27c6e…dbaa7`: 4,896 Equipment updates, 597 service-plan updates and
  12,239 missing plan creates. Removed six redundant duplicate plan rows after retaining the
  canonical records and their available history.
- Captured a complete rollback snapshot before writes. Independent post-write read-back reports
  zero remaining Equipment changes, plan changes, missing plans, duplicates or reconciliation
  exceptions.

## Unreleased — programme-specific maintenance profiles

- Replaced the old shared 3/12/24-month schedule with the approved programme matrix: ICE A/B/C is
  250/1,000/2,000 hours or 6/24/48 months; Electric A/C is 500/2,000 hours or 6/24 months.
- High Usage now halves only the calendar timeframe and Low Usage doubles only the calendar
  timeframe. Hour thresholds remain programme-owned and unchanged by profile.
- Enforced the stated "hours or timeframe" rule: a trusted hour forecast may bring service forward,
  but can no longer extend maintenance beyond the selected calendar profile.
- Equipment maintenance saves now reconcile active Service Plan interval hours and baseline-derived
  next-due hours/dates, so existing Electric A plans do not retain the old 250-hour threshold.
- Updated profile labels and user/architecture/Dataverse documentation. The focused maintenance
  suite and production build pass.

## 2026-12-01 — GreenTree Job-story hour-meter reconciliation

- Added a guarded plan/apply reconciliation for missing Service Job hours using the exact GreenTree
  Job's `JCJobCard` story and an explicit `SMR … Hours` value. Exact Job/Equipment/completion checks,
  whole-number validation, ETags, a reviewed fingerprint and post-write read-back prevent broad or
  ambiguous updates.
- Applied and verified 16 missing readings on completed Service Jobs. Only hour meter, recorded date,
  Actual reading type and GreenTree-story provenance were written; no Job status, completion,
  Equipment or maintenance baseline changed.
- Applied and verified the owner-approved completion rule to the remaining 283 exact-SMR Jobs:
  161 Completion Review, 66 Staging and 56 With Technician. Each was marked Complete and received
  its Actual Job reading; 269 used GreenTree Complete Date and 14 used GreenTree Modified Date.
- Final read-back has 378 of 478 Service Jobs with hours and no remaining exact-SMR candidate. The
  100 exceptions are 76 stories with no SMR, five decimal readings, one conflicting story, 12 Jobs
  without numbers and six GreenTree misses. Job 147864 has its completed Job reading but remains
  without an Equipment binding. No Equipment or maintenance baseline was changed.

## 2026-12-01 — reviewed Job classification corrections

- Reconciled the reviewed 483-row service-work sheet against live Dataverse by exact Job ID and
  available Job Number. The approved target is 375 A Service, 31 B Service, 72 C Service and five
  Breakdown rows with no service subtype.
- Applied exact ETag-bound plan `eb059c40…e573b`: seven Jobs were already correct and 476 were
  updated. Only Job Type and Service Type were changed; a complete pre-change rollback snapshot was
  captured before the first write.
- Independently re-read all 483 Jobs after application. Every classification matches the reviewed
  sheet, with zero remaining corrections and zero reconciliation exceptions.

## Unreleased — Job Book classification correction

- Added required Job Type to the managed Edit Job Book entry drawer. Service reveals required
  Checkover/A/B/C beside it in the same responsive row; no maintenance schedule is loaded. The
  shared Service Operations and Job Book create forms use the same inline classification layout.
- Extended the narrow correction API and restricted server guard with only `gr_jobtype` and
  `gr_servicetype`. Standard Job Book types are accepted; WOF, Site Check, Service without a subtype
  and non-Service work with a subtype are rejected. Status and all other operational fields remain
  protected.
- Prepared local unified workflow source `1.0.33.0`. The focused Job Book suite passes 184 tests,
  restricted access passes 257 tests, focused lint passes and the production application build
  succeeds. Application and signed guard deployment remain pending.

## 2026-12-01 — Office Admin WOF/REGO Equipment access

- Fixed the restricted Equipment save mismatch for Jess and Nargiza: the server guard now permits
  registration number, compliance status, WOF-required, current WOF expiry and REGO expiry alongside
  the existing approved Equipment details.
- Kept last-WOF-completed evidence, maintenance configuration, meters, ownership, state and deletion
  outside the restricted roles. All 249 restricted-access tests pass.
- Deployed signed unified workflow `1.0.32.0` by assembly-only update. Independent read-back matched
  SHA-256 `a13ba6b33dbf56e2b2047fea55ca7b70ad7179c3cc16253b335a3a58bdcf483e`, all 35 enabled
  registrations, one shared secure configuration, Jess and Nargiza's exact Office Admin assignments,
  and tracing Off. No role, assignment, metadata, step, feature flag or business row changed.

## 2026-12-01 — V2/V3 Job creation compatibility repair

- Confirmed the deployed V2 `5cbb7c2` and V3 `b7d70fc` Job Book forms omit the new optional Job
  Type fields, while the reported Equipment, Site, Customer and technician are all eligible.
- Updated the temporary legacy bridge so a zero-valued Dataverse optional-integer binding is treated
  as omitted by both the registration plug-in and restricted child guard. The bridge still stores
  no invented classification and continues to reject invalid non-zero classifications.
- Added registration and access-guard regression coverage. All 55 registration tests, 245 access
  tests and the signed `1.0.31.0` build pass. Package SHA-256 is
  `e1a9fe24d281869b538112ebab73bf9336e9f09b128c7c3e5524fe2906e87631`.
- Deployed the owner-approved assembly-only repair. Independent verification matched the live
  assembly, all 29 enabled guards plus six enabled API operations, one shared secure configuration,
  optional Job Type API parameters, two Office Admin and seven Job Book Admin assignments, and
  tracing Off. No metadata, role, assignment, step, application, feature flag or business row was
  changed.

## 2026-12-01 — processed Job Card completion backfill

- Added a secret-safe plan/apply reconciler for historical processed Job Cards. It reproduces the
  latest-lifecycle rule, verifies the live technician roster, blocks unsettled meter evidence,
  accepts only With Technician or Completion Review, requires an exact plan fingerprint and writes
  each Job with its Dataverse ETag.
- Applied exact plan `c70dc4d…c504`: 223 eligible Jobs were changed to Complete and stamped with the
  latest saved office outcome date. All 223 were re-read successfully; the post-apply audit reports
  235 qualifying Jobs Complete including the 12 already complete, and zero eligible Jobs remaining.
- Left 11 meter-held Jobs, eight Staging Jobs, three roster conflicts and 108 Jobs without all
  current cards processed unchanged. The rollback snapshot is retained in the ignored `.tmp`
  workspace directory.

## Unreleased — Servicing register replacement

- Replaced the obsolete Maintenance Booking and GreenTree Equipment import/review entry points with
  a WOF-style Servicing register available to Full Access and Service Coordinator users.
- Added All, Due Soon, Overdue, In Progress and Not Configured queues using active Equipment,
  service plans, completed Service Jobs and Job-backed meter readings.
- Reused the canonical Equipment and Job drawers: servicing rows open Equipment or an active Job,
  while the create action prefills Service and the calculated A/B/C type without writing a plan
  baseline.
- Removed the obsolete routes, navigation, import/parser code and dedicated tests. Application
  deployment and real-account acceptance remain pending.

## Unreleased — Job classification and maintenance history

- Provisioned and verified live Job Type options for Service, Breakdown, Transport, Workshop/Prep
  and Other, plus Checkover in Service Type. Corrected the client Service Type numeric mapping to
  match Dataverse A/B/C/None values.
- Made Job Type required in Job Book and Service Operations creation. Service shows required
  Checkover/A/B/C immediately beside Job Type; both create drawers omit the Current Maintenance
  Schedule and service-plan loading.
- Deployed signed unified workflow `1.0.30.0` (SHA-256
  `89816c596512c0468e1a24d791c8bca814eab345fa5707006e3b8d928e7a2234`) and added `JobType` plus
  optional `ServiceType` to `gr_RegisterJobBookJob`. The new client requires Job Type; the API and
  plug-in retain a temporary legacy missing-JobType bridge until clients are deployed. With explicit
  approval, the immutable `JobType` request-parameter row was replaced as optional and the complete
  live contract was reverified. No business records, roles, assignments or feature flags changed.
- Stopped Service completion from writing Equipment Service Plan baselines. Completed A/B/C Service
  Jobs now supply maintenance history; Checkover supplies usage only and saved historical baselines
  remain fallback evidence.
- Added local all-required-cards-processed reconciliation: after admin processing and settled meter
  work, an eligible Job advances from With Technician/Completion Review to Complete. Pending or
  failed meter application keeps it in Completion Review.

## Unreleased — automatic Job Card meter processing

- Changed office **Mark complete** so a submitted Job Card meter and its submitted recorded date are
  captured automatically with the verified administrator; the client no longer asks for a second
  meter confirmation, replacement value or exception reason.
- Kept the conditional writer limited to `gr_hourmeter`, `gr_hourmeterrecordeddate`, Actual
  `gr_hourmeterreadingtype` and `gr_hourmeterapprovalreference`, with source binding, ETag,
  same-day conflict, newer-reading and inactive/Void/completed-Job checks. The writer does not
  complete a Job or change Equipment, service plans or WOF state; completion is a separate
  all-required-cards-processed reconciliation.
- Provisioned, published and verified the missing optional `gr_hourmeterapprovalreference`
  String(100) column in `ServiceOperationsNew`; the reading-type and recorded-date columns already
  matched the contract. No business rows changed. Identity/role/secure configuration, protected
  credentials, deployment, feature activation and controlled live acceptance remain pending.
- Added a secret-safe, read-only historical meter audit. The authoritative Job Card table contains
  267 reviewed cards, including 266 processed cards and 258 processed cards with whole-hour readings; 236 pass the current
  open-Job checks before duplicate resolution. The audit reports aggregate conflicts and a stable
  input fingerprint without printing record identifiers or mutating Azure/Dataverse data.
- Applied exact historical plan `782a9721…25806`: 245 latest-card readings were written to Jobs as
  Actual and saved as applied processing evidence in Azure, including 38 approved submission-date
  fallbacks and 12 operationally Complete Jobs. Every write was ETag-protected and re-read; zero
  failed. Eight Jobs without Equipment plus two missing Jobs were left unchanged for reconciliation.
- Replaced the separate Job Card reviewer email list with server-verified direct or team-derived
  Dataverse role admission. Full Access (`System Administrator`), Service Coordinator (`Service
  Operations`) and Office Admin / Job Card Admin (`Service Operations - Office Admin`) can review;
  Job Book Admin, Job Book Only and other authenticated users remain denied.
- Refreshed the authoritative access manifest to include Paul and James and re-ran the read-only live
  Dataverse audit: all 13 intended users are present in their documented workflow roles, with zero
  admission exceptions and no assignment changes. The exact backend direct/team role-expansion query
  was also verified read-only against live Dataverse.

## 2026-11-30 — V3 GreenTree reopening and coordination refinements

- Aligned the status-aware poller and dedicated GreenTree writer guard so an exact factual
  `Closed` to `Open` transition is accepted across managed Jobs and all four regional ledgers.
  `Finalised` remains terminal, inactive/Void and unrelated writes remain denied, and operational
  Job status is never changed. The signed shared guard was deployed as `1.0.28.0` with SHA-256
  `0e0f2293894f1ce7011b2a726090a24cbc3c5e1ec3a3ae1c85be1efb50c00e25`; all 29 workflow
  steps and the existing role assignments were reverified. Controlled live acceptance remains.
- Released the V3 Job Book and Service Coordination refinements: quote visibility, creator detail,
  denser columns, one-click coordination handoff, immediate worklist refresh and bounded rejection
  details. V2 application code remains unchanged.

## 2026-11-23 — Restricted Office Admin initial dispatch

- Fixed the restricted initial-dispatch guard so Dataverse-owned Create metadata is validated
  through the existing bounded platform-field allowlist while all nine dispatch business fields and
  exact Custom API parent/request/Job/recipient/message bindings remain required.
- Deployed and verified the signed assembly-only `1.0.27.0` correction with SHA-256
  `e2af3fe2ab8cf1e138d03ca8e6de4a3a963ebad74533d577a2bc95d3daf7e2d1`; schema, roles,
  assignments, APIs, steps, feature flags, application code and business records were unchanged.
- Reverified all 29 enabled workflow guards, secure configuration, the two Office Admin and seven
  Job Book Admin assignments, Nargiza's exact Office Admin-only role, and plug-in tracing Off.
  Nargiza's fresh real send then queued and delivered successfully.
- Added the evidence-bound post-delivery status follow-up, initially deployed in `1.0.28.0` and
  retained by later assemblies. Restricted clients
  replay the exact guarded request after Email Sent is confirmed; the plug-in alone may move
  Staging/legacy Unconfirmed to With Technician. Direct status writes remain denied and later
  operational, inactive or Void state is preserved. The signed shared assembly was deployed and
  verified on 30 November; V3 uses the replay path while the V2 client remains unchanged.

## 2026-10-21 — Restricted Equipment location saves

- Re-enabled Mou's online Job Card pilot access at his current Liftrucks address and added Ricardo
  to the same client-and-server enforced pilot. Mou's obsolete personal address is no longer accepted.
- Updated the signed unified Dataverse guard to `1.0.23.0` so Office Admin and Job Book Admin users
  can save the explicitly selected Equipment Site when Dataverse enriches the update with its own
  record ID and modification metadata.
- The Equipment-only policy validates the primary key, caller identity, timestamp and unchanged
  platform-owned values. Delegated writes, unrelated Equipment fields and changes to owner, state,
  organisation or creation metadata remain denied.
- Reproduced the original `400` under Nargiza's profile, verified her effective Equipment access,
  and preserved all roles, records, numbering and the existing 29 guard registrations.

## Unreleased

- Added Richard (`richardc@liftrucks.co.nz`) to the client-and-server enforced online Job Card
  recipient allowlist.
- Added Anthony (`anthonyc@liftrucks.co.nz`) to the client-and-server enforced online Job Card
  recipient allowlist.
- Added an optional, draft-recoverable Customer PO to the technician Job Card, stored it as immutable
  submission evidence, showed it during office review, and mapped it to the existing **ORDER No.**
  field in generated Job Card PDFs with an older-record fallback.
- Added Nilanga Karunathilaka (`nilanga@liftrucks.co.nz`), Anura (`anura@liftrucks.co.nz`), Asneel
  (`asneel_kumar98@yahoo.co.nz`), Nuwan (`nuwansampath911@gmail.com`) and Rocky
  (`rocky@liftrucks.co.nz`) to the client-and-server enforced online Job Card recipient allowlist.
- Designated kind-wave `/job-book` as the user-facing V2 Live application and yellow-cliff's
  frontend as V3 Dev. Yellow-cliff remains production-critical because V2 Live uses its shared
  Job Card API, private storage and review lifecycle; V3 Dev is not a data sandbox.
- Expanded the client-and-server enforced online Job Card pilot to Lasantha
  (`lasak2013@yahoo.com`), Shalvin (`shalvin2017prasad@gmail.com`) and Sabbi
  (`sabbi@liftrucks.co.nz`), retaining the existing recipients and localhost send guard.
- Reconciled repository and Wiki documentation with the deployed V3 managed-worklist state:
  yellow-cliff now hosts V3 plus the preserved authoritative Job Card backend; assembly `1.0.24.0`,
  the 13-user role/home-branch roster, managed-history counts, branch/watch activation, Auckland
  numbering history, removed Site Check tab and WOF navigation label are now recorded consistently.
  Historical audits/plans are explicitly marked as snapshots rather than current deployment facts.
- Completed the non-writing V3 Full Access walkthrough, exact 13-user application/Dataverse role
  audit and isolated restricted-role UI walkthrough. The three focused suites passed 289 tests.
  Applied the owner-approved, exact single-user plans for the seven Auckland Job Book/Office Admin
  users whose home branch was blank. Jess, Nargiza, Martin, Lance, Ranjani, Ashneel and Kaizer now
  each verify as Auckland with zero mismatches. Real restricted-account acceptance remains a
  release gate.
- Deployed the signed unified Dataverse assembly `1.0.24.0` and created/verified the coordinator-
  only `gr_UnmanageJobBookJob` API without changing roles, assignments, business data or migration
  state. Published the isolated V3 pilot from `v3-deployment` to yellow-cliff and enabled its
  Service Coordination backend; authenticated smoke verification resolved George to Auckland and
  the unauthenticated boundary failed closed. With separate explicit approval, copied only the 15
  GreenTree/TimeCloud operational settings from V2 while preserving all 25 existing V3 settings.
  Production GreenTree read, TimeCloud authentication and TimeCloud read checks each returned 200;
  no Job or TimeCloud record was created or changed. Named-role acceptance remained a release gate.
- Applied explicitly approved historical plan
  `7cff8625c2dd0806d05d7bd97c418b9b759dbe9cdd8775fdfabc3d53ab4352ec`. The checkpoint audit
  recorded 207 updates, three rows already applied and 44 conditional PATCH races; all invocations
  used the same approved target. A fresh authoritative snapshot then verified all 254 active Jobs
  as managed Auckland, all 1,142 GreenTree-closed Jobs unchanged, and zero mismatches or missing
  rows. The authenticated personal-watch boundary returned 200 with no invalid rows.
- Began the isolated V3 Service Coordination release. Job Book remains the complete numbered-job
  record; Service Coordination now loads only Jobs explicitly marked for coordinator management.
  Jobs created in Service Coordination are managed by default, while Job Book registration remains
  unmanaged by default.
- Added coordinator-only, exact-version **Add to Service Coordination** and **Stop managing**
  operations. Stopping management retains the permanent Job Book number, operational status,
  assignments, schedules and history; unnumbered drafts remain delete-only. Unmanaged Jobs are
  excluded from personal watchlists.
- Added a dry-run-first historical V3 migration that assigns every active historical managed Job
  to Auckland and excludes GreenTree Closed/Finalised, Void and inactive rows. The migration uses
  privacy-minimal snapshots, an exact plan hash, conditional row versions, checkpoints, verification
  and conflict-preserving rollback.
- Prepared the former yellow-cliff V1 Static Web App workflow for the isolated `v3-deployment`
  branch while preserving its authoritative Job Card backend for the existing V2 proxy.

- Reconciled the live user roster: Bruce now has only Service Coordinator; Paul and James now have
  only Job Book Admin in the Service Operations application and Dataverse, with verified Auckland
  home branches. Unrelated Dataverse roles and the Job Card reviewer allowlist were preserved.

- Added duplicate-safe TimeCloud Job Item creation after unified Job Book registration. The
  server-only integration verifies the Dataverse ledger/Job pair, caches a temporary TimeCloud
  token, creates the configured Job Number-layer item without a geofence, persists the returned
  TimeCloud item ID/code, and reuses the Job Book marker as a recoverable retry control. Creation
  defaults to visibly labelled, custom-coded test-only items until production mode is explicit.

- Elevated Pubudu from Job Book Admin back to Office Admin in both Entra and Dataverse using
  replacement-first, exact before/after verification. Unrelated Dataverse roles and the existing
  legacy JobBookOnly application assignment were preserved.
- Added the Site's **GT Customer** to the Equipment register and search. Replaced its Customer filter
  with the shared searchable selector backed by a debounced, abortable, eight-result Dataverse
  search rather than rendering every Customer. Site filtering depends on first selecting a Customer,
  and the redundant State column and selector were removed while retaining the Equipment drawer's
  current-state indicator.
- Renamed the canonical Equipment drawer's **Primary Fleet Number** label to **GT Equipment No.**
  without changing the underlying Dataverse field, stored values, or alternate-number behaviour.
- Removed the direct Customer Dashboard **Add Site** action for now. Restored the canonical
  Site-level Equipment transfer drawer and connected its shared searchable selector to bounded
  Dataverse search, allowing existing Equipment from outside the selected Customer to be assigned
  to the destination Site without loading the full fleet or rewriting historical Jobs.
- Added an optional Site-level default GreenTree customer code/name, editable in the existing Site
  Settings drawer without changing operational Customer/Site/Equipment relationships. Added
  idempotent schema provisioning and an audit-first reviewed backfill; historical GreenTree Jobs and
  GreenTree itself remain unchanged.
- Added ad-hoc **Other supplier** assignment to the shared Job Book and Service Coordination Job
  drawers. Supplier details are stored separately from Staff, are mutually exclusive with the
  internal mechanic lookup, remain searchable/displayable, and do not create staff workload,
  technician email, Job Card assignment, or submission records. Added the matching guarded Job
  registration contract and documented the coordinated Dataverse/plugin/frontend rollout.
- Allowed every Job Book role, including Job Book Admin, to select the initial mechanic while
  creating or correcting an entry. Scheduling, technician email and operational-management
  permissions remain independently restricted.
- Restricted Job Book scheduling controls and schedule-option submission to operational users.
  Job Book Admin, Office Admin/Job Card Admin and Job Book Only users no longer see the Scheduling
  section or create schedules while adding a Job Book entry.
- Standardised the Equipment drawer Customer and Site selectors on the shared searchable dropdown.
  Customer selection now has the same arrow-key navigation, Enter selection, Escape handling,
  loading/error presentation and menu behaviour while retaining Customer/Site creation.
- Previously removed the separate in-screen **Manage job** split so every Service Coordination type
  tab uses the canonical Job editor. V3 narrows the server worklist to explicit coordinator
  membership and restores management changes at the Job Book/worklist boundary without duplicating
  Jobs or numbers.
- Fixed the restricted Job Book correction drawer so its shared intake
  layout, spacing, metadata row, and field sizing no longer depend on first visiting Job Book.
- Added a bounded server-side retry of submitted Job Card status transitions to the existing
  15-minute GreenTree scheduler, allowing eligible Allocated Jobs to recover into Completion Review
  after a transient submission-time failure without requiring the technician to submit again. The
  Job Card retry still runs when the independent GreenTree poll is skipped by its API cooldown.
- Automated the operational Job lifecycle around technician dispatch and Job Cards. Successful
  dispatch keeps moving only Unallocated Jobs to Allocated; an Allocated Job now moves to Completion
  Review only after every current non-withdrawn technician assignment has submitted its Job Card;
  and GreenTree closure remains the sole automatic route to Complete. Renamed the existing
  Waiting-for-parts status in the UI to **Action Required** without changing its Dataverse value.
- Reused the Job Book intake drawer for editing existing Intake entries, with read-only Job Number,
  entry date, and regional ownership plus ETag-protected Dataverse updates. Job Book-only users keep
  a locked `Managed Job` status after promotion, while Full Access users retain `Open Job` routing
  into the canonical operational Job editor.
- Added an explicit **Equipment not known yet** choice to Legacy Job Book intake. It permits an
  entry to be allocated while flagging Equipment review, preserves manually selected Customer/Site
  context, and is cleared automatically when known Equipment is selected.
- Fixed the Legacy Job Book Customer control so selecting Equipment with a known linked Customer
  immediately displays that Customer as well as populating its Site and address.
- Fixed the Auckland Legacy Job Book returning zero rows after regional-book support was added.
  Auckland now uses a reliable bounded numbered-Job query and applies its exact numeric series
  classification client-side; WJ, HJ, CJ, and unclassified values remain excluded from Auckland.
- Added separate, independently paged Auckland, Waikato, Hastings, and Christchurch Job Book
  registers backed by configurable Dataverse tables and independent AutoNumber formats. Regional
  views and allocation have separate disabled-by-default release gates, and the reusable schema
  utility now separates safe provisioning from migration-derived cutover seeding. Provisioned and
  published the three regional production schemas and granted both application roles their required
  table privileges; all three alternate keys verify Active, while the tables remain empty, unseeded,
  and hidden pending source spreadsheet migration.
- Enabled Legacy Job Book Contact selection using the same shared Customer, Site, and Site Contact
  controls as Create Job. Provisioned and published `gr_jobbookentry.gr_Contact`, granted the Job
  Book Only role the three required Contact-related privileges, and enabled local and Azure builds.
- Allowed saved Quotes to generate provisional quotation PDFs without a numbered linked Job. The
  persisted Quote number becomes the document number and Our Ref remains blank, avoiding placeholder
  Job numbers while preserving the existing numbered-Job output when authoritative Job context exists.
- Stabilized Customer Dashboard Job-child query identities so unchanged renders no longer repeat
  Schedule Option and Office Update cache/deduplication work, and routed full Equipment register
  loading through the shared operational request while retaining its existing IndexedDB
  stale-while-revalidate behaviour. The development diagnostics report can now attribute the
  previously opaque Equipment cold-start delay.
- Added a development-only Data diagnostics panel for signed-in loading baselines. It combines the
  existing privacy-safe query-family request/cache/deduplication/outcome/duration/payload metrics
  with route-to-useful-content timings for Jobs, Customer Dashboard, Equipment, Scheduling, and
  WOF, supports reset and copyable de-identified JSON, and does not change production data or APIs.
- Completed the remaining `useJobs()` broad-read audit. Linked WOF Job editing now hydrates one exact
  Job plus Job-filtered Office Updates and supplied Schedule Options, while Chargeable Invoice Job
  creation uses an empty scoped shell instead of starting global operational collections.
- Replaced whole-register Job-completion refreshes with bounded authoritative reconciliation of the
  completed Job, linked Equipment, that Equipment's full Job history, and its focused Service Plans;
  mounted global/scoped rows are patched from those results and failure recovery uses the same scope.
- Migrated Job Book Legacy to progressive relationship loading. Its Job/Equipment shell no longer
  waits for Staff, mechanic pickers reuse the shared account-scoped Staff directory, Customer
  selectors use debounced abortable bounded searches, and the add-machine dialog loads only the
  selected Customer's Sites with independent retry states.
- Split Quote Pricing and Staff support into independent shared queries. Pricing Catalogue and Quote
  editors now reuse one cancellable catalogue value, Quotes reuse the account-scoped Staff directory,
  and Staff failures block only PO-email recipient routing with a scoped retry rather than blocking
  the editor.
- Made canonical Job creation progressive across Jobs, Equipment Manager, Customer Dashboard, and
  Chargeable Invoice Review. Drawers now render supplied defaults immediately, reuse the shared Staff
  directory, and hydrate exact Equipment/maintenance, Customer Sites, and Site Contacts through
  cancellable dependency-specific loading and retry boundaries instead of a broad preload gate.
- Made the Staff directory progressive: people render without waiting for every Job or
  qualification type, open-Job counts use a lightweight allocation projection, and only the
  selected Staff member's active tab loads detailed Jobs. Qualifications and their failures are
  independent; Staff and Job mutations now refresh only the affected shared keys.
- Decoupled Equipment Manager first render from complete Customer, Site, and Equipment Service Plan
  directories. Register filters now derive from expanded Equipment relationships, maintenance
  summaries load through a shared visible-page query with explicit loading/failure states, and the
  canonical drawer uses bounded Customer search plus selected-Customer Sites. Equipment Map retains
  its required Site directory without loading plans, while CSV import loads full references only on
  demand.
- Replaced Quote editor full Job, Customer, and Equipment directory downloads with abortable,
  debounced `$top=8` Dataverse searches and exact linked-record hydration.
- Migrated the standalone Quote register to a continuation-safe account-scoped query, made editor
  support progressive, and changed cross-screen editing to fetch one exact Quote plus bounded lines.
  Quote create/update/delete now reconcile shared register/focused keys immediately and publish a
  content-free same-scope tab invalidation; dependent Job/Equipment events and recovery refresh
  observed Quote projections.
- Replaced WOF route startup reads of global Jobs and editor-only Customer, Site, Site Contact,
  Staff, Provider, Qualification, and Equipment Service Plan collections with progressive loading.
  Inspection history and referenced-Job Schedule Options now use shared bounded query keys;
  Inspection reads follow all Dataverse continuation pages, accept cancellation, and reconcile on
  related mutations, Job/Equipment events, reconnect, and visibility recovery. WOF editors and Job
  creation load only the directories and selected relationships they need.
- Opened the Job drawer Scheduling section by default so its saved visit or add-schedule form is
  available immediately.
- Added a lazy, reusable Quote editor overlay for Jobs, Customer Dashboard, Scheduler, WOF, and
  Chargeable Invoice Review, preserving the underlying screen instead of navigating to Quotes.
- Retained the compact Quote-line column header and truncated oversized Quote-register and selected
  Job values with an ellipsis while retaining the full hover title.
- Expanded the Quote title across the remaining desktop editor row beside Author.
- Added confirmed permanent Pricing Item deletion with visible Dataverse relationship/permission
  failure handling.
- Removed implicit full Schedule Option and Office Update reads from scoped Jobs consumers.
  Customer Dashboard now filters both collections to its selected Customer's Jobs, and Scheduler
  filters Office Updates to the Jobs referenced by the visible week.
- Moved the accepted main Jobs and Equipment list values into the account-scoped Operational Data
  Client so mounted screens and route changes reuse and reconcile one in-memory result while
  preserving the existing generation-aware memory and IndexedDB stale-while-revalidate loaders.
- Added shared operational-list query keys and functional query-data updates so local Job/Equipment
  mutations are visible to every mounted consumer without waiting for another full cache commit.
- Replaced Job drawer full Quote and Assignment reads with independent, shared per-Job queries that
  start on their respective tabs, enforce 50-row safety bounds, and refresh Assignments after focused
  mutations. Customer Dashboard Quotes now load only for the selected Customer when that tab opens.
- Made Equipment drawers render the selected editable Equipment core immediately, load only the
  focused Equipment's Service Plans when Maintenance opens, and reuse the shared focused Job history
  for usage evidence and History across Equipment Manager, Customer Dashboard, and WOF.
- Made canonical Job edit drawers open immediately from their selected summary, refresh the exact
  Job independently, load relationship/service-plan and Quote/assignment data behind separate
  boundaries, and defer Job Card children and photos until the Job Card tab is selected. Scoped
  errors no longer blank or unnecessarily block unrelated drawer sections.
- Shared focused Job core and Job Card metadata across drawer entry points with bounded cache
  lifetimes and mutation/realtime reconciliation. Job Card detail now loads photo metadata first and
  downloads only the individual full photo that an operator opens.
- Replaced Customer Dashboard's global Jobs and Equipment startup reads with progressive
  selected-Customer Sites, Equipment, Jobs, and Service Plan queries using bounded Dataverse
  filters, shared cache lifetimes, and mutation/realtime invalidation.
- Preserved moved-Equipment completion correctness by loading the focused Equipment's full linked
  Job history and service plans before hour-meter and maintenance calculations.
- Added privacy-safe in-memory Operational Data Client metrics for cache use, deduplicated requests,
  request outcome/duration, and estimated payload size without retaining business identifiers.
- Replaced Scheduler's global Jobs and Schedule Option startup reads with shared seven-day window
  queries, batched referenced-Job loading, adjacent-week prefetch, and bounded mutation/Job-realtime
  reconciliation while preserving the canonical progressive Job drawer.
- Replaced Job Map's global Jobs and Sites startup reads with a continuation-safe minimal
  status/location projection, exact status-set query keys, reusable cached subsets, and bounded
  mutation/Job-realtime reconciliation while preserving map filters, selection, and navigation.
- Replaced route-local Job, Equipment, Job Map, and Staff SignalR connections with one authenticated
  app-shell dispatcher. Bounded events now invalidate focused records immediately, coalesce affected
  shared query refreshes after bursts, and reconcile observed Job/Equipment and Staff data after
  reconnect or visibility return without polling.
- Added an account/environment-scoped `BroadcastChannel` invalidation path. Successful local Job or
  Equipment mutations now mark matching queries and disposable list snapshots stale in other open
  tabs without sharing record IDs, business content, access tokens, or creating an offline write
  queue; received invalidations are coalesced and never rebroadcast.
- Made Job Card review details full-width on desktop, with a three-column context summary,
  horizontal actions and side-by-side story/evidence panels. Compact photo thumbnails retain the
  complete image; long submissions remain fully readable without nested scrolling or truncation.

- Added an opt-in localhost read-only Job Card proxy using existing delegated authentication,
  explicit live-data notice, blocked review/email writes and private bounded evidence downloads.
  Azure credentials and production configuration remain unchanged.

- Added a desktop Jobs-style pending Job Card review table with shared toolbar/filter/sort
  components used by both screens, saved Equipment/Customer/work details, searchable Customer/
  Technician filters, Job types and reported-attention filters. Review navigation preserves filters;
  bounded queue results and failures are explicit.

- Redesigned Job Card review details around Job number, Equipment/Customer/contact/address, and a
  clearer story section with a prominent submitted hour meter, further work and safety issues.
  Added an all-original-photos ZIP save prompt and read-only associated Quotes within the same screen.

- Added a paginated PDF export of saved Azure Job Card evidence and deferred historical Dataverse
  evidence/photo loading until explicitly opened. Archive errors stay visible and block assignment
  removal; Site Check loading and historical records remain intact.

- Retired legacy Job Card status controls and email lockouts for ordinary Jobs, added private
  per-Job Azure history/review links, and kept old evidence in a labelled read-only history section.
  Ordinary dispatch no longer updates legacy Card Status; Site Check behaviour is retained.

- Moved job-level technician links and submitted evidence to private Azure Table/Blob
  storage, with immutable Job snapshots, replay-safe submission, bounded photo uploads,
  and no anonymous Dataverse access or operational Job updates.
- Added authenticated Job Card Reviews, private photo access, explicit office review,
  and Azure email notifications with retry. Existing Site Check storage remains unchanged.
- Added reproducible Azure resource/configuration templates, deployment documentation,
  concurrency/security tests, and an opt-in local Azurite adapter contract test.

## v1.7.0 — 15 August 2026

- Added an Equipment Map that groups Equipment at their assigned Site address, clusters dense
  locations, and opens Site and Equipment information in a closable map panel through a
  server-only geocoding boundary.
- Preserved the selected Customer Dashboard context while navigating between screens and focused
  Customer search when the screen opens without a selection.
- Added searchable Customer selection and inline Customer/Site creation to the Equipment drawer.
- Required linked Equipment and an hour-meter reading when completing every Job type, with an
  explicit Job Completion Date and date-aware protection for late-entered historical readings.
- Added clearly labelled estimated readings when technicians did not record hours and sufficient
  previous Job evidence exists, while keeping the production classification flag gated.
- Added Equipment machine-usage forecasts with weighted evidence, confidence scoring, anomaly and
  meter-reset handling, and usage-adjusted service intervals that can shorten but never extend the
  selected maintenance profile.
- Simplified Equipment maintenance summaries around effective A/B/C intervals, last completed
  dates, linked Job hours, and next-due dates, with supporting calculations available on expansion.
- Added completed dates, recorded hours, descriptions, and colour-coded status to Equipment Job
  History, plus a sortable linked-Job count on the Equipment table.
- Prevented duplicate non-empty Job Numbers through immediate drawer validation and the canonical
  Dataverse create service; an alternate key remains the separate concurrency-hardening backlog item.
- Improved Job completion dialog responsiveness, Job-number visibility, inline maintenance setup,
  WOF completion consistency, and chronology-aware current-meter updates.

## v1.6.0 — 13 August 2026

- Added inline PO Contact creation to Customer-default and Site-override recipient settings, with
  Main customer ownership by default, optional location-specific Site ownership, required name/email
  validation, and immediate Primary or CC selection before routing save.

- Added a saved-Quote action that generates and downloads a Liftrucks-branded customer PO-request
  invoice from the current editor lines, recalculated totals, linked context, and Notes as Work
  Completed, without sending communications or changing workflow state.
- Aligned generated Quote invoice typography with the measured GreenTree source sizes and made
  subtotal, GST, and total flow directly beneath the populated invoice lines.

- Kept API-only Chargeable Invoice PDF packages out of Vite's production config-load path so the
  Azure root build and managed Functions dependency builds remain correctly separated.
- Pinned the server PDF parser to audited `pdfjs-dist@5.4.624`, compatible with the deployed
  Azure Functions Node 20.20 runtime.
- Removed the Chargeable Invoice malware-readiness setting and gate by explicit product decision;
  import and approval retain independent disabled-by-default server switches and file validation.
- Allowed authenticated, bounded Chargeable Invoice PDF preview and Job lookup before File-upload
  readiness while keeping confirmed import and approval generation fail-closed.
- Added the Chargeable Invoice Review release operations contract with no-cleanup V1 retention,
  de-identified access/business/accessibility/performance smoke tests, safe monitoring,
  non-destructive rollback and executable disabled-flag/least-privilege/bounded-request guards.
- Added the cross-customer Site Checks workspace with a Needs Attention queue, interactive
  state totals, combined filters, direct Start/Open/History actions, and canonical record
  navigation without loading the global Jobs or Equipment collections.

### Site Checks

- Added optional per-Site weekly, fortnightly, or monthly Site Check schedules in the
  combined Site Settings drawer, with customer and Site dashboard status summaries.
- Added atomic, replay-safe Site Check creation that produces one protected Site Check Job
  per Site Equipment record and initially assigns every generated Job to one technician.
- Added operational progress and atomic final-Job rollover while keeping Job Status
  independent from Job Card Status.
- Added dedicated Site Check Jobs filtering, Operational-default exclusion, Scheduler
  exclusion, current details, permanent history, and canonical Job/Equipment navigation.
- Provisioned and verified the Site Check Dataverse schema, alternate keys, Choice value,
  relationships, and least-privilege Service Operations role grants.
- Added silent-token request coalescing, bounded paging, concurrency safeguards,
  non-destructive rollback guidance, and desktop drawer focus restoration.
- Added explicit Customer-owned/Liftrucks-rental Equipment classification and per-Site
  Site Check Equipment scope, including authoritative rental-only exclusion of
  Customer-owned and Not classified Equipment.
- Added per-Site Manual Selection scope with the shared searchable multi-select, atomic
  Schedule/selection persistence, current-Site enforcement, and replay-safe authoritative
  filtering. Newly assigned Equipment is not selected automatically and transferred-away
  Equipment cannot generate Site Check Jobs.
- Added temporary Site Check Equipment availability for enabled Sites. In Workshop and
  Temporarily Off-site machines are excluded from the current occurrence, recorded with an
  immutable reason snapshot, and reconsidered at the next normal occurrence without catch-up
  Jobs.
- Target-smoked temporary availability on Can Park Auckland: two Jobs and one In Workshop
  exclusion were created, displayed, and atomically removed without another sign-in prompt.
- Consolidated the Site header's current Site Check and history actions into one
  context-aware button backed by the existing details drawer.
- Streamlined Site Check creation into one review drawer with inline persistent Equipment
  availability, collapsed included machines, prominent exceptions, atomic creation, and
  direct post-create access to Job Book allocation.
- Target verification saved and reloaded a Weekly Manual Selection Schedule for Air New
  Zealand / Can Park Auckland with FN1579 only; the Run preview correctly showed one
  included Equipment and two excluded without creating an occurrence or Jobs.
- Added a headerless Excel Job Book export for generated Site Check Jobs and an atomic,
  order-preserving paste-back workflow for allocated numeric Job numbers.
- Generated Site Check Job descriptions now identify the Schedule frequency and Monday
  start date of the occurrence week.
- Added an explicitly confirmed, atomic in-app action for deleting one Site Check occurrence
  and all generated Jobs while preserving its Schedule and Equipment selection settings.
- Disabled Site Check schedules no longer render Site Check status or actions in Site
  headers; their stored history remains unchanged.

### Remaining validation

- Assigned non-admin settings/create/completion smoke testing, maximum-Site runtime
  observation, manual desktop accessibility, historical disable/re-enable review, and
  deployment rollback review remain release gates.

## v1.3.0 — 25 July 2026

### Major Features

- Added secure Technician Job Card submissions with expiring one-time links, public
  mobile-first entry, time and travel, Job Materials, Further Work, Safety Issues, generic
  Job Photos, read-only manager review, and replay protection.
- Reorganised project documentation into a modular architecture knowledge base with a
  standard Codex pre-prompt and subsystem-specific reading routes.

- Added multi-machine Equipment transfers to Customer Dashboard Sites with searchable
  cross-customer multi-selection, a persistent removable selection summary, explicit
  confirmation, partial-failure reporting, and safe retries that preserve historical Job
  locations.
- Turned WOF / REGO into an operational WOF Management queue with lifecycle statuses,
  contextual Job actions, in-place shared Job creation and editing drawers, scheduling
  visibility, office expiry administration, and active-Job duplicate protection.
- Added configurable Equipment Maintenance Profiles and ICE, Electric, and Custom Service Programmes with fixed hour intervals, shared time intervals, programme-aware due calculations and completion cascades, Electric A/C scheduling, and preserved historical B records.
- Added Equipment Road Compliance Management with Road Registered, Deregistered, and Off Road states; protected deregistration; guided re-registration; operational WOF filtering; and Road Registered-only dashboard WOF summaries.
- Added the protected WOF / REGO workflow, including WOF Jobs and Inspection records, internal qualification filtering, external providers, editing, operational due-state views, and protected orphan-Inspection cleanup.
- Added a shared Job Completion framework with a dedicated Service workflow for immutable completion hour readings, Equipment hour updates, maintenance-plan progression, validation, and large-increase confirmation.
- Added Customer Dashboard Site bulk Equipment import with immutable Customer/Site context, TSV review, date-only normalization, explicit duplicate overrides, per-row selection, sequential creation, and retry protection.
- Added the global Unconfirmed Job status with a dedicated Jobs tab, persisted default-view support, status styling, and allocation/Scheduling protection.
- Added technician qualification summaries and create, edit, and deactivate management from the Mechanics page.

### Improvements

- Provisioned the Equipment Compliance Status Choice and safely backfilled all 189 existing Equipment records (24 Road Registered, 165 Off Road) with no ambiguous records.
- Made WOF table Equipment values open the shared authoritative Equipment drawer and added the confirmed `gr_regoexpiry` field to shared editing, display, and persistent sorting.
- Added accessible collapsible Customer Dashboard Site sections with smart defaults, per-Customer/Site state, and Expand All/Collapse All controls.
- Improved shared Equipment creation with REGO/WOF normalization, searchable Customer-filtered Sites, Customer Dashboard Site actions, and date-only WOF expiry persistence.
- Opened Customer Dashboard Add Site directly on the reusable Customer drawer Sites tab and persisted new and edited Sites to Dataverse without changing their Customer relationship.
- Added Registration and current WOF Expiry to Customer Dashboard Site Equipment tables.
- Replaced the Customer Dashboard's separate search and customer controls with the shared searchable selector.
- Split Quote relationships into Equipment, Job, Customer, and Author columns and added immutable Author visibility to the Quote editor.
- Added an account-scoped Jobs "Freeze columns through" preference with shared calculated sticky-column offsets.
- Added WOF Customer and expiry sorting, shared inline Equipment creation, and account-scoped Due Soon settings.

### Bug Fixes

- Fixed cumulative maintenance completion so higher-level Services atomically reset every
  satisfied active plan and stale lower-level due or overdue state is cleared.
- Replaced separate Service completion writes with one authoritative Dataverse `$batch` change set so Job, Equipment, and service-plan updates commit atomically with ETag concurrency protection and idempotent retry checks.
- Fixed Edit WOF cleanup by loading the authoritative Inspection detail and allowing only planned Inspection records with no linked Job or compliance outcome to be deleted.
- Fixed shared Equipment edit initialization so Current WOF Expiry remains visible and is preserved when Equipment is edited from Customer Dashboard Sites.
- Fixed create-Equipment WOF auto-enabling so controlled Registration value changes are handled consistently.
- Standardized production Dataverse hooks on the active MSAL account instead of cached-account array order.
- Removed unfinished Job API Test and non-routed Settings entries from production navigation.

### Security

- Secured the server-held Lift Trucks Job lookup proxy by requiring a Dataverse bearer token and validating it through `WhoAmI` before reading credentials or calling the upstream service.
- Replaced raw upstream error forwarding with non-sensitive proxy errors and added automated anonymous, invalid-token, authenticated, configuration, and upstream-error tests.

### Known Limitations
- Customer creation and Customer-level information remain local prototypes; only existing and new Site name/address changes are persisted from the Customer drawer.
- Passing a WOF does not yet update Equipment Current WOF Expiry or Last WOF Completed because the cross-record completion workflow is not transactionally safe.
- Multi-record Dataverse workflows outside Service Job completion can partially succeed when a later request fails and require live failure-path testing and operational recovery guidance.
- Bulk Equipment Import authorization is a client-side email restriction only and must not be treated as a Dataverse security boundary.
- Automated unit, integration, and end-to-end regression tests are not yet established.
