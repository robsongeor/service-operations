# Maintenance Architecture

## Purpose

Maintenance determines which service levels apply to Equipment, when each level is due, and how
completed Service Jobs provide maintenance history.

## Architecture

Default Maintenance Profile and Service Programme are independent inputs resolved into one
configuration by the shared maintenance domain module. Programme selects applicable service
levels; Profile supplies maximum/fallback time intervals. Pure calculation and status helpers
remain separate from Dataverse reads and writes.

The `/servicing` register is the operational read model for upcoming maintenance. It loads active
Equipment and service plans together with a narrow paged Job projection: every Service Job plus
every Job containing meter evidence. The register uses the shared calculation modules rather than
persisting a second due-state model. Equipment participation is explicit through Servicing Status:
Not Configured, Active Servicing or Not Active. Only Active Servicing Equipment is evaluated in the
operational due-soon, overdue and in-progress views. Separate Not Active and Not Configured views
keep the rest of the fleet reviewable without treating it as maintained by Liftrucks. A dedicated
Setup Required view isolates Active Servicing Equipment whenever any service level enabled by its
programme is missing an active plan or has neither an hour nor calendar due threshold. One usable
level does not hide another missing level: Electric A/C therefore requires both A and C, while ICE
A/B/C requires all three. Selecting an
Equipment name or **Configure** opens the canonical Equipment drawer over the register, so its
Details, Maintenance and Job History are available without losing the current servicing tab, search
or scroll position. Servicing launches this drawer directly on Maintenance. For the Service
Operations administrator account, a wide desktop uses three persistent panels: the unchanged
canonical Equipment drawer on the right, an always-present historical-baseline editor immediately
to its left, and the read-only GreenTree evidence sidecar to the left of the baseline editor. The original
**Set historical baseline** action remains independent and still opens its modal form. Below the
wide-screen breakpoint the GreenTree evidence remains inline and only the original modal baseline
form is used. The lookup uses the Equipment's GT Equipment No. as the GreenTree parent `JCJob` with
`includeSubJobs=true`, then shows each subjob's Job Number, GreenTree job title, completion date,
actual job story and an exact SMR extracted from that story. On wide desktops the GreenTree sidecar
uses 80% of the available space between the baseline editor and Equipment drawer, up to 984 px wide.
Missing and ambiguous SMR values remain visibly unresolved.
Active Jobs still open in Service Coordination, and new work uses the canonical Service Job
creation drawer.

Servicing also supports a confirmed multi-machine create. Only Due Soon, Due or Overdue rows with
Active Servicing, a complete schedule, an Equipment Site and no active Service Job are selectable. The client builds
one unnumbered Staging Service Job per machine using its recommended service level and submits the
set as one Dataverse change set, so a rejected operation creates none of the selected Jobs. Every
created Job has `gr_coordinatormanaged=true` and `gr_operatingbranch` set from the authenticated
user's configured Service Operations home branch. Site address and technician free text are not
branch evidence. The Job Type is Service, so the records appear in the Service tab for that branch.
Permanent regional Job Number allocation remains the existing separate confirmation in Service
Coordination; its Job Book defaults from the Job's operating branch.

The Servicing header also exposes a read-only rolling 52-week workload planner. WOF and Servicing
share the Monday-based week window, region resolution, load-band calculation, chart and selected-
week interaction. Servicing maps only Active Servicing Equipment into that shared component, using
the earlier forecast-adjusted next-service date produced by the maintenance domain. Each machine
contributes one next Service; the planner does not invent later A/B/C cycles whose dates depend on
future completion evidence. Region comes from an active linked Service Job when present and
otherwise falls back to a Site-address estimate. The current week is selected whenever the planner
opens or its region changes.

The baseline workspace is a manual evidence aid only. When Dataverse and its Jobs have no current
meter, the newest dated GreenTree job with one exact SMR prefills the fallback hour meter and its
recorded date; an existing Dataverse or Job reading remains authoritative. This prefill does not
write until the operator reviews and saves the baseline. It does not create historical Jobs or
select a service level automatically. Each dated GreenTree job provides explicit **Use for A
Service** and **Use for C Service** actions. An action copies that job's completion date and exact
SMR into the selected service baseline; a missing or ambiguous SMR deliberately copies `0` hours.
This only prefills the editor, so **Save baseline** remains the confirmation and Dataverse write.
Jobs without a completion date cannot be used. The operator reviews the stories and uses the historical baseline for maintenance
completed before the current Dataverse Job history. The lookup is available only to the Service Operations administrator in the
UI and independently verifies that exact Dataverse identity on the server before contacting
GreenTree. The API key, username and password remain in the shared backend-only Azure settings;
the browser receives only the normalized Job Number/title/date/story/SMR projection.

Job history can arrive after the baseline editor is first displayed. When its authoritative latest
meter arrives, both the editor's hidden validation value and recorded date are refreshed before a
historical baseline is saved. Historical service hours may therefore be below the current Job meter
without being rejected because of an earlier zero/default editor value.

For the row's next service, the Status column presents hour and calendar limits independently.
Hours compares the latest valid reading with `gr_nextduehours`; Date compares the current local date
with `gr_nextduedate`. Each available limit is green while current and red once due or overdue.
Missing evidence is neutral rather than being reported as current. The queue's overall status still
uses the earliest applicable limit, so either red indicator can place a machine in Overdue.
The Job creation recommendation is resolved separately: when several active levels are currently
Due or Overdue, it selects the highest level (C, then B, then A), because completing the higher
service satisfies its lower levels. When no level is yet due, creation falls back to the row's
normal earliest next-service recommendation.

Customer Servicing supports a confirmed bulk change of the selected Equipment's Default Maintenance
Profile to High Usage, Standard or Low Usage. Each successful profile write is followed by existing
service-plan reconciliation so saved calendar due dates reflect the new timeframe without creating
missing plans. It does not change servicing
participation or maintenance history; Custom remains an individual Equipment configuration.

Service classification belongs to the Job. New Service Jobs require Checkover, A, B or C when they
are created. Service completion writes the Job completion date, hour reading and Service Type; it
does not update Equipment Service Plan baseline fields. The maintenance projections derive A/B/C
history from completed Jobs, while Checkover contributes usage evidence without satisfying a
service level. Saved historical plan baselines are a fallback for earlier maintenance that has no
Job representation.

There is one deliberately provisional exception for current digital Job Cards. Once every required
technician return for a classified A/B/C Service is submitted, an internally consistent dated meter
is saved against the Completion Review Job and may advance the Equipment current meter. The
maintenance resolver uses that Job as the latest reported service so due hours and dates do not stay
falsely overdue during office processing. Views label the result **Awaiting office review**. No Job
completion date or Complete status is created until every required card has been processed in the
office workflow. Invalid, missing, mismatched or same-day conflicting readings do not change the
maintenance baseline; the Job still enters Completion Review for investigation.

Older GreenTree-terminal Jobs are not considered completed merely because GreenTree is Closed or
Finalised. The bounded historical repair additionally requires an exact previously verified
Job-story meter, a fresh matching GreenTree SMR, and positive posted labour. When all evidence
agrees, the latest labour work date is the service date; the later administrative GreenTree close
date is not substituted. The repair updates the Job only, so the normal completed-Job resolver then
derives the effective A/B/C history and latest reading without rewriting Equipment or saved plan
baselines. See [Historical Service completion reconciliation](../historical-service-completion-reconciliation.md).

### Controlled service deferral

A completed smaller service may defer a larger outstanding service when the larger service would
otherwise fall due before the following routine service visit. This supports real operational cases
where an A or B can be completed in the available site time but a B or C cannot. Deferral is derived
from completed Service Jobs and saved historical baselines; it does not rewrite the larger service's
completion history and does not mark that larger service complete.

The technical due point remains the interval calculated from the last completion that actually
satisfied the larger service. The operational due point is moved to the next visit using the
smallest active service level's hour and calendar interval (normally A). Each later completed
smaller service may defer the same outstanding service again. The read model retains the original
technical due point, derives the deferral count and identifies the latest deferring Service Job.
Completing the larger service clears its deferral because it establishes a new technical baseline.

Examples:

- B completed at 6,000 h is technically due at 7,000 h. An A completed at 6,850 h moves the
  operational B due point to the next A visit at 7,100 h. Another A at 7,100 h may move it to
  7,350 h.
- A B completed in place of a due C resets A and B normally. C remains last completed at its
  previous genuine C baseline and moves operationally to the next A visit.
- Checkover does not defer A, B or C because it is not a planned service level.

Completion UI warns when the current smaller service will defer larger work. Equipment maintenance,
Customer Servicing and the servicing register show the operational due point and a visible
`Deferred ×N` explanation. Operational queues use the deferred threshold; the Equipment drawer
also exposes the unchanged technical due threshold for audit and planning.

## Major Dataverse Relationships

- Equipment owns its maintenance configuration and current hour reading.
- Equipment owns `gr_servicingstatus`; missing or unknown values resolve to Not Configured.
- Equipment stores the Date Only value `gr_currenthourmeterrecordeddate` alongside its
  current hour reading. The two values are saved together; `modifiedon` is not a substitute.
- Equipment Service Plan records represent A, B, and C state.
- Canonical Service completion requires Equipment, completion evidence and the Service Type already
  stored on the Job. It completes only the Job record. Jobs may otherwise have no Equipment.
- Historical Jobs and inactive plans remain readable.

## Shared Components and APIs

`maintenanceConfiguration.ts` resolves Programme and Profile rules. Calculation and status helpers
feed Equipment, Jobs, and Customer views. `completeServiceJobAtomically` completes the Job without a
plan write. `resolveEffectiveServicePlans` overlays completed A/B/C Service Jobs onto saved plan
fallbacks. See the [Job Card implementation report](../reviews/2026-10-10-job-card-implementation.md)
for the separate office-processed meter path and its activation gates.

The retired Maintenance Booking parser and GreenTree Equipment import/review screen are not inputs
to this architecture and have no supported route.

## Key-account servicing rollout

The servicing register is being introduced account by account rather than treating every active
Equipment record as maintained by Liftrucks. The first review population is Suntory, Cardinal and
Air New Zealand. The 1 December 2026 read-only snapshot contains 126 active machines and 405 linked
Jobs. Seventy-seven machines have Service Job evidence. Existing completed Jobs can establish every
currently missing active A/B/C baseline for 26 machines; 100 machines still need older GreenTree
service evidence for at least one active service level. The reviewed pilot workbook now classifies
108 machines as Liftrucks rentals and 16 as customer-owned; two no-fleet-number records remain for
ownership review. All 126 planned-servicing decisions remain at Review, so the workbook does not
yet authorise enrolment or exclusion.

The pilot review does not enable servicing or write historical baselines. The initial Servicing
Status migration assigns every Equipment record to Not Configured. Each machine must then receive
an explicit Active Servicing or Not Active decision and, where missing, an ownership confirmation.
Ownership and planned-servicing responsibility are separate facts: both Liftrucks rental and
customer-owned machines may be included, and either ownership class may be excluded from planned
servicing.

Customer onboarding is performed from the selected Customer's **Servicing** tab. Users filter by
Site, ownership or current Servicing Status, select individual rows or all filtered rows, and confirm
one status change. There is no readiness gate or intermediate setup wizard. Machines without enough
history can still become Active Servicing and are then labelled Schedule unavailable / Needs setup
with the shared amber data-quality indicator. The action writes only Servicing Status; it does not
fill missing history, choose ownership or rewrite maintenance configuration.

History reconciliation uses evidence in this order:

1. completed Dataverse Service Jobs with a saved Checkover/A/B/C classification, completion date
   and hour reading;
2. cumulative service rules, where B satisfies A/B and C satisfies A/B/C within the active
   programme;
3. exact GreenTree Job history and SMR evidence only for service levels still lacking a baseline.

The GreenTree `JCJob` list API supports bounded `modifiedSince`, customer-code, page and page-size
queries. Returned records include Job Number, Customer, completion/status fields, a Job name and
nested Job Card task/actual text. The Job name and task commonly identify the fleet and service
level; actual text may contain the SMR reading. Pilot reconciliation therefore retrieves one
account/customer-code slice at a time, matches current or alternate fleet identifiers with token
boundaries, and quarantines no-fleet, duplicate-fleet, multi-match, missing-SMR and ambiguous
service-level records. An exact Job lookup remains the final evidence check before any baseline
write. GreenTree history extraction is always a read-only review run first; it must not recreate the
retired GreenTree Equipment import screen or automatically enrol Equipment in servicing.

All completed Job types may contribute reliable meter readings to the usage forecast, but only
completed A/B/C Service Jobs establish maintenance completion. No machine is enrolled, excluded or
assigned an ownership class solely because it has old Jobs or no recent Jobs. Missing history stays
visible for review instead of receiving an invented completion date or hour reading.

## Important Business Rules

- ICE Standard applies A/B/C at A 250 hours or 6 months, B 1,000 hours or 24 months,
  and C 2,000 hours or 48 months.
- Electric Standard applies A/C at A 500 hours or 6 months and C 3,000 hours or 36 months.
- Service levels are cumulative: A satisfies A, B satisfies A and B, and C satisfies A, B,
  and C. The active Service Programme may remove levels; Electric Standard uses A and C, so
  Electric C satisfies A and C and never creates or updates B.
- High Usage halves the programme's Standard calendar timeframe. ICE therefore uses 3/12/24
  months and Electric uses 3/18 months for A/C.
- Standard uses the programme-specific calendar timeframes above.
- Low Usage doubles the programme's Standard calendar timeframe. ICE therefore uses 12/48/96
  months and Electric uses 12/72 months for A/C.
- Maintenance Profile changes calendar timeframes only. The programme's hour thresholds do not
  change between High, Standard, and Low Usage.
- Custom intervals are positive whole-day values for enabled levels.
- Missing configuration falls back to Standard Profile + ICE Standard Programme.
- Missing Servicing Status is Not Configured. It never implicitly becomes Active because service
  plans, Job history, ownership, customer or Site information exists.
- Active Servicing is the only participation state included in operational due calculations. Not
  Active Equipment retains all Jobs, plans and history but is excluded from due-service tracking.
- Inactive plans do not make Equipment due but retain history.
- Programme changes never delete history or invent a completion.
- The one-time reviewed fleet configuration is the exception for duplicate data only: it retained
  the strongest canonical row and removed six redundant plan rows across FN2576, FN2566 and FN2387.
  Ordinary application saves still never delete plan history.
- Saving Equipment maintenance setup reconciles each active plan's saved interval hours and any
  baseline-derived next-due hours/date to the resolved programme/profile. Inactive plans retain
  their history.
- A Service completion requires the expected Equipment, saved Checkover/A/B/C Service Type, and a
  whole, non-decreasing hour reading.
- Checkover is valid Service work and contributes a dated reading, but it never resets or satisfies
  an A, B or C maintenance interval.
- Completed A/B/C Service Jobs are the primary last-completed baseline for their cumulative service
  levels. A satisfies A, B satisfies A/B, and C satisfies A/B/C subject to the active programme.
  Saved plan baseline fields are used only where no newer qualifying completed Job exists.
- A completed lower service may repeatedly defer an outstanding higher service to the next routine
  service visit. Deferral changes only the derived operational due point. It never changes the
  higher service's last-completed evidence, never records the higher service as completed and is
  cleared only by a completion that genuinely satisfies that higher level.
- Historical baseline entry stores the date and hours entered for A, B and C independently. The
  cumulative B-to-A and C-to-B/A rules are applied only when resolving effective maintenance state;
  they must not overwrite the underlying per-level historical evidence.
- Every Job type contributes completion readings equally to the Equipment usage forecast.
  Estimated readings remain usable but reduce confidence. Isolated bad readings are ignored,
  while a sustained lower sequence is treated as a meter reset and starts a new segment.
- With `VITE_JOB_CARD_METER_APPROVAL_ENABLED`, an open Job can also supply an automatically
  office-processed Actual reading. Its provenance reference must match the current hours, recorded
  date and equipment. This optional early Job-only writer remains a separate legacy rollout path.
- A historical GreenTree Closed or Finalised Job may contribute usage evidence without becoming
  operationally Complete when its Actual reading carries the verified
  `greentree-job-story|Job Number|hours|date` provenance written by the guarded reconciliation.
  The current Job Number, reading, recorded date and external status must all still match. Missing,
  decimal, conflicting and extreme SMRs remain excluded, and this evidence never establishes an
  A/B/C service-completion baseline by itself.
- When every current required Job Card has been submitted for a classified A/B/C Service, a valid
  consistent dated meter supplies provisional service history and can advance the Equipment current
  meter in one ETag-protected transaction. This evidence is visibly awaiting office review and does
  not mark the Job Complete.
- When every current required Job Card has been office-processed, the server-owned completion path
  writes the selected latest dated Actual reading to the Job and advances the Equipment current-meter
  snapshot in the same ETag-protected transaction when the reading is not older. This terminal path
  does not depend on the optional early-writer feature flags.
- A completed Job Card for a classified A/B/C Service Job immediately becomes primary servicing
  history through the existing completed-Job resolver. Checkover remains usage-only. Neither path
  rewrites saved Equipment Service Plan baseline fields.
- When Jobs contain usable meter evidence, the reading from the latest dated completed Job, valid
  office-processed open Job or verified GreenTree closed-job story is the operational Last Known Hour Meter for displays, completion comparisons, service-due
  calculations, and forecasts. The Equipment current-meter fields are a fallback only when no such
  Job reading exists; a stale Equipment snapshot is not appended to Job evidence.
- Job meter dates are Date Only, so time-of-day precision is unavailable. Forecasting retains
  closely dated readings as evidence but does not calculate a usage rate until accepted readings
  span at least seven calendar days; this avoids treating an overnight interval as a full day.
  Interval rates and their consistency influence are weighted by elapsed days, so longer baselines
  carry proportionally more weight than adjacent-day observations.
- The expanded Average Machine Usage panel explains its confidence in plain language using the
  actual limiting evidence, such as readings outside the 360-day forecast window, an insufficient
  date span, stale evidence, inconsistent usage, anomalies, resets, or estimated readings. Job type
  and Site do not affect confidence.
- Usage history is ordered by the Job meter-recorded date, falling back to Completed Date only for
  legacy rows. Older Service readings do not roll current Equipment or newer active plan state back.
- Each configured service plan derives a read-only Next Service recommendation from the forecast date
  when average usage reaches its due-hour threshold once forecast confidence is at least 40%. Below
  that threshold, or when the forecast is unsafe or unavailable, the stored profile calendar date is
  the fallback.
  The compact service disclosure keeps the effective interval beside the A, B, or C Service title and
  shows Last Completed and Next Due By dates at a glance. When Last Completed is linked to a Job, its
  compact summary also shows that Job number and recorded completion hours; due-hour calculations, interval reasoning,
  and other saved completion history expand on demand. The summary states whether
  calendar, projected hours, or both determined the recommendation and carries forecast confidence
  when hours determine it. An overdue recommendation says Book now. Missing or unsafe usage forecasts
  fall back to the profile date recalculated from the plan's last-completed baseline.
- Once the usage forecast reaches a score of 40 or higher, has a positive average, and has no confirmed
  meter reset, each service level converts its fixed hour interval into a projected threshold date.
  The earlier of that projected hour date and the selected profile's calendar limit is authoritative:
  heavy usage can bring a service forward, but low usage never extends it past the profile timeframe.
  When the forecast is unavailable or unsafe, the calendar limit remains authoritative. The UI keeps
  forecast confidence and the winning scheduling source visible on each service plan.
- Completion reconciliation reloads the exact Job, Equipment history and service plans so the UI can
  recalculate the 360-day forecast from authoritative Job evidence. Service completion does not
  persist A/B/C last-completed or next-due plan fields. The estimator does not create Jobs or
  Scheduler options.
- The historical service baseline workflow is a temporary/manual bridge for maintenance not
  represented by Jobs, especially newly entered Equipment. It is labelled separately from Job-backed
  usage forecasting. When completed Job meter evidence exists, the form does not offer to replace
  the Job-authoritative Last Known Hour Meter. New fallback readings require a date and default to
  the current New Zealand calendar date, while existing saved dates remain unchanged.

## Extension Points

Future Programmes or Profiles should extend the resolver contract. Definition tables may
replace seeded choices provided consumers continue receiving the same resolved configuration.

## Implementation Constraints

Use one ETag-protected change set for the Service Job completion fields and verify authoritative
state before treating a retry as idempotent success. Do not add Equipment or plan writes back to
that transaction. Never substitute the current Equipment reading for a missing historical Job
reading.

Fleet-wide maintenance configuration uses the separate guarded reconciliation script. It requires
exact Make + Model group counts, an exact plan fingerprint, ETags, a pre-write rollback snapshot
and a complete post-write re-read. Unclassified Make + Model groups are not inferred or changed.

## Related Files and Documents

- [`../../src/alpha/equipment/servicePlans/maintenanceConfiguration.ts`](../../src/alpha/equipment/servicePlans/maintenanceConfiguration.ts)
- [`../../src/alpha/equipment/servicePlans/servicePlanCalculations.ts`](../../src/alpha/equipment/servicePlans/servicePlanCalculations.ts)
- [`../../src/alpha/jobs/completion/serviceCompletionApi.ts`](../../src/alpha/jobs/completion/serviceCompletionApi.ts)
- [Equipment](equipment.md)
- [Jobs](jobs.md)
- [Maintenance Dataverse schema](../maintenance-programmes-dataverse.md)
