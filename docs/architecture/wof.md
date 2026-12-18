# WOF Architecture

## Completion and release caveat

GreenTree reconciliation changes Job status without applying WOF inspection/Equipment side
effects. A Complete badge is not proof of a current WOF expiry. The owner decision is to keep
missing-evidence jobs in Completion Review; that change remains unimplemented. See audit A03 in
the [application audit](../reviews/2026-10-10-application-audit.md).

The agreed target is for a type-specific WOF Job Card to capture the new WOF expiry and all other
evidence required by the existing atomic WOF completion operation. The current office-entered
completion dialog remains in place until that card, review/correction path and processor are safely
implemented. Generic all-required-cards-processed completion is local and meter-gated, but WOF's
type-specific expiry side effects remain deferred; see
[Jobs — Reviewed Job Card completion](jobs.md#reviewed-job-card-completion).

## Purpose

WOF manages road-compliance work and inspection history for road-registered Equipment. Jobs
provide the operational scheduling backbone; WOF records preserve compliance-specific state.

## Architecture

Road eligibility is resolved by the shared Equipment compliance domain. WOF screens and
Customer Dashboard summaries consume that result rather than implementing their own
eligibility tests. Inspection records remain readable even when Equipment later becomes
ineligible for new WOF work.

The WOF Management screen is the office work queue for this lifecycle. It derives an
operational workflow status from the Equipment expiry, latest WOF Inspection, linked Job,
and confirmed schedule option. Due Soon or Expired Equipment opens the shared Job creation drawer with
WOF, Equipment, Customer, and Site preselected. Existing work opens the manager-facing
shared Job edit drawer in place on the WOF screen; the WOF feature does not implement a
second Job editor. Successful Job mutations refresh only the WOF workflow datasets needed
by the affected row. Opening that shared drawer fetches the exact linked Job and office updates
filtered to its ID, while the WOF register supplies only that Job's already-bounded Schedule Options.
The table settings dialog can copy every Due Soon and Expired row, independent of the active tab or
search, as a rich HTML table with a tab-separated fallback for email clients. It uses the register's
already-loaded projection and includes the linked Job Number when one exists; copying performs no
additional Dataverse read or mutation.

The separate `/rego` workspace owns registration renewal monitoring. It reuses the shared Equipment
projection and road-registration eligibility, but does not create Jobs or WOF Inspections. It shows
Action Required, Due Soon, Expired, Missing Expiry, Current and All views; its configurable due-soon
threshold and selected sort are stored per signed-in browser account. Renewal writes only the
normalized registration number and Date Only REGO expiry under the Equipment ETag. A `412` conflict
is surfaced for reload/review, and the successful write invalidates shared Equipment and dependent
Customer/Map queries. The Settings action can copy the complete action population into escaped HTML
and tab-separated email formats without changing Dataverse.

### Progressive data-loading contract

The WOF register starts with the shared cached Equipment projection and the account-scoped
`['wof', 'inspections-v1']` query. Inspection history is fresh for 20 seconds, retained for two
minutes while unobserved, follows every Dataverse continuation link, and accepts request
cancellation. A dependent shared Schedule Option query is keyed by the deterministic fingerprint
of the unique Jobs referenced by those inspections and uses the same bounded lifetime. The register
must not start the global Jobs, Customer, Site, Site Contact, Staff, Provider, Qualification, or
Equipment Service Plan collections. Customer and Site labels needed by the register are seeded from
the Equipment relationship expansions already returned by that query.

Opening the WOF Inspection editor progressively loads its editor-only Provider, Qualification,
Customer, and Site directories. Opening WOF Job creation loads Staff plus only the selected Site's
contacts and selected Equipment's service plans. Equipment and Customer searches remain bounded,
and selecting a relationship loads only its exact Equipment, Customer Sites, Site Contacts, or
service plans. Opening an existing linked Job does not start the global Jobs, Schedule Option, or
Office Update collections: it hydrates one exact Job and one Job-ID-filtered office-update query.
Saving Equipment maintenance performs a fresh focused service-plan read for that Equipment before
synchronising its programme.

These deferred collections are disposable UI support data. Dataverse remains authoritative, and
successful WOF or Job mutations force-refresh the shared bounded register keys rather than treating
browser state as proof of the write. Published Job events refresh both observed WOF queries;
published Equipment events refresh Inspection history because its Equipment expansion can change.
Visibility and reconnect recovery use those same dependencies. Dedicated WOF Inspection and
Schedule Option events remain future server work.

## Major Dataverse Relationships

- WOF inspections reference Equipment.
- WOF work uses Jobs for operational scheduling and technician workflows.
- Equipment holds current registration, REGO expiry, WOF expiry, and compliance state.
- Historical inspections and Jobs are retained across compliance transitions.

See `docs/wof-dataverse-schema.md` for schema detail.

## Shared Components and APIs

`equipmentCompliance.ts` owns typed compliance choices and eligibility. Shared Date Only
helpers parse, format, load, and save WOF and registration dates without timezone shifts.
`RegoScreen`, `regoRules` and `regoApi` own the focused renewal queue, validation and guarded
Equipment update. WOF and REGO share Equipment facts but retain separate operational workflows.

## Important Business Rules

- Road Registered Equipment is eligible for new WOF work.
- Deregistered and Off Road Equipment is excluded from new selection and operational WOF
  summaries.
- A confirmed On-road to Off-road transition clears the Equipment registration number,
  REGO expiry, and WOF expiry. Jobs and inspections remain preserved.
- An existing WOF record may retain ineligible Equipment for historical readability.
- Returning Off-road Equipment to On-road requires the current registration number.
- Date Only values must retain their calendar date across environments.
- Only one unfinished WOF cycle may exist per Equipment. Creation must recheck Dataverse
  immediately before saving and direct the user to the existing Job when one is present.
- A WOF Inspection link only claims that cycle when its linked Job is a WOF Job. A Job of
  another type that was incorrectly linked is left unchanged and ignored by the WOF queue and
  creation guard, allowing a fresh WOF Job and Inspection to be created for the Equipment.
- When a planned WOF Inspection is mistakenly attached to a Job that must be preserved, the
  WOF queue can dismiss that association by cancelling only the planned Inspection. The linked
  Job is not edited or deleted, and the cancelled marker prevents it being reused by WOF repair.
- If Job creation succeeded but its WOF Inspection write failed, retrying from the WOF queue
  repairs the missing Inspection link against that active Job instead of creating a duplicate.
- A completed Inspection remains ready for office administration until its new expiry is
  written to the Equipment record. The Equipment then returns to normal expiry monitoring.
- When the unified Job workflow gate is enabled (as in the V2 workflow), WOF no longer supplies or edits `gr_jobnumber`.
  New WOF Jobs remain unnumbered Staging work, are explicitly marked as Service Coordination work
  with the signed-in coordinator's operating branch, and existing numbers are read-only. After creation,
  the Jobs **WOF** tab exposes the guarded regional allocation operation. It changes only the Job
  number and creates its linked ledger; target testing remains required before enablement.
- A WOF Job cannot transition to Complete until a valid new expiry is supplied. Completion
  also requires the shared, visible Job Completion Date. That date defaults to today, may be
  corrected to a non-future date, is written to the Job Completed Date, and owns the WOF Inspection
  date. The hour-meter reading date remains separate when its gated schema is enabled. Completion
  resolves the Inspection through its explicit Job lookup, verifies its Equipment against
  the Job Equipment, updates and confirms the Inspection and authoritative Equipment
  expiry, and only then completes the Job. Never infer this relationship from text fields.

## Extension Points

A future registration-history child table can record state transitions while the Equipment
fields continue representing current state. Additional compliance regimes should extend the
typed eligibility domain.

## Implementation Constraints

Use the authoritative compliance Choice for decisions. Compatibility fields may mirror
writes or support unmigrated records but must not become new sources of truth. Never run
Date Only values through local timezone conversion.

## Related Files and Documents

- [`../../src/alpha/wof/WofScreen.tsx`](../../src/alpha/wof/WofScreen.tsx)
- [`../../src/alpha/wof/hooks/useWof.ts`](../../src/alpha/wof/hooks/useWof.ts)
- [`../../src/alpha/wof/services/wofApi.ts`](../../src/alpha/wof/services/wofApi.ts)
- [`../../src/alpha/wof/utils/wofRules.ts`](../../src/alpha/wof/utils/wofRules.ts)
- [WOF Dataverse schema](../wof-dataverse-schema.md)
- [Jobs](jobs.md)
- [Equipment](equipment.md)
