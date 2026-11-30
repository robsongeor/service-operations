# Current application state

Reviewed 5 November 2026 against V2 Live and the production-connected V3 Dev environment.
This page is a current summary, not a release history or blanket live-cloud certification.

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

Shared assembly `1.0.28.0` and the V3 client remove that direct Office Admin PATCH. After the Email Dispatch row records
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
local office-approved meter syncing, corrections/Resume, expired-return visibility, authoritative
technician-return checks and retry/paging recovery. New meter and cursor features remain gated off;
no schema, permission or deployment changes occurred. Real-account acceptance, queue indexes and
automation monitoring remain outstanding. **The personal-account technician app is parked at the
owner's request**; existing emailed links and the limited pilot remain.

The original 10 October test/lint and `1.0.1.0` deployment snapshot is superseded by the Auckland
cutover evidence below. Meter approval and continuation remain independently gated; deploying the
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
2. Service and WOF completion evidence will eventually move into type-specific technician Job Cards.
   The current manual completion dialogs remain until those cards and an atomic processor replace
   them safely. Automatic Completion Review → Complete processing is on hold and GreenTree closure
   must not bypass required evidence or Service/WOF side effects. The target contract and retirement
   gates are documented in
   [Jobs architecture](docs/architecture/jobs.md#deferred-type-specific-job-card-completion).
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
