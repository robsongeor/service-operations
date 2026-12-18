# Current application state

Reviewed 18 December 2026 against V2 Live and the deployed V3 environment.
This page is a current summary, not a release history or blanket live-cloud certification.

## V3 feature set promoted to V2 Live — 18 December 2026

The tested V3 application and managed API were promoted to the user-facing V2 Live deployment in
merge commit `34574ed`. GitHub Actions run `50243986415` completed successfully and the Wiki source
published successfully in run `50243986434`. Read-only production smoke checks found the exact
`V2 Live · 34574ed` label, returned `200` from `/`, `/rego` and `/servicing`, returned the expected
`404` for an invalid anonymous Job Card token, and returned `401` for anonymous Service Coordination
and Job Card review reads.

The previous V2 release is permanently recorded at commit `18c9ec9` by annotated tag
`v2-live-before-v3-cutover-2026-12-18`. If a rollback is required, restore that tagged tree through a
new audited commit on `v2-deployment`; do not rewrite branch history. Application rollback does not
undo operational records written to Dataverse after cutover.

## REGO renewal workspace — V3 Dev deployed, 18 December 2026

Full Access and Service Coordinator navigation now includes a separate `/rego` register for Road
Registered Equipment. It groups current, due-soon, expired and missing-expiry records, supports
search and sortable REGO/Customer/expiry columns, stores the due-soon preference per account and
copies the complete action population as an email-ready table. Renewal saves normalize the
registration number, require a later Date Only expiry and use the current Equipment ETag so a
concurrent edit cannot be silently overwritten. The focused tests, complete application suite,
lint and production build pass. V3 commit `3cf0a9f` deployed successfully through GitHub Actions
run `50241208672`; live smoke checks found the matching release label and returned `200` for
`/rego`. Named-user renewal acceptance remains pending.

## Submitted service hours update servicing — V3 Dev deployed, 18 December 2026

When every current required technician Job Card has been submitted for a classified A/B/C Service
Job, the backend now publishes one provisional dated meter reading while moving the Job to
Completion Review. The Job is not marked Complete and no completion date is invented. The same
ETag-protected Dataverse transaction advances the Equipment Last Known Hour Meter when the
submitted reading is not older than its current reading.

Customer Servicing, the Servicing register and Equipment Maintenance treat this trusted provisional
reading as the latest reported service, immediately recalculate the next due hours/date and label it
**Awaiting office review**. Final office processing remains authoritative: after GreenTree entry is
finished it replaces the provisional provenance, records the real completion date and marks the Job
Complete. Missing, invalid or conflicting submitted meters still move the Job to Completion Review
but do not alter Job service evidence, Equipment hours or maintenance history. Focused Job Card and
maintenance suites, the complete API suite, Customer Dashboard suite, focused lint and production
build pass. V3 commit `3cf0a9f` deployed successfully in GitHub Actions run `50241208672`; live
checks found the matching release label, returned `200` for `/servicing`, retained the expected
invalid-token `404`, and denied anonymous coordination/review reads with `401`. A named submitted
Service Job acceptance check is still pending.

## Operational Job status ownership — V3 Dev deployed, 18 December 2026

The normal Job editor and Service Coordination table now show operational status as read-only.
Ordinary Job detail saves omit status, completion date and hour-meter evidence, so an old open drawer
cannot overwrite a newer dispatch, submission or office-processing transition. New Jobs start in
Staging; confirmed dispatch owns With Technician; the final required submission owns Completion
Review; and the final required processed card owns Complete. Historical invoice recovery remains the
one explicit completed-creation exception.

GreenTree Closed/Finalised Jobs remain excluded from the normal operational queue, but a separate
**Workflow exceptions** view shows coordinator-managed terminal GreenTree Jobs that are not yet
operationally Complete. Job Card reviewers also have a bounded **Reconcile Job statuses** action that
reuses the server roster, evidence and concurrency checks and reports aggregate results. Commit
`4c37d36` deployed successfully to yellow-cliff in GitHub Actions run `50226752493`. Read-only smoke
checks confirmed the V3 release label, `200` for `/` and `/jobs`, and `401` for anonymous Service
Coordination and reconciliation requests. Named-user workflow acceptance, scheduler durability and
backlog alerting remain open. The complete local test suite, production build and scoped lint pass.

## Technician Job analytics — V3 Dev deployed, 18 December 2026

The owner-only Analytics workspace has a deployed **By technician** view using the provisioned
GreenTree Timesheet Line records. It reports distinct Jobs actually worked, Job-days, averages per
active technician-day/week and total posted hours, with day/week/month trends, technician filters
and sortable technician comparisons. Repeated timesheet lines do not inflate Job counts;
multi-technician Jobs count once for each technician. The UI labels the 20 October 2026 history
boundary and does not treat earlier dates, leave or weekends as zero output. The change is read-only
and does not infer Job or Job Card completion. It remains restricted to George Robson's Full Access
account. The feature shipped in V3 commit `4c37d36`; the complete local suite, focused lint and
production build passed, and the deployment completed successfully in GitHub Actions run
`50226752493`. Named-user data interpretation remains an operational acceptance activity.

## User documentation — V3 source update, 18 December 2026

The repository user guide and version-controlled GitHub Wiki source now describe the deployed Job
status lifecycle, Workflow exceptions, Job Card status reconciliation, Customer Servicing sorting
and CSV export, trusted machine-hour evidence, usage forecasting and owner-only Analytics boundary.
Dedicated role-based Wiki pages keep coordinator, reviewer, servicing and private Analytics actions
separate. Publication is owned by `.github/workflows/publish-wiki.yml` when these sources reach the
V3 deployment branch.

## Service Pricing — controlled manager pilot only, 8 December 2026

The Service Pricing editor, inheritance/calculation rules, atomic family persistence and Quote
snapshot insertion are implemented. Its production schema and current records pass read-only
verification, all 18 focused Service Pricing tests and all 21 Quote workflow tests pass, and the production
build succeeds. Production currently contains one family, three applicable models, three service
levels, six component lines and three inheritance links with no detected integrity defects.

The feature is already present in V3 through an unconditional route. It is visible to Full Access
and Service Coordinator users, while the shared Service Operations role grants organisation-depth
CRUD on all five tables. It is therefore approved only for a controlled named-manager pilot and is
not approved for unrestricted V3 use.

A local release candidate now limits administration to Full Access, preserves family ETags and uses
conditional atomic update/delete, warns before draft replacement/navigation/unload, rejects blank
fixed/discount overrides, and blocks mixed-GST packages on save and Quote insertion. Eighteen focused
domain/API tests, 28 access/overview tests, 21 Quote tests, focused lint and the production build pass.
The least-privilege Dataverse change is now prepared in an Inspect-first script: the shared Service
Operations role retains five organization-read privileges for Quote package selection, a dedicated
Service Pricing Manager role receives the 30 required privileges, and 25 shared mutation privileges
are removed only after explicit manager assignment. A read-only production inspection confirmed the
manager role does not yet exist and the shared role still holds all 25 mutation privileges. Nothing
has been applied or deployed. The evidence, controls and release gates are recorded in
[`docs/features/SERVICE_PRICING_V3_RELEASE_READINESS.md`](docs/features/SERVICE_PRICING_V3_RELEASE_READINESS.md).

## Customer Servicing meter calculation correction — V3 release candidate, 8 December 2026

The V3 Customer Servicing table no longer substitutes zero for an Equipment record with no Last
Known Hour Meter; its hour-based remaining value is unavailable. When a saved meter is below the
highest completed-service reading, the table keeps the saved value visible and flags it as stale,
but calculates and sorts hours remaining from the completed-service reading. This safeguard is
read-only and does not modify Equipment or maintenance history. Regression coverage includes
missing, stale, current and invalid meter evidence.

## Job Card completion updates Equipment hours — V3 live, 8 December 2026

V3 commit `d8f4947` deployed successfully through Azure Static Web Apps run `47895020172`. The
deployed site returned HTTP 200 and the authoritative Job Card API returned its expected safe 404
for an invalid bearer link. V2's compatibility bridge continues to use this same yellow-cliff Job
Card backend, so the server completion behavior is shared without enabling the optional early
Job-only meter feature.

When the final current required Job Card is marked complete, the backend verifies the technician
roster and immutable current lifecycles, selects the latest dated submitted whole-hour reading, and
rejects invalid dates, changed Job/Equipment identity, different Equipment across current cards, or
different readings on the same latest date. It then uses one ETag-protected Dataverse change set to
save the Job reading/provenance, mark the Job Complete and update the Equipment current hour meter
and recorded date. A newer-dated Equipment reading is preserved while the completed Job retains its
historical evidence. A rejected or conflicting transaction leaves the Job in Completion Review and
does not partially update Job or Equipment.

For Service Jobs, Checkover/A/B/C must already be saved. Completed A/B/C Jobs immediately feed the
existing cumulative servicing-history resolver and recalculate operational maintenance state;
Checkover remains meter/usage evidence only. No Equipment Service Plan baseline is rewritten.
Offline validation passed the full Node test suite, 191 API tests, focused lint, the technician UI
suite and the production build. A controlled named production Job Card remains the final live
business-record acceptance check.

## Equipment servicing participation — schema live, application local, 1 December 2026

Equipment now has an explicit three-state Servicing Status contract: Active Servicing, Not Active
and Not Configured. Only Active Servicing participates in due calculations and the Active/Due
Soon/Overdue/In Progress queues. The other two states remain visible as separate review populations.
Job history, ownership, customer, programme and service-plan records do not infer participation.

The Choice column is published in live Dataverse. The guarded idempotent migration inspected all
5,427 Equipment records and set all 5,427 to Not Configured; zero were automatically activated or
excluded. Independent follow-up found zero missing statuses. The Equipment Maintenance drawer and
new register tabs are implemented locally. The restricted Equipment-detail guard admits only the
bounded status choice for Office Admin / Job Card Admin and Job Book Admin; Full Access and Service
Coordinator retain their broader operational path. The guard change is local source `1.0.33.0` and
must ship with the compatible application release before restricted production users can save it.

The local Customer Dashboard now includes a Servicing tab for account-by-account enrolment. It
shows explicit ownership, last known hours, next service and maintenance status, with search and
Site/ownership/status filters. Users select machines and confirm one bounded status change; there is
no setup wizard. Missing scheduling history does not block activation and instead renders Schedule
unavailable, Needs setup and the shared amber warning. ETag-protected bulk writes change only
`gr_servicingstatus` and leave failures selected for refresh/retry.

## GreenTree Job-story hour-meter reconciliation — live, 1 December 2026

The reviewed 483-row service-work set contains 478 live Service Jobs. A read-only GreenTree exact
Job lookup found that the upstream `JCJobCard` field contains the completed-work story and explicit
values such as `SMR 753 Hours`. The guarded reconciliation accepts only one unique, non-negative
whole-number SMR on an exact Job Number match. It also requires an active, non-void, completed
Service Job with Equipment, a valid non-future completion date and no existing Job hour reading.

Before application, 79 Service Jobs already had hours and 399 did not. Exact ETag-bound meter plan
`ec82b876cbda69509d6bbbedf1479cdbfc369c4a26c0c1db663b3d518d9332f3` first wrote and independently
verified 16 Jobs that were already Complete. Each received `gr_hourmeter`, the Job completion date
in `gr_hourmeterrecordeddate`, Actual `gr_hourmeterreadingtype`, and a bounded
`greentree-job-story|...` provenance reference.

The owner then confirmed that a submitted GreenTree Job story is historical completion evidence.
Exact ETag-bound completion plan
`d8c64f903c8411d924e9f86137d11a1006cdd9a84608b3a924392477098f4fb0` wrote and independently
verified the remaining 283 exact-SMR Jobs: 161 were in Completion Review, 66 were Staging and 56
were With Technician. The update set Complete status and completion date together with the same
four meter fields. GreenTree supplied a completion date for 269 Jobs; 14 with no GreenTree
completion date used the GreenTree modified date. Job 147864 was completed with its exact SMR 339
reading but remains the single missing Equipment binding in this batch. No Equipment record or
maintenance plan baseline was changed. The full pre-change snapshot is retained at
`.tmp/greentree-job-story-completion-rollback-2026-12-01.json`.

Final read-back finds 378 of 478 Service Jobs with hours and no remaining exact whole-number SMR
candidate. The 100 still missing comprise 76 with no SMR, five decimal SMRs that cannot be stored in
the whole-number field, one conflicting story, 12 Jobs without a Job Number and six exact GreenTree
lookup misses. Ninety-nine are not Complete because they do not meet the owner-approved exact-SMR
completion rule. The current post-write audit and zero-write plan are
`reports/greentree-job-story-completion-reconciliation-2026-12-01.csv` and
`reports/greentree-job-story-completion-plan-2026-12-01.json`.

## Historical Service completion reconciliation — live, 18 December 2026

A later read-only audit combines the already verified exact Job-story meter provenance with
positive GreenTree labour. It found 56 incomplete GreenTree-terminal A/B/C Service Jobs eligible
for a controlled historical completion repair: 40 A, 10 B and six C; seven are Staging and 49 are
With Technician. Ten other Jobs were held because no positive labour date was available and two
were held because meter provenance was not exact. The repair uses the latest actual labour work date
rather than GreenTree's administrative close date. Job 148360 / FN2577 therefore proposes
27 November 2026 at 4,180 hours, matching its 2.5 posted labour hours and exact GreenTree SMR.

The owner approved the exact 56-record plan with SHA-256 fingerprint
`8d2dec5899eec141c6e8ebade86039da79cf2c4399fd5834bb0919c14ba34575`. The tool replanned against
live ETags, matched the approved count and fingerprint, applied all 56 Job updates in one atomic
Dataverse changeset, and independently verified all 56. Only the Job's status, completion date,
meter date and bounded provenance changed; Equipment and maintenance plan records were out of
scope. The pre-change snapshot is retained at
`.tmp/historical-service-completion-rollback-2026-12-18.json`.

The independent post-write audit found 12 remaining scoped Jobs, zero eligible updates and the same
12 deliberately held exceptions: ten without positive labour dates and two without exact meter
provenance. See
[`docs/historical-service-completion-reconciliation.md`](docs/historical-service-completion-reconciliation.md).

## Reviewed Job classification corrections — live, 1 December 2026

The reviewed 483-row service-work spreadsheet was reconciled by exact Dataverse Job ID and, where
present, Job Number. The target classification contains 478 Service Jobs: 375 A Service, 31 B
Service and 72 C Service. Five description matches remain Breakdown with no service subtype.

Seven Jobs already matched. Exact ETag-bound plan
`eb059c4047682b9ae67a2761ebb814ccc2d694423b9898185afc42cf682e573b` corrected 476 Jobs,
including 168 Job Type fields and 456 Service Type fields with overlap. Only `gr_jobtype` and
`gr_servicetype` were eligible for mutation. The final independent read-back found all 483 Jobs,
all 483 matched the reviewed classifications, zero corrections remained and zero exceptions were
present. The complete pre-change rollback snapshot is retained locally at
`.tmp/job-service-type-corrections-2026-12-01.json`.

## Job Book classification correction — local release validation, 1 December 2026

The managed **Edit Job Book entry** drawer now places required Job Type at the top of Job details.
It offers only Service, Breakdown, Transport, Workshop/Prep and Other. Selecting Service displays
required Checkover/A/B/C beside it in the same responsive row; the maintenance schedule remains absent. An existing missing
classification must be selected before the correction can save.

The ETag-protected correction API now projects only `gr_jobtype` and `gr_servicetype` in addition to
its existing factual fields. It rejects WOF/Site Check classification, Service without a subtype,
and subtypes on non-Service work. Status, coordinator membership, scheduling, number, completion,
meter, dispatch and Job Card evidence remain outside this workflow. The matching restricted guard
is local source `1.0.33.0`; 184 focused Job Book tests, 257 restricted-access tests, focused lint and
the production application build pass.

This change is available on localhost but is not deployed. Production remains on signed guard
`1.0.32.0`; a reviewed signed `1.0.33.0` assembly and compatible application deployment are required
before restricted production users can save classification corrections.

## Jess and Nargiza WOF/REGO Equipment access — live, 1 December 2026

The restricted Equipment editor already submitted registration number, compliance status,
WOF-required, current WOF expiry and REGO expiry, but the authoritative restricted-access guard
still allowed only fleet/alias, make/model, serial and Site. That mismatch rejected the complete
save for Office Admin users even though Jess and Nargiza already held the intended role.

Signed unified workflow `1.0.32.0` now admits exactly those five approved compliance fields for
Office Admin and Job Book Admin Equipment updates. It does not admit last-WOF-completed evidence,
maintenance programmes or baselines, meter history, ownership, state changes or deletion. All 249
restricted-access tests pass. The assembly-only deployment used public-key token
`0edea2881bb8578c` and SHA-256
`a13ba6b33dbf56e2b2047fea55ca7b70ad7179c3cc16253b335a3a58bdcf483e`.

Independent live read-back matched that exact binary, all 35 enabled registrations and the shared
secure configuration. It also verified Jess and Nargiza are enabled and each holds the Office Admin
role exactly once, with two direct Office Admin assignments and no team assignment. Plug-in tracing
remains Off. No metadata, role, assignment, registration, feature flag or business record changed;
a named-user save remains the final end-to-end acceptance check.

## V2/V3 Job creation compatibility repair — live, 1 December 2026

V2 Live `5cbb7c2` and V3 Dev `b7d70fc` both use the legacy Job Book form and omit the newly added
optional `JobType` and `ServiceType` integer parameters. A production read-only audit confirmed that
both action parameters are optional and that the reported FN1523/Wiri/Big Tuff Pallets/Shalvin
records are active, linked and assignment-eligible. The failure is therefore in the optional
integer compatibility binding, not the selected business data.

Unified workflow `1.0.31.0` now treats Dataverse's zero-valued omitted optional integer binding
as absent in both the registration plug-in and its restricted child-write guard. It does not invent
a Job Type for legacy clients; non-zero supplied classifications retain the existing allowlist and
Service Type validation. All 55 registration tests, all 245 restricted-access tests and the signed
four-plug-in build pass. Signed package SHA-256 is
`e1a9fe24d281869b538112ebab73bf9336e9f09b128c7c3e5524fe2906e87631`.

The signed assembly-only repair was deployed with owner approval. Independent read-only verification
matched the live version, public-key token and SHA-256; confirmed 29 enabled guard steps plus six
enabled API-operation registrations sharing the existing secure configuration; preserved the
optional integer API contract, two Office Admin and seven Job Book Admin assignments; and confirmed
plug-in tracing remains Off. No metadata, role, assignment, workflow-step, feature-flag or business
record change was made. Users with a retained request should resume it rather than create a duplicate.

## Servicing register replacement — local release validation, 1 December 2026

The obsolete Maintenance Booking and GreenTree Equipment import/review routes, navigation items,
screen code, import writers and dedicated tests have been removed locally. They are replaced by
the role-aware `/servicing` workspace for Full Access and Service Coordinator users.

The Servicing register follows the WOF queue pattern with All, Due Soon, Overdue, In Progress and
Not Configured views. It combines active Equipment, Equipment Service Plans and a minimal paged Job
projection containing every Service Job plus all Job-backed meter readings. Completed A/B/C Jobs
supply maintenance baselines, every valid Job reading contributes to usage forecasting, and an open
Service Job takes precedence over another booking action. Each row links to Equipment, opens its
active Job, or opens the canonical create drawer prefilled with Service plus the calculated A/B/C
type. No maintenance schedule or baseline is written when the Job is created.

Equipment names and **Configure** now open the canonical Equipment drawer inside `/servicing`
instead of navigating to `/equipment`. The drawer retains Details, Maintenance and focused Job
History loading plus its ordinary save, delete and create-Job actions while the register's tab,
search and scroll state remain mounted underneath.

Servicing now launches that drawer directly on Maintenance. The established Service Operations
administrator identity receives an expanded Maintenance width in preparation for a private,
read-only GreenTree evidence panel. The panel does not yet make an API request: its response fields,
matching rule and safe projection remain pending review of a representative GreenTree payload.

The register also has a dedicated **Setup Required** queue for Active Servicing Equipment whose
maintenance configuration cannot yet produce a next service. This separates setup work from the
general Active Servicing list while retaining the in-page Configure workflow.

Configured rows now expose independent Hours and Date status indicators for their next service.
Each threshold is green while current, yellow within 50 hours or 30 days, red when due/overdue and
neutral when unavailable; overall queue placement continues to use whichever configured limit
becomes due first.

Servicing now includes a read-only 52-week workload view that shares its rolling-week chart,
regional filters, load bands and current-week default with the WOF planner. It plots one
forecast-adjusted next Service for each Active Servicing machine and shows A/B/C level, due hours,
remaining hours and deferral context in the selected-week detail.

Historical baseline entry now reads and writes the stored A, B and C dates and hours independently.
Cumulative service satisfaction remains a read-time maintenance calculation and no longer rewrites
the direct per-level baseline evidence entered by a user.

This application change is not deployed. The live Dataverse classification/API metadata described
below is compatible, but route acceptance and real-account performance against the complete
Equipment register remain release gates.

## Historical processed-card completion reconciliation — live, 1 December 2026

The authoritative Job Card store now contains 266 cards explicitly marked **Processed in
GreenTree**. A guarded production reconciliation compared every linked card lifecycle with the
current Dataverse Job and technician-assignment roster. It required every latest required card to
be explicitly processed, every submitted meter to be applied or superseded, every expected return
to be received or withdrawn, and the Job to be in With Technician or Completion Review.

Exact ETag-bound plan `c70dc4dba413c1f76cc3ceb4714f37d1725fbaf4ff4e41e43981bcb5af08c504`
changed 223 eligible Jobs to Complete and stamped each Job's Completed Date from the latest saved
office outcome. All 223 writes were re-read and verified. Twelve qualifying Jobs were already
Complete; the independent post-apply audit therefore reports 235 Complete, zero remaining eligible
and no verification mismatch. A rollback snapshot is retained locally at
`.tmp/job-card-completion-backfill-2026-12-01.json`.

The reconciliation deliberately left 11 Jobs with unsettled meter evidence, eight processed-card
Jobs still in Staging, three Jobs whose current technician roster does not match the returned cards,
and 108 Jobs that do not yet have every current card processed. These are exception/work-in-progress
groups, not failed writes. The 11 meter-held records include the eight missing Equipment bindings,
the two missing Job bindings and Job 147863; no relationship or status was guessed.

## Maintenance profile interval matrix and reviewed fleet configuration — live data, 1 December 2026

The shared maintenance resolver now uses programme-specific hour and calendar rules. ICE Standard
uses A 250 hours/6 months, B 1,000 hours/24 months and C 2,000 hours/48 months. Electric Standard
uses A 500 hours/6 months and C 2,000 hours/24 months. High Usage halves the calendar timeframe;
Low Usage doubles it; neither changes hour thresholds. Saving maintenance setup also reconciles
active Equipment Service Plan interval hours and baseline-derived next-due values. No new Dataverse
metadata is required because the existing programme/profile Choices and plan fields support the
matrix. The earlier of the hour threshold forecast or calendar limit is due, so usage can bring work
forward but cannot extend it beyond the profile timeframe. Local maintenance tests and the
production build pass; the application change still requires deployment.

The reviewed Make + Model classification has been applied to live active Equipment. Exact plan
`48c27c6e2499f2140c801e50c985eb6d0c5b498a0ef787ab033c3764956dbaa7` matched all 5,040 reviewed
machines with no group-count drift: 2,505 Electric and 2,535 ICE. The 387 machines in unclassified
groups were deliberately untouched. Existing valid profiles were preserved, producing 28 High
Usage, 4,980 Standard and 32 Low Usage machines.

The guarded run updated 4,896 Equipment rows, updated 597 existing plans, created 12,239 missing
plans and removed six redundant duplicate plan rows after retaining the canonical rows and their
available history. A rollback snapshot was written to
`.tmp/equipment-maintenance-configuration-rollback-2026-12-01.json` before the first change. A full
post-write Dataverse re-read reports zero remaining Equipment updates, plan updates, missing plans,
duplicates or exceptions. The current zero-write plan and per-machine audit are retained under
`reports/equipment-maintenance-configuration-*2026-12-01.*`.

## Job classification and servicing completion — 30 November 2026

The live Dataverse Job Type Choice now contains the ordinary Job Book categories **Service**
`122830001`, **Breakdown** `122830000`, **Transport** `122830005`, **Workshop/Prep** `122830002`
and **Other** `122830006`. Existing specialist **WOF** and **Site Check** values remain protected.
The Service Type Choice is now correctly mapped as A `122830000`, B `122830001`, C `122830002`,
None `122830003` and Checkover `122830004`; the previous client mapping was offset from the live
values and has been corrected.

Signed unified workflow assembly `1.0.31.0` is deployed with SHA-256
`e1a9fe24d281869b538112ebab73bf9336e9f09b128c7c3e5524fe2906e87631`. The existing
`gr_RegisterJobBookJob` API has temporarily optional integer `JobType` and optional integer
`ServiceType`; the plug-in and restricted child guard validate classification when supplied. The
new client requires Job Type, while the optional API bridge preserves the still-deployed legacy V2
client without inventing a classification. Dataverse treats request-parameter optionality as
immutable, so the exact `JobType` metadata row was replaced with owner approval and verified.
Verification preserved all 29 enabled workflow steps, secure configuration, two
Office Admin and seven Job Book Admin assignments. No role, assignment, business row, seed or
feature flag was changed.

Local application source now makes Job Type required in both Job Book and Service Operations create
drawers. Selecting Service places required Checkover/A/B/C Service Type directly beside Job Type;
neither drawer loads or displays the Current Maintenance Schedule. The client/backend application
build still requires its normal deployment and named-role acceptance before this UI is live.

Service completion no longer writes manual Equipment Service Plan baselines. Completed Service Jobs
with A/B/C type, completion date and hours are the primary maintenance history; Checkover records
usage but does not satisfy A/B/C. Saved historical baselines remain fallback evidence only. In the
8 December V3 release,
when every current required Job Card is submitted and office-processed, the terminal processor
selects the latest dated submitted reading, rejects same-day conflicts and changed Equipment, and
advances Job completion plus the Equipment current-meter snapshot in one ETag-protected change set.
A newer Equipment snapshot is retained. A classified A/B/C Service Job then becomes maintenance
history through the existing resolver without writing plan baselines. This terminal completion path
is independent of the optional early Job-only meter writer described below.

## Optional early Job Card meter processing — local validation, 30 November 2026

This older optional path treats **Mark complete** as an early meter-processing event. When a submitted
Job Card contains hours and a valid submitted reading date, the backend saves that immutable
evidence and the verified processing administrator, then conditionally writes only
`gr_hourmeter`, `gr_hourmeterrecordeddate`, `gr_hourmeterreadingtype = Actual` and
`gr_hourmeterapprovalreference` to the still-open linked Job. There is no second office confirmation,
editable replacement value or exception form. The meter writer itself changes no Equipment,
operational Job status, service plan or WOF state. The separate review coordinator may advance the
Job to Complete only after every current required card is processed and submitted meter work is
settled.

Production Dataverse metadata now contains all three supporting columns: the existing reading-type
Choice and recorded-date Date Only columns were verified, and the missing optional
`gr_hourmeterapprovalreference` String(100) column was provisioned, published and reverified in
`ServiceOperationsNew`. No business row was created or updated. The affected role, workflow and Job
Card suites pass 93 tests; focused lint, the complete `npm test` run and production build pass.

This optional early-write capability is **not active yet**. The dedicated meter-writer application user, least-privilege
role assignment, secure guard tuple, protected server credentials, compatible backend/client
deployment, both default-off feature flags and controlled allowed/denied live acceptance remain
required. It is not required for terminal all-cards completion.

The historical yellow-cliff meter backfill completed on 30 November 2026. Exact plan
`782a9721b838925463efd3134f8bb435bcdb1503ae30edbef69977cd71325806`
selected the latest processed card for each linked Job, used 207 explicit reading dates and 38
approved submission-date fallbacks, included 12 operationally Complete Jobs, and wrote and verified
245 Job/Azure pairs with zero failures. Three older duplicate cards were deliberately not applied.
The rollback snapshot is retained in the protected local `output` directory.

Ten records remain for manual reconciliation. Eight real Jobs exist but neither the historical card
nor current Job has an Equipment binding: 147930, 147323, 147365, 148318, 148169, 147447, 147561 and
148151. Two saved card bindings point to Jobs that no longer exist and have no current Job-number
match: TEST1 and 147174. No guess was made for these records.

Job Card review admission is aligned across the client and server. **Full Access**, **Service
Coordinator**, and **Office Admin / Job Card Admin** can open private review evidence and process a
card. The server validates the caller's direct or team-derived Dataverse membership in `System
Administrator`, `Service Operations`, or `Service Operations - Office Admin`; Job Book Admin, Job
Book Only, disabled users and unrecognised roles are denied. The former named-email reviewer
allowlist is no longer part of the authorization contract.

The read-only live Dataverse audit on 30 November resolved all 13 intended users with zero admission
exceptions: George is Full Access; Bruce, Andy and Pubudu are Service Coordinators; Jess and Nargiza
are Office Admins; Martin, Lance, Ranjani, Ashneel, Kaizer, Paul and James are Job Book Admins. The
audit changed no assignments or business data.
The exact nested Web API expansion used by the backend was also exercised read-only against the live
environment for George and returned his enabled user plus `System Administrator` membership.

## GreenTree reopening — V3 release, 30 November 2026

The status-aware poller and dedicated GreenTree writer guard now agree on the narrow factual
`Closed` to `Open` transition. `Finalised` remains terminal; inactive and Void records, mixed
payloads, other identities and unrelated fields remain denied. The update changes only the
GreenTree entry/status/check timestamp fields, so it does not change operational Job status,
assignments, technician evidence or completion side effects. A reopened Job becomes eligible for
the existing worklists that exclude `closed` and `finalised` GreenTree states.

The poller/API suite, all 245 restricted-access policy tests, the complete application test suite
and the production build pass. Signed assembly `1.0.28.0` was deployed with SHA-256
`0e0f2293894f1ce7011b2a726090a24cbc3c5e1ec3a3ae1c85be1efb50c00e25`; post-deployment
verification preserved the secure writer configuration, all 29 enabled workflow steps, two Office
Admin and seven Job Book Admin assignments. Controlled live `Closed` to `Open` acceptance remains.

## Restricted Office Admin dispatch incident — 23 November 2026

Nargiza's real Office Admin acceptance reproduced a `400` from
`gr_QueueInitialJobDispatch` before any Email Dispatch row committed. Read-only checks verified her
sole intended Dataverse workflow role and all reviewed Email Dispatch/Job relationship privileges.
Temporary exception-only tracing then identified the exact denial: Dataverse enriched the guarded
Email Dispatch Create Target with platform-owned identity, timestamp, owner/state and organization
fields, while live assembly `1.0.26.0` required an exact nine-business-field count. Tracing was
returned to Off immediately after the redacted diagnosis.

Assembly `1.0.27.0` now accepts the existing bounded platform-managed field allowlist while
preserving the exact transactional parent, retained request, Job, assigned recipient, message and
fingerprint checks and continuing to reject extra business fields/direct creates. The signed
assembly-only correction was deployed on 23 November with SHA-256
`e2af3fe2ab8cf1e138d03ca8e6de4a3a963ebad74533d577a2bc95d3daf7e2d1`. Independent verification
matched the live version/hash, all 29 enabled guards and the unchanged two Office Admin/seven Job
Book Admin assignments; Nargiza still has only Office Admin and tracing is Off. Nargiza's fresh
named-user send then queued and delivered successfully, closing the initial-dispatch acceptance
failure. The live V2 client still attempted a separate direct `gr_status` PATCH after delivery; the
restricted guard correctly rejected it, leaving the Job in Staging and a `400` in the console.

The shared assembly and V3 client remove that direct Office Admin PATCH. After the Email Dispatch row records
`gr_emailsent = true`, the client replays the exact retained `gr_QueueInitialJobDispatch` request.
The transactional plug-in then changes only Staging/legacy Unconfirmed to With Technician, while
preserving later operational, inactive and Void states. Direct status writes remain denied. The
signed assembly is live and reverified; the V2 client remains unchanged, so V2 deployment and fresh
named-user acceptance remain separately approval-gated.

## Hosted environment designation — 5 November 2026

[`https://kind-wave-0cdea2200.2.azurestaticapps.net/job-book`](https://kind-wave-0cdea2200.2.azurestaticapps.net/job-book)
is the user-facing **V2 Live** Job Book. The V2 deployment workflow labels its artifact `V2 Live`
and the staff documentation directs users to kind-wave.

[`https://yellow-cliff-068680700.7.azurestaticapps.net/`](https://yellow-cliff-068680700.7.azurestaticapps.net/)
is the **V3 Dev** frontend for ongoing development and acceptance. It is not an isolated data sandbox:
it retains production-connected configuration and hosts the authoritative shared Job Card API,
private storage and review lifecycle used by V2 Live. Existing technician links therefore continue
to depend on yellow-cliff, and backend changes there remain production changes even though its
frontend is labelled Dev.

## Richard Job Card access release — 27 November 2026

Richard (`richardc@liftrucks.co.nz`) is live in the client-and-server enforced online Job Card
recipient allowlist on both hosted applications. The authoritative yellow-cliff backend was deployed
first from V3 commit `f422394` by GitHub Actions run `45937001025`; V2 Live commit `a94ddb8` then
completed successfully in run `45937454265`.

Post-deployment checks returned `200` from both hosted applications, matched the `V3 Dev · f422394`
and `V2 Live · a94ddb8` release labels, found Richard's address in both deployed client bundles and
received the expected safe `404` response for an invalid anonymous Job Card token. This release
changed no Dataverse schema, roles, assignments, feature flags or hosted settings.

## Digital Job Card release — 25 November 2026

The optional Customer PO field and Anthony (`anthonyc@liftrucks.co.nz`) recipient access are live on
both hosted clients. The authoritative yellow-cliff backend was deployed from behavior commit
`099c68b` by GitHub Actions run `45465280063` before V2 Live commit `2b3e326` completed in run
`45465736451`. This ordering prevents V2 from displaying a field that an older shared backend would
discard. The Customer PO is server-validated, stored with immutable submitted evidence, shown in
office review and written into the existing **ORDER No.** PDF field; older submissions retain the
dispatch order-number fallback.

Post-deployment checks returned `200` from both hosted applications, matched the `V3 Dev · 099c68b`
and `V2 Live · 2b3e326` release labels, and found the Customer PO form code in both deployed portal
bundles. The shared Job Card API remained reachable and rejected an invalid anonymous token with the
expected safe `404` response. This release changed no Dataverse schema, roles, assignments, feature
flags or hosted settings.

## Restricted Site creation incident — 22 October 2026

Nargiza's real Office Admin acceptance exposed a V2 Site-create denial after the Customer had already
been saved. The shared create request and restricted server guard did not account for the Site
table's `gr_inductionrequired = false` create default. Release `1.0.26.0` now sends that
safe default explicitly and permits it only when it is the Boolean value `false`; restricted users
still cannot configure induction requirements, edit existing Site master data or gain any broader
write access through this path. Focused client, deployment-contract and all 240 offline
restricted-access policy tests pass.

The signed guard `1.0.26.0` is live in production with SHA-256
`50e59edf1dc3d2a92fa9d6c36b58f8194c61c186a3a7a4ceaf500cbcfaee6a85`; its assembly-only
deployment changed no Dataverse role, assignment, schema, business record, step or feature flag.
The corresponding V2 client change is delivered by the V2 deployment branch. Nargiza's retry and
denied-action acceptance remain required.

## Private Workshop Assistant — private pilot, 21 October 2026

The first Workshop Assistant slice is implemented and passes a signed-in localhost acceptance. It
is fail-closed behind separate browser and server feature flags and is restricted on both sides to
George's existing Full Access account (`georger@liftrucks.co.nz`). The assistant is lazy-loaded, so
other users do not receive its application bundle when they are not the owner.

The pilot supports typed questions and hold-to-talk voice through Azure OpenAI Realtime WebRTC. A
server function validates George's delegated Dataverse identity before issuing a short-lived Azure
OpenAI client secret; the permanent Azure key remains server-only. The model can call four bounded,
read-only tools to search Equipment and Jobs or retrieve their operational context. It cannot create
or update workshop tasks, transport requests, Jobs, Equipment or any other Dataverse record. Returned
records are shown as sources in the drawer, and the session instructions treat retrieved business
data as untrusted content rather than instructions.

Rental fleet identifiers use the company `FN` convention. Voice transcription is prompted with
examples such as `FN1000` and `FN2000`; confident `F N`, `eff en`, `ef en` and spaced `FN` variants
are shown and searched in canonical `FN`-plus-digits form. The Equipment tool repeats this
normalization independently, so a phonetic transcript does not become a failed literal search.

The dedicated East US 2 Azure OpenAI resource, quota-compatible Realtime mini and transcription
deployments, and server-only V3 settings are provisioned. A signed-in George-only localhost session
opened the drawer, created a short-lived session and returned a successful harmless response. The
production build, focused lint, all existing regression suites and the 180-test Job Book suite pass.
The normal parallel Job Book command can encounter a Windows Vite-cache file lock in this workspace;
the same suite passes with serial test execution.

Commit `d306f31` deployed the enabled private client to V3 at `2026-10-21T07:58:05Z`. Signed-in live
acceptance displayed the launcher only for George, opened the read-only drawer, returned a Realtime
response and completed an Equipment `4582` lookup with a safe no-match result. No Dataverse record
was created or changed. See the [Workshop Assistant architecture](docs/architecture/workshop-assistant.md)
and `TODO.md`.

## V3 managed Service Coordination worklist — V3 Dev, 21 October 2026

Local branch `v3-deployment` now separates the complete Auckland Job Book from the smaller
coordinator-managed worklist. Job Book creation explicitly starts unmanaged; Service Coordination
creation starts managed. Full Access and Service Coordinator profiles can add a numbered Job Book
Job to Service Coordination and can stop managing it without deleting the Job, number, status,
assignments, schedules or history. Job Book Admin and Office Admin profiles cannot change this
membership. Personal watchlist reads and additions require the Job to remain explicitly managed.

Signed assembly `1.0.24.0` and coordinator-only `gr_UnmanageJobBookJob` are deployed and verified.
The package retains public-key token `0edea2881bb8578c` and SHA-256
`e1f173c0426f79d8ae700c13aacb31614b75040006fb44100444c4fb65eb257b`. The scoped deployment changed
only the assembly and six reviewed Custom APIs; it changed no roles, assignments, steps, business
records, seeds or migration state. All 29 existing workflow steps and the current two Office Admin
and seven Job Book Admin direct Dataverse assignments were independently reverified.

The managed-worklist baseline V3 commit `0ac63fb` was deployed successfully by GitHub Actions run `39550927453` to
`yellow-cliff-068680700.7.azurestaticapps.net`. Root and `/jobs` return the V3 application without a
V2 redirect. The Service Coordination backend is enabled; its anonymous request returns `401`, and
George's delegated smoke check resolves to Auckland. The personal watch endpoint returned zero rows
and zero invalid managed/terminal rows before migration. V2 remains live at kind-wave and continues
using the authoritative Job Card backend preserved on yellow-cliff.

With separate explicit approval, the 15 GreenTree and TimeCloud operational settings were copied
from V2 to V3 without changing V2 or replacing any of yellow-cliff's 25 existing settings. All 15
destination values were verified against their source without printing them. A read-only production
smoke returned 200 from GreenTree, TimeCloud authentication and TimeCloud search. TimeCloud is in
production mode with Job creation enabled; no Job or TimeCloud record was created or changed during
verification.

Live Full Access UI acceptance then passed on V3 without a write: the 254 managed Jobs loaded,
Auckland Home branch, All branches and the empty personal watchlist were selectable, the create
drawer opened and cancelled, and Job Book membership controls were visible. A fresh read-only audit
verified all 13 enabled named users have the intended app role and matching Dataverse workflow role
without broader overlapping workflow access. The isolated restricted-role walkthrough confirmed
Office Admin and Job Book Admin cannot open Service Coordination, Job Book Admin has no dispatch or
membership controls, and Service Coordinator has both add-to-management and stop-managing controls.
The focused access/workflow/Job Book suites passed 289 tests.

Real-account restricted-user UI acceptance remains open. The owner approved the seven exact
single-user plans for Jess, Nargiza, Martin, Lance, Ranjani, Ashneel and Kaizer. Each plan changed
only the Dataverse home branch to Auckland (`122830000`), and the automatic live verification
reported one verified row, zero mismatches and `onboardingComplete: true` for every user. Home
branch is an initial worklist/new-Service-Coordination-Job default, not a visibility boundary; the
All branches view remains available to participating Service Coordinators. The remaining release
gate is named Service Coordinator, Job Book Admin and Office Admin sign-in acceptance.

A fresh read-only production snapshot at `2026-10-21T05:12:10Z` found 1,396 Jobs. The owner
explicitly approved plan hash
`7cff8625c2dd0806d05d7bd97c418b9b759dbe9cdd8775fdfabc3d53ab4352ec`: 254 active historical Jobs
to managed Auckland (204 already Auckland and 50 branchless), 1,142 GreenTree-closed Jobs excluded,
and zero exceptions. The checkpoint audit recorded 207 updates, three already-applied rows and 44
conditional PATCH races from the same exact plan/target. A fresh authoritative snapshot at
`2026-10-21T05:18:23Z` verified all 254 active rows as managed Auckland, all 1,142 excluded rows
unchanged at their original state and ETag, and zero mismatches or missing rows. The authenticated
personal-watch endpoint returned 200 with no invalid managed/terminal rows. See the
[V3 managed-worklist release plan](docs/features/SERVICE_COORDINATION_V3_MANAGED_WORKLIST.md).

## V2 release scope — 11 October 2026

Owner requested commit/push and V2 deployment. This release includes the review popout, official
Job Card PDF/photo ZIP, compact office workflow, clipboard fix, shared-search/state fixes and
documentation audit. The authoritative yellow-cliff Job Card backend and Dataverse packages are
not deployed by the V2 frontend workflow.

V2 keeps the existing compatibility bridge to yellow-cliff's authoritative Job Card backend.
Recovery controls (office corrections, Resume entry,
technician-return checks) require `officeRecoveryAvailable: true` from the authoritative backend.
Meter-date entry requires `meterRecordedDateAvailable: true`; an old backend must not silently
discard a displayed field. Without these capabilities, established filing/follow-up and downloads
remain available. Meter approval and cursor flags are explicitly false in the V2 build.
Server-only recovery, GT reconciliation changes and the new meter guard are committed but are
not made live on the authoritative shared service by a V2-only push. Broader release gates remain.

## Release position

**Auckland is cut over to V2 for a controlled Job Book Admin and Office Admin acceptance test.**
The production assembly, role grants and number guards are live and verified. Broad staff rollout
still waits for the two named-role tests below; a successful deployment is not authorization proof.

Read the [application audit](docs/reviews/2026-10-10-application-audit.md) for evidence,
feature readiness, refactor opportunities and test results.
[Release readiness](RELEASE_READINESS.md) is the acceptance checklist;
[TODO](TODO.md) is the prioritised backlog.

## Active follow-up

The [Job Card implementation report](docs/reviews/2026-10-10-job-card-implementation.md) records
local automatic office-processed meter syncing, corrections/Resume, expired-return visibility,
authoritative technician-return checks and retry/paging recovery. The meter schema is provisioned,
but meter and cursor features remain gated off; no permission or deployment changes occurred.
Real-account acceptance, queue indexes and
automation monitoring remain outstanding. **The personal-account technician app is parked at the
owner's request**; existing emailed links and the limited pilot remain.

The original 10 October test/lint and `1.0.1.0` deployment snapshot is superseded by the Auckland
cutover evidence below. Automatic meter processing and continuation remain independently gated; deploying the
unified workflow does not activate those features. See the
[meter-writer rollout checklist](docs/job-card-meter-writer-rollout.md).

## Source and configuration

- Office UI: React/TypeScript, MSAL delegated Dataverse access, lazy feature routes.
- V2 workflow builds application-role enforcement and unified Job registration/workflow enabled.
  Separate regional-book/allocation flags are false.
- V2 Job Card requests retain the compatibility setting
  `VITE_JOB_CARD_SHARED_BACKEND=v1-production`; the destination is the preserved authoritative
  Job Card API/storage now hosted alongside V3 on yellow-cliff. Existing technician links remain
  dependencies even though the yellow-cliff frontend is no longer V1.
- Both V2 and V3 workflows configure the Equipment realtime API. The Service Coordination
  branch/watch path has separate bounded refresh behavior; real two-browser acceptance remains the
  evidence gate for cross-user freshness.
- External supplier and hour-meter classification switches are not enabled by the V2 workflow.
  Source/schema presence does not mean those workflows are ready for activation.
- Customer/Site operational relationships remain separate from GreenTree account references.
  GreenTree account data must not replace operational Customer, Site or Equipment relationships.
- Customer and Equipment filters use shared/bounded searchable selection. The Equipment
  full projection still loads broadly; bounded dropdown results do not prove bounded page loading.

See [deployment](docs/architecture/deployment.md), [routing](docs/architecture/routing.md),
[security](docs/architecture/security.md) and [data loading](docs/architecture/data-loading-and-synchronization.md).

## Auckland production cutover — 20 October 2026

- George confirmed the Auckland spreadsheet allocator was frozen and explicitly approved deployment.
- The final pre-cutover audit found 1,316 numbered Jobs, Auckland maximum `147474`, active Job and
  Auckland-ledger uniqueness keys, and `147475` available at that time as the next permanent number.
- Signed assembly `ServiceOperations.UnifiedJobWorkflow` `1.0.19.0` was deployed with public-key token
  `0edea2881bb8578c` and SHA-256
  `1033a8c660c29e7dcba59cb0e42517447cee6846852eb0f7cc244b02f3852a04`.
- The reviewed Office Admin role drift was reconciled. Production verification preserved two Office
  Admin and seven Job Book Admin direct assignments and the approved TimeCloud/GreenTree writer
  extensions in the shared restricted-access configuration.
- All 14 restricted-access guards and all 15 number-invariant guards are enabled. An independent
  all-scope verification passed with 29 enabled workflow steps.
- The post-cutover number audit still reported maximum `147474`; deployment did not create a Job or
  consume `147475`.

The remaining release action is controlled live acceptance with George's Job Book Admin and Office
Admin test accounts. The seeded first number `147475` has already been consumed by normal production
use; the guarded allocator, not this dated cutover maximum, is authoritative for the next number.
Use a real or deliberately retained/voided acceptance Job, never delete or reseed it. A protected
off-PC signing-key recovery copy and proof build also remain operational recovery work before
unattended broad use.

## Current blockers

| Finding | Required action |
| --- | --- |
| A01: restricted save/dispatch policy mismatch | Align mechanic/supplier and Equipment payloads with reviewed server operations; prove allowed and denied writes |
| A02: mechanic selection allocated at registration | Resolved in deployed 1.0.19; confirm Staging behavior with the restricted test accounts |
| A03: GreenTree closure bypasses operational completion | Preserve Completion Review until required operational evidence is present |
| A04/A05: reconciliation permissions, partial failures and bounded-queue starvation | Prove scheduled identity/store, observe per-record outcomes, add continuation/retry handling |
| A06: unified coordination worklist can stay stale | Connect scoped worklist to invalidation and test independent browsers |
| A07: unfinished Customer Info editing | Hide nonpersistent editing; keep working Site settings/inline creation/Equipment transfer |
| Manifest/CI evidence | Local tests/lint repaired; reconcile manifest/client flags and enforce CI checks before rollout |

Finding IDs refer to the [audit](docs/reviews/2026-10-10-application-audit.md).

## Owner decisions recorded on 10 October

1. A GreenTree-closed Job without required completion hours/WOF or equivalent evidence stays
   in **Completion Review**. The local GT reconciliation safeguard now does this, without advancing
   service/WOF history. Deployment and historical-state reconciliation remain outstanding.
2. Hide unfinished Customer Info editing until proper persistence exists. Current code still
   exposes local draft fields; implementation is outstanding.

These are product decisions. The original documentation audit did not implement them; the later
Job Card work implements the local GT safeguard only. New hour-meter evidence requires office
approval, corrections are recorded by office staff, and the personal-account technician app is parked.

## Owner decisions recorded on 19 October

1. Service Coordination will present the existing Unallocated and Allocated lifecycle values as
   **Staging** and **With Technician**. Assignment alone remains a planning fact; confirmed Job Card
   dispatch is the lifecycle transition. Office attention/follow-up, not an inaccurate status, keeps
   Jobs on the coordinator's working list. The existing numeric Choice values remain stable, but the
   matching global Dataverse labels and historical rows need a controlled metadata/migration release;
   see the [Job Status lifecycle migration plan](docs/job-status-lifecycle-migration.md).
2. This earlier decision is superseded for Service Jobs: Service Type is now required at Job
   creation, completed Job hours provide maintenance evidence, and no Service Plan baseline write is
   required. Local office processing changes the Job to Complete after every current card is
   processed and its latest dated meter evidence passes the atomic Job/Equipment checks. The manual WOF path remains until its type-specific evidence
   and atomic side effects are replaced safely. See
   [Jobs architecture](docs/architecture/jobs.md#reviewed-job-card-completion).
3. Service Coordination needs a shared Branch work queue plus a private user watchlist. Auckland's
   two coordinators share Auckland Jobs but may watch different Jobs; Christchurch defaults to its
   own Jobs. This requires an authoritative operating branch on Job and System User plus a separate
   user-owned Job Watch record. Shared Office Attention is not a personal watch. Whether branch
   filtering is also a Dataverse security boundary remains a release decision; see
   [Job Branch Scope and Personal Watchlist](docs/job-branch-and-personal-watchlist.md).
4. Unconfirmed is no longer a distinct lifecycle state or tab; it is the same operational meaning
   as Staging. Source now hides the option and compatibility-maps historical `122830005` rows and
   saved preferences to Staging without hiding or disabling them. Phase 3 now includes a read-only,
   offline-testable Inspect/Plan tool for the deterministic `122830005` → `122830001` retirement.
   Live inspection found 25 legacy rows, all with row versions, and produced a deterministic
   zero-exception Plan. It has not been applied. The option must remain until an approved Apply and
   zero-reference verification complete.

The ordered source, schema, migration, deployment, acceptance and rollback work for these decisions
is now tracked in the
[Service Coordination workflow implementation plan](docs/features/SERVICE_COORDINATION_WORKFLOW_IMPLEMENTATION_PLAN.md).
Phases 0–7 are complete in source. Phase 3 metadata was provisioned and post-verified: the shared
Branch Choice, nullable Job/System User fields and user-owned Job Watch table exist, its alternate
key is Active, and the Service Operations role has user-depth watch CRUD/Append privileges without
Assign/Share. Registration and ordinary WOF creation stay in Staging regardless of assignment;
confirmed delivery owns the transition to With Technician, with a status-only retry after delivery
failures.

The branch/watch API, authoritative bounded Job Card progress summary, branch-scoped queue,
private watchlist UI and Job Book branch stamping are deployed in V2. Evidence-based status and
branch migration has deterministic hashed Plans, checkpointed ETag
Apply/Verify and conditional rollback with simulation coverage. On 20 October 2026 the approved
Auckland historical migration was applied and verified for 1,320 Jobs. Forty-one unclassified Jobs
were exported to CSV for later review and intentionally left unchanged. The Auckland registration
backend and number guards were deployed at cutover; named restricted-user acceptance remains.

Andy Lee's verified home/default branch is Christchurch. George Robson, Bruce Frost, Pubudu,
Jessamyn, Nargiza, Martin, Lance, Ranjani, Ashneel, Kaizer, Paul and James use Auckland. Home branch
controls the initial worklist and new-Service-Coordination-Job default, while participating Service
Coordinators may switch to All branches. Regional Job Book creation uses the explicitly selected
regional book. This is operational filtering, not Dataverse row-level isolation. The latest seven
single-user plans each verified one user with zero mismatches, completing the reviewed 13-user
mapping. The onboarding
manifest now makes an explicit reviewed home branch mandatory for every new user; the single-user
setup command requires an exact Plan hash and automatically verifies Apply before the assignment is
considered complete. It never defaults a missing branch to Auckland.

The Service Coordination worklist now implements Home branch, All branches and My watchlist as
distinct persisted views. Home branch applies the Dataverse branch filter; All branches omits that
filter; new Jobs still default to the signed-in user's configured home branch.
The initial delivery uses operational branch filtering; Dataverse branch
security isolation and automatic Job completion remain deferred phases.

## Initial audit validation snapshot

The counts below describe the initial audit, not today's latest result. The three contract failures
and six lint findings are now resolved; see the [later Job Card checks](docs/reviews/2026-10-10-job-card-implementation.md#verification).

- Production build: passed.
- Complete Node test run: **835 passed / 3 failed / 838 total**.
- Offline restricted-access C# tests: **64 passed**; registration C# tests: **47 passed**.
- ESLint: **6 errors**.
- Named-user, cross-browser, application-identity and deployed-auth smoke: not performed in this audit.

Historical detailed progress remains in Git, for example `git show f73f3d6:CURRENT_STATE.md`.
Use dated history for provenance, not as a competing description of current behavior.
