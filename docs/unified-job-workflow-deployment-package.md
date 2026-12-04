# Unified Job workflow — deployment package review

Recorded deployment: restricted-access package completed 9 October 2026 and was superseded by the
verified `1.0.24.0` package on 21 October. V2/V3 build unified registration/workflow enabled; all 35
workflow steps are enabled. Historical status reconciliation, other regional cutovers and optional
Job Card progress/meter features retain independent gates.

## Shared restricted Equipment guard update — 4 December 2026

- Deployed signed `ServiceOperations.UnifiedJobWorkflow` `1.0.33.0`, public-key token
  `0edea2881bb8578c`, SHA-256
  `c01ec7e9b0de3a8bcd9e1dec0ddf25d75c3dc04ecbd2b23a95f442d251fa94d6`.
- The reported WOF/REGO failure originated on V2 Live build `18c9ec9`. Inspection of that deployed
  bundle confirmed its restricted editor sends only changed Equipment fields, and live Dataverse
  metadata confirmed there is exactly one synchronous Equipment Update guard. The shared guard
  update applies to both V2 and V3; a fresh named-user V2 retry remains the final acceptance check.
- Version `1.0.33.0` retains the five WOF/REGO fields introduced in `1.0.32.0` and adds the bounded
  servicing-participation field used by the newer complete Equipment drawer payload. It does not
  broaden access to maintenance configuration, ownership, state, historical readings or deletion.
- The restricted-access suite now covers the complete Equipment drawer payload—master details,
  Site, servicing status, registration number, compliance status, WOF-required, current WOF expiry
  and REGO expiry—for both Office Admin and Job Book Admin. All 263 restricted-access tests, the
  legacy V2 registration suite, the V3 registration client suite and the signed four-type build pass.
- Package: `.tmp/unified-job-workflow-1.0.33-equipment-drawer-access`.
- Deployed through scoped `UpdateAssembly` only. Independent read-only verification matched the
  exact binary, 35 enabled registrations, one shared secure configuration, Jess and Nargiza as the
  two enabled direct Office Admin users, no Office Admin team assignment, and tracing Off. No
  metadata, roles, assignments, registrations, application, feature flags or business records changed.

## WOF/REGO restricted Equipment access — 1 December 2026

- Signed `ServiceOperations.UnifiedJobWorkflow` `1.0.32.0`, public-key token
  `0edea2881bb8578c`, SHA-256
  `a13ba6b33dbf56e2b2047fea55ca7b70ad7179c3cc16253b335a3a58bdcf483e`, adds only
  registration number, compliance status, WOF-required, current WOF expiry and REGO expiry to the
  existing Office Admin / Job Book Admin Equipment update allowlist.
- Last-WOF-completed evidence, maintenance plans/baselines, meters, ownership, state and deletion
  remain denied. All 249 restricted-access tests and the signed four-type build pass.
- Package: `.tmp/unified-job-workflow-1.0.32-wof-rego-access`.
- Deployed through scoped `UpdateAssembly` only. Independent read-only verification matched the
  exact binary, 35 enabled registrations, one shared secure configuration, Jess and Nargiza as the
  two enabled direct Office Admin users, no Office Admin team assignment, and tracing Off. No
  metadata, roles, assignments, registrations, application, feature flags or business records changed.

## Legacy optional-integer compatibility repair — 1 December 2026

- V2 Live `5cbb7c2` and V3 Dev `b7d70fc` were inspected from their deployed public artifacts. Both
  omit `JobType` and `ServiceType` because their Job Book forms predate the new required selector.
- A read-only Dataverse audit verified both request parameters are optional and ruled out the
  reported FN1523 Equipment, Wiri Site, Big Tuff Pallets Customer and Shalvin technician as the
  validation failure.
- Signed `ServiceOperations.UnifiedJobWorkflow` `1.0.31.0`, public-key token
  `0edea2881bb8578c`, SHA-256
  `e1a9fe24d281869b538112ebab73bf9336e9f09b128c7c3e5524fe2906e87631`, normalizes only the invalid
  zero binder default to an omitted optional classification. Valid non-zero classification and
  Service subtype checks remain unchanged.
- All 55 registration tests, 245 restricted-access tests and the signed four-type assembly build
  pass. The package is staged locally at `.tmp/unified-job-workflow-1.0.31-outage`.
- With explicit owner approval, deployed through scoped `UpdateAssembly` only. Independent
  read-only verification matched the live version, token and SHA-256; 29 enabled guards plus six
  enabled API-operation registrations; one shared secure configuration; both optional integer
  request parameters; two Office Admin and seven Job Book Admin assignments; and tracing Off. No
  Custom API metadata, schema, roles, assignments, steps, application, feature flags or business
  records changed.

## Job classification API update — 30 November 2026

- Deployed signed `ServiceOperations.UnifiedJobWorkflow` `1.0.30.0`, public-key token
  `0edea2881bb8578c`, SHA-256
  `89816c596512c0468e1a24d791c8bca814eab345fa5707006e3b8d928e7a2234`.
- Added temporarily optional integer `JobType` and optional integer `ServiceType` request properties
  to the existing `gr_RegisterJobBookJob` Custom API. The new client requires Job Type; the API
  bridge permits omission only for the still-deployed legacy client. Both the registration plug-in
  and restricted child guard validate supplied ordinary types and require Checkover/A/B/C for
  Service.
- Used scoped `UpdateAssemblyAndApis`. Verification preserved secure configuration, all 29 enabled
  workflow steps, two Office Admin assignments and seven Job Book Admin assignments. No role,
  assignment, business row, seed, migration, application deployment or feature flag changed.
- Dataverse treats request-parameter optionality as immutable. With explicit owner approval, only
  the exact `JobType` request-parameter row was deleted and immediately recreated as optional; the
  parent API and every other child remained intact. Final verification passed.
- Package: `%LOCALAPPDATA%\ServiceOperations\Packages\ServiceOperations.UnifiedJobWorkflow-1.0.30-20261130-job-classification-bridge-r1`.

## V3 GreenTree reopening and confirmed-dispatch replay — 30 November 2026

- Deployed and verified signed `ServiceOperations.UnifiedJobWorkflow` `1.0.28.0`, public-key token
  `0edea2881bb8578c`, SHA-256
  `0e0f2293894f1ce7011b2a726090a24cbc3c5e1ec3a3ae1c85be1efb50c00e25`.
- Used `UpdateAssembly` only. No schema, roles, assignments, APIs, steps, migration, seeds, feature
  flags, application code or business records were changed by the Dataverse operation.
- Post-deployment verification preserved the shared writer configuration, all 29 enabled workflow
  steps, two Office Admin and seven Job Book Admin assignments. Controlled GreenTree reopening and
  fresh named-user dispatch acceptance remain separate evidence gates.

## Office Admin initial-dispatch correction — 23 November 2026

- Deployed and verified signed `ServiceOperations.UnifiedJobWorkflow` `1.0.27.0`, public-key token
  `0edea2881bb8578c`, SHA-256
  `e2af3fe2ab8cf1e138d03ca8e6de4a3a963ebad74533d577a2bc95d3daf7e2d1`.
- The restricted Email Dispatch Create child now accepts only the existing bounded platform-managed
  field allowlist alongside every required dispatch business field. Exact Custom API parent,
  retained request, Job, assigned recipient, subject, body and fingerprint checks remain mandatory.
- Used `UpdateAssembly` only. No schema, roles, assignments, APIs, steps, migration, seeds,
  application deployment, feature flags or business records were changed.
- Independent verification matched the live version/hash, preserved secure configuration, all 29
  enabled workflow steps, two Office Admin and seven Job Book Admin assignments. Nargiza retained
  only Office Admin and plug-in tracing was Off. Her fresh named-user send remains required.

## V3 managed-worklist backend deployment — 21 October 2026

- Deployed and verified signed `ServiceOperations.UnifiedJobWorkflow` `1.0.24.0`, public-key token
  `0edea2881bb8578c`, SHA-256
  `e1f173c0426f79d8ae700c13aacb31614b75040006fb44100444c4fb65eb257b`.
- Created and verified coordinator-only `gr_UnmanageJobBookJob` with its exact two request and five
  response properties. The six-API contract now passes production verification.
- Used the scoped `UpdateAssemblyAndApis` operator. No schema, roles, assignments, guard steps,
  business data, seeds, migration or application flags were changed by the Dataverse operation.
- Independently reverified all 29 enabled workflow steps, the preserved server-writer secure
  configuration, and the current two Office Admin and seven Job Book Admin direct assignments.

## Job correction platform-metadata update — 21 October 2026

- Deployed the signed assembly-only rebuild at version `1.0.25.0`, public-key token
  `0edea2881bb8578c`, SHA-256
  `2285b69f253a85bdac8f409786c5d7d8ccf47e767c4fdf76e823016ec146ff7c`.
- Exception-only tracing captured the rejected update shape as `gr_jobid`, `gr_mechanic`,
  `modifiedby`, `modifiedon` and `modifiedonbehalfby`. Tracing was immediately returned to Off.
- Restricted Job corrections now validate those Dataverse-owned update fields using the same
  fail-closed path already used for Equipment corrections; caller identity, timestamps, primary key
  and delegated-update metadata remain checked.
- Used `UpdateAssembly` only. No schema, roles, assignments, APIs, steps, migration, seeds,
  application deployment, feature flags or business records were changed.

## Mechanic-correction guard update — 21 October 2026

- Deployed the signed assembly-only rebuild at version `1.0.24.0`, public-key token
  `0edea2881bb8578c`, SHA-256
  `381dacceb71f67a86172809648014f021774dc21265fde7097e61d0db6ca90db`.
- The restricted Job correction guard now accepts the approved mechanic/other-supplier fields,
  revalidates active assignment-enabled Staff and rejects mixed technician/supplier state.
- Used `UpdateAssembly` only. No schema, roles, assignments, APIs, steps, migration, seeds,
  application deployment, feature flags or business records were changed.
- The subsequent read-only pass reached and verified all 14 enabled restricted-access steps and
  preserved secure configuration. It then reported all 15 number-invariant steps enabled, contrary
  to the AccessOnly verifier's legacy-disabled expectation. The assembly update did not change those
  states; reconcile that existing rollout record separately rather than folding it into this fix.

## V3 managed-worklist backend deployment — 21 October 2026

- Deployed and verified signed `ServiceOperations.UnifiedJobWorkflow` `1.0.24.0`, public-key token
  `0edea2881bb8578c`, SHA-256
  `e1f173c0426f79d8ae700c13aacb31614b75040006fb44100444c4fb65eb257b`.
- Created and verified coordinator-only `gr_UnmanageJobBookJob` with its exact two request and five
  response properties. The six-API contract now passes production verification.
- Used the scoped `UpdateAssemblyAndApis` operator. No schema, roles, assignments, guard steps,
  business data, seeds, migration or application flags were changed by the Dataverse operation.
- Independently reverified all 29 enabled workflow steps, the preserved server-writer secure
  configuration, and the current two Office Admin and seven Job Book Admin direct assignments.

The dry-run sequence below is dated historical planning, not the current build configuration.
Do not reset live flags or rerun provisioning merely to match it. Resolve manifest/test drift and
the client/server policy defects in the [audit](reviews/2026-10-10-application-audit.md), then use
the [release checklist](../RELEASE_READINESS.md) for acceptance.

## Production access-guard deployment — 9 October 2026

- Added and published `gr_job.gr_externalsupplierdetails`; verified all 13 schema columns and the
  Registered `122830004` option on all four regional ledgers.
- Reconciled `gr_RegisterJobBookJob` by adding the optional `ExternalSupplierDetails` request.
- Deployed signed `ServiceOperations.UnifiedJobWorkflow` `1.0.1.0`, public key token
  `0edea2881bb8578c`, SHA-256
  `764da41e5866517c6536343bde1834c7debd1ff8de77abe49fc564870728a505`.
- Enabled and independently verified all 14 restricted-access steps: synchronous PreOperation,
  order 20, caller context, exact secure role map, required pre-images and no filtering attributes.
- Verified the 15 number-invariant steps remain disabled for the V1/manual-numbering overlap.
- Preserved the existing three Office Admin and five Job Book Admin Dataverse assignments. No
  migration, business-record mutation, seed change, app deployment or feature-flag change occurred.

## Dry-run result — 6 October 2026

The offline planner validates one ordered compatible deployment unit:

1. Preflight and export current schema, app assignments, direct/team Dataverse roles and settings.
2. Add 13 nullable columns and Registered `122830004` to four regional ledger Choice definitions.
3. Upload one owner-approved strong-name-signed `ServiceOperations.UnifiedJobWorkflow` `1.0.1.0`
   sandbox assembly containing four plugin types.
4. Create five synchronous global Custom APIs with exact request/response contracts and non-empty
   `ExecutePrivilegeName` values.
5. Register 29 synchronous PreOperation guard steps with no filtering attributes: 15 number-invariant
   steps at order 10 and 14 restricted-access steps at order 20. Every required Update/Delete step
   has its exact `Before` image.
6. Create/reconcile four default-deny access profiles and inject verified Dataverse role IDs through
   secure plugin configuration.
7. Deploy the compatible application while `VITE_UNIFIED_JOB_WORKFLOW_ENABLED=false`.
8. Run controlled allowed/denied tests with all four profiles and all four regional books.
9. Treat feature enablement as a later, separate approval.

The approved live read-only sequence check confirmed all four expected AutoNumber formats and all
four Active unique Job-number keys. Current maximum/provisional next evidence is Auckland
`147173`/`147174`, Waikato `WJ1547`/`WJ1548`, Hastings `HJ12252`/`HJ12253`, and Christchurch
`CJ23858`/`CJ23859`. These are not approved seeds and must be recalculated immediately before cutover.

Machine-readable sources:

- [`deployment-plan.json`](../dataverse/job-registration/deployment-plan.json)
- [`readiness-manifest.json`](../dataverse/job-registration/readiness-manifest.json)
- [`contract.json`](../dataverse/job-registration/contract.json)
- [`unified-workflow-role-policy.json`](../dataverse/access/unified-workflow-role-policy.json)
- [`unified-workflow-assignment-plan.json`](../dataverse/access/unified-workflow-assignment-plan.json)

Render and validate the plan offline:

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts/plan-unified-job-workflow-deployment.ps1 -DetailedSteps
```

## Assembly readiness

`scripts/build-unified-job-workflow-plugin.ps1 -Mode Verify` compiles all four plugin types to a
temporary assembly, verifies the `1.0.1.0` identity and plugin type set, emits assembly/source hashes,
then removes the temporary output. Verification passed.

`-Mode Package` refuses to run without both an existing owner-approved strong-name key and an output
directory. It never creates a key, connects to Dataverse or deploys the result. The deployed package
was produced on 9 October 2026 with assembly version `1.0.1.0`, public key token
`0edea2881bb8578c` and assembly SHA-256
`764da41e5866517c6536343bde1834c7debd1ff8de77abe49fc564870728a505`. Its manifest hash and token
match the DLL, and all four plugin types load with the Dataverse SDK. Earlier `1.0.0.0` packages are
superseded and must not be deployed.
The [signing-key custody policy](unified-job-workflow-signing-key.md) requires the private `.snk` to
remain outside the repository, prevents artifact overwrite, and retains only the public token plus
assembly/source hashes in the package manifest.

## Role and assignment readiness

The agreed thirteen-account roster is present: one Full, three Coordinator, two Office Admin and
seven Job Book Admin users. Existing unrelated assignments are explicitly preserved. On 20 October
2026 Bruce's Coordinator replacement was reverified before his superseded FullAccess assignment was
removed. George is now the only FullAccess user.

Pubudu was the third Office Admin rollout user and live Office Admin pilot. The replacement Office
Admin role was verified and the broader `Service Operations` role was removed with exact before/after
verification on 7 October 2026. The broader role was then temporarily restored, additively, for
permission-gap diagnosis, and the Entra `ServiceOperations.ServiceCoordinator` role was temporarily
assigned for the restricted Service Operations Manager test. Both temporary additions were removed
with exact before/after verification on 7 October 2026; the Office Admin assignments and unrelated
roles were preserved. On 9 October 2026 Pubudu was switched from Office Admin to Job Book Admin in
both Entra and Dataverse; unrelated roles and the legacy JobBookOnly app assignment were preserved.
Later that day, the owner approved returning Pubudu to Office Admin. The Office Admin replacement was
verified before Job Book Admin was removed in both systems; unrelated roles were preserved. The
obsolete JobBookOnly assignment was subsequently removed from Pubudu, Jess and Nargiza after exact
Office Admin replacement verification. On 20 October 2026 the owner briefly returned Pubudu to Job
Book Admin. The replacement was verified before Coordinator was removed in Entra and Dataverse and
the Auckland home branch and unrelated roles were preserved. The owner then selected Service
Coordinator as Pubudu's final profile; it was verified in Entra and Dataverse, Job Book Admin was
removed, and Pubudu's Service Operations role admits him as a Coordinator reviewer. The
cutover requires a fresh assignment export, one workflow role at a time, preservation of
unrelated platform roles and explicit approval. Pubudu performs the account sign-in and MFA; no
credential is collected.

The live access recheck on 20 October 2026 found all thirteen intended accounts present. Paul and
James were assigned Job Book Admin in Entra and Dataverse, their previous default/broad Service
Operations assignments were removed after replacement verification, and both received verified
Auckland home branches. Seven Job Book Admin and two Office Admin assignments are now the current
restricted-profile roster. Bruce, Andy and Pubudu are the three Service Coordinators.

The secure plugin configuration requires the exact business-unit Dataverse role IDs for Full,
Coordinator, Office and Book profiles. Any overlapping direct/team grant that restores a denied
capability is a stop condition. The Job Card backend must admit only Full, Coordinator and Office
roles, checking both direct and team-derived membership.

## Rollback

Rollback is flag-first. Disable the unified flag, disable the new APIs/steps as one reviewed unit and
redeploy the last compatible flag-off application. Restore changed assignments from the immediate
pre-change export. Retain nullable schema, numbers, ledgers, links and completed business history;
never delete or renumber records as generic rollback.

## Blockers recorded after the 9 October package (superseded status)

The bullets below preserve the original package review. The later Auckland cutover enabled and
verified all 15 number-invariant steps, deployed signed assembly `1.0.24.0`, enabled unified
registration/workflow in V2/V3 and completed the approved Auckland migrations. Current remaining
work is real named-account acceptance, monitoring/reconciliation evidence and protected off-PC
signing-key recovery; see [release readiness](../RELEASE_READINESS.md).

- The Entra `ServiceOperations.ServiceCoordinator` application role is provisioned and Bruce's
  temporary FullAccess overlap has been removed. Complete the remaining named-user allowed/denied
  workflow acceptance for the restricted profile.
- At that checkpoint, the 15 shared Dataverse Job number/ledger invariant steps remained disabled
  for the manual-numbering overlap. This blocker was resolved by the separately approved Auckland
  cutover; all 15 are now enabled and verified.
- Complete signing-key recovery backup; the owner-approved key and deployed `1.0.24.0` package exist.
- Complete named-user allowed/denied tests for Job Book Admin and Office Admin across all four books.
- Approve AutoNumber cutover ownership and recalculate the verified provisional sequence evidence.
- The later migration/number-invariant activation and feature enablement were separately approved;
  other regional cutovers remain independent future decisions.

## Validation

The offline planner now verifies the complete API request and response property sets, action binding
and processing policy, unique API names, exact authorized-profile sets for every shared
`ExecutePrivilegeName`, the 15 number-invariant plus 14 restricted-access registrations, and every
required pre-image column. The strengthened plan and all 46 compiled plugin tests pass. The refreshed
read-only target audit confirmed all four proposed privilege names exist and every current
`System Administrator` and `Service Operations` business-unit role record passes its intended API
privilege gate. The live verifier confirms all four role API gates, the exact secure role map,
14 enabled restricted-access steps and zero enabled number-invariant steps.

- dry-run planner: passed;
- temporary assembly compilation/type/version verification: passed;
- full application suite: 785 tests passed;
- focused workflow suite: 50 tests passed;
- compiled workflow plugin checks: 46 passed;
- compiled restricted-access checks: 64 passed;
- production application build, PowerShell parsing, JSON validation and diff checks: passed.
