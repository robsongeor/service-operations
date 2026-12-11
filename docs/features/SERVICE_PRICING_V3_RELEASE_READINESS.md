# Service Pricing V3 Release Readiness

**Audit date:** 8 December 2026
**Decision:** Ready for a controlled, named-manager pilot. Not approved for unrestricted V3 use.

## Remediation progress — local release candidate, 8 December 2026

The first safety pass is implemented locally but is not yet deployed:

- Service Pricing administration is a dedicated Full Access-only capability. Service Coordinators
  lose the navigation item and direct route, while Quote users can still consume approved packages.
- Family reads retain the Dataverse ETag. Update and delete condition the parent mutation with
  `If-Match`, keep the child replacement in the same atomic change set, and present a reload/review
  message for a `412 Precondition Failed` conflict.
- Switching family, starting a new family, following an in-app link, refreshing or closing the page
  warns before discarding an edited draft.
- Blank fixed prices and discounts are rejected. A family save and Quote insertion both reject a
  package that mixes taxable and non-taxable Pricing Items.
- The Service Pricing suite now has 18 passing domain/API/source-contract tests, including atomic
  create/failure handling, ETag retention, conditional update/delete, missing-version rejection,
  conflict handling, a permission-denied load, access-provisioning contracts, draft guards and
  mixed-GST rejection.
- An Inspect-first Dataverse access script now prepares a dedicated Service Pricing Manager role,
  explicit manager assignment, retained shared read access and removal of shared mutation rights.
  It has not been applied.

The live Dataverse role remains unchanged and still has organisation-depth CRUD. A separate
least-privilege role design, assignment audit and controlled deployment are required before broad
release. The deployed V3 client also retains the earlier access/concurrency behavior until this
local release candidate is deliberately deployed and accepted.

## Executive decision

The core Service Pricing workflow is developed and its production Dataverse contract is healthy.
Managers can build reusable service families and levels from live Pricing Items, calculate package
prices, save the family graph atomically, and copy a package into a Quote as one customer-facing
snapshot line. The production build and focused automated tests pass.

The deployed V3 build is not yet a safe broad release. Its route is present without a feature
flag and is visible to both Full Access and Service Coordinator users. The five Service Pricing
tables grant organisation-depth create, read, update and delete privileges through the shared
Service Operations role. There is no manager-only application capability or Dataverse role boundary.
Concurrent editors in that deployed build also have no ETag conflict protection. The local release
candidate corrects the application boundary, concurrency, draft and validation issues described
above; it does not alter the live Dataverse role.

The release decision is therefore:

| Scope | Decision |
| --- | --- |
| Local feature completeness | Pass |
| Production schema and current data integrity | Pass |
| Named-manager pilot using the existing all-taxable family | Approved with the controls below |
| General Service Coordinator / V3 rollout | Blocked |

## Current V3 exposure

- `/service-pricing` is an unconditional application route; it is not behind a V3 feature flag.
- The navigation item is available to Full Access and Service Coordinator users.
- The shared Service Operations Dataverse role has organisation-depth CRUD on all five feature tables.
- The implementation is already included in the deployed V3 code line. This audit does not represent
  a new application deployment.

Until the access boundary is corrected, operational control must limit editing to explicitly named
managers. This is a procedural control only and is not a substitute for application and Dataverse
enforcement.

## Implemented workflow

- Create, edit and delete Service Families and applicable model tags.
- Create user-defined Service Levels rather than hard-coded A/B/C packages.
- Add live Pricing Items with service-specific quantity and wording.
- Inherit one or more lower levels, with cycle prevention and source-line de-duplication.
- Calculate package totals, fixed prices and percentage-discount prices.
- Record customer-facing coverage and exclusions.
- Save or delete a complete family graph in one Dataverse `$batch` change set.
- Add a packaged service to a Quote as one editable quantity-one Service line.
- Keep saved Quote lines independent of later catalogue or package changes.
- Allow ordinary Quote editing to continue if optional Service Pricing support fails to load.

## Verification evidence

### Source and automated checks

| Check | Result |
| --- | --- |
| Service Pricing schema definition validation | Pass |
| Service Pricing domain/API/source-contract tests | 18 passed |
| Quote workflow tests | 21 passed |
| TypeScript and production Vite build | Pass |

The focused suite covers inheritance cycles, diamond inheritance, distinct source lines, all three
calculation methods, validation, Quote snapshots, API joins, atomic create/failure handling, ETag
retention, conditional update/delete, missing-version rejection, conflict handling, permission
denial, least-privilege provisioning contracts and draft-guard source contracts.

### Production read-only verification

The production environment `https://org0d4246d7.crm6.dynamics.com` was inspected without changing
metadata or business records.

| Record set | Count |
| --- | ---: |
| Service Families | 1 |
| Service Family Models | 3 |
| Service Levels | 3 |
| Service Level Lines | 6 |
| Service Level Inheritances | 3 |
| Pricing Items | 28 active / 0 inactive (including the generic `CUSTOMPART` item) |

The five tables, relationships, choice values, alternate key and shared-role privileges all verify.
The current data has zero orphan models, orphan levels, invalid or inactive Pricing Item references,
non-positive referenced prices, invalid or duplicate inheritance records, invalid price methods, or
inheritance cycles. No current level mixes taxable and non-taxable components.

## Release blockers and risks

### 1. Dataverse access control — remaining broad rollout blocker

The local application capability now limits administration to Full Access, but the Dataverse contract
still grants CRUD through the shared Service Operations role. Read-only production inspection found
five shared Read grants, all 25 shared non-read grants, and no dedicated manager role. The prepared
access script supplies the target boundary but still needs an approved manager list and controlled
Apply/Verify run. Create, update and delete must be limited to the same named principals in both
layers. Route enforcement is not a Dataverse security boundary.

### 2. Concurrent editing — corrected locally, deployment acceptance pending

The local release candidate retains the family ETag and sends it with the parent update/delete inside
the atomic change set. Automated conflict handling passes; a real two-session acceptance check is
still required after deployment.

### 3. Unsaved changes — corrected locally, acceptance pending

The local editor warns before family replacement, in-app link navigation and browser unload. Confirm
the supported desktop navigation paths after deployment.

### 4. Persistence coverage — pilot risk

Automated coverage now exercises API joins, atomic create/failure handling, conditional `$batch`
update/delete, conflicts, permission denial, application capabilities, access-provisioning contracts
and draft-guard source contracts. Rendered dirty-state behavior and live named-user Dataverse
permission enforcement still need deeper coverage. Perform one
reversible named-user create/update/Quote/delete smoke test before broad release.

### 5. GST and price validation — corrected locally, business policy retained

A Quote package is one line and cannot safely represent mixed GST treatment. The local release
candidate prohibits mixed-tax packages on both family save and Quote insertion and rejects blank
fixed/discount values. A future supported split requires a new reviewed design.

## Controlled pilot controls

1. Name the managers permitted to edit Service Pricing and tell other Service Coordinators not to use
   the screen until the technical access boundary is deployed.
2. Export the current family graph and referenced Pricing Items before pilot changes.
3. Use one editor at a time for a family; refresh immediately before editing.
4. Keep pilot packages all-taxable and require a non-blank, reviewed fixed price or discount.
5. Check the generated Quote snapshot wording, ex-GST price and GST treatment before sending it.
6. Record any pilot defect and stop destructive edits until the family has been reloaded.

No automatic seeding or migration is required. Deleting or changing a family does not rewrite an
already saved Quote line.

## Full-release acceptance gates

- Deploy and accept the local Full Access-only route/action capability.
- Replace shared organisation-depth CRUD with matching least-privilege Dataverse permissions.
- Complete two-session acceptance of ETag-based optimistic concurrency.
- Complete navigation acceptance of unsaved-draft protection.
- Retain the enforced no-mixed-GST rule and explicit fixed/discount validation.
- Add persistence, permission, conflict and failure-path automated tests.
- Complete a reversible live smoke test with a dedicated test family and confirm a saved Quote
  snapshot remains unchanged after the source package is edited.
- Complete named-user acceptance on normal desktop sizing and the smallest supported screen.
- Re-run the production schema, integrity, focused test and production-build checks.

## Rollback

For a pilot incident, stop editing, preserve/export the affected family and remove access to the
route. Restore the family graph from the pre-pilot export if data was overwritten. Existing Quote
snapshots do not depend on the source family and should not be deleted during package rollback.
