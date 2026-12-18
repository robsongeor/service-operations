# Historical Service completion reconciliation

## Purpose

Some older A/B/C Service Jobs are Closed or Finalised in GreenTree but still have an operational
status of Staging or With Technician in Service Operations. Their exact GreenTree story hour
reading may already be stored on the Job, but maintenance does not treat the service as completed
until the Job itself is Complete. This controlled reconciliation repairs only that narrow historical
case.

GreenTree terminal status alone is not completion evidence. The repair also requires the exact
meter evidence and positive posted labour described below.

## Eligibility

`scripts/reconcile-historical-service-completions.mjs` accepts a Job only when all of these are true:

- the Job is active, non-void, Equipment-linked, and classified as A, B or C Service;
- the operational status is not Complete and no completion date is already stored;
- GreenTree status is Closed or Finalised;
- the Job has one safe whole-number Actual hour reading no greater than 100,000;
- the saved provenance is the exact `greentree-job-story|job|hours|date` reference previously
  verified by the meter reconciliation;
- a fresh exact GreenTree Job lookup finds one unique matching SMR equal to the saved Job reading;
- positive GreenTree labour is stored for that Job; and
- the latest labour work date is on or after 20 October 2026, is not in the future, is not before
  Job creation, and is not after the meter or GreenTree completion evidence.

The latest posted labour work date is used as the historical service completion and meter date.
This avoids treating GreenTree's later administrative close date as the day the machine was
serviced. Checkovers and every uncertain or contradictory record remain unchanged.

## Safety and operation

The default command is read-only:

```powershell
npm run audit:historical-service-completions
```

It writes a human-readable CSV and an exact JSON candidate plan under
`outputs/historical-service-completion-audit/`. The JSON fingerprint includes every candidate,
proposed value and Dataverse ETag.

Apply requires both the exact reviewed fingerprint and exact reviewed candidate count. It also has
a hard 100-record ceiling. The script replans from live data before applying, so a concurrent edit
changes the fingerprint. All approved PATCH operations are sent in one Dataverse changeset with
per-record `If-Match` values; a conflict rejects the changeset instead of leaving a partial batch.
Every record is independently read back after success, and a pre-change rollback snapshot is saved
under `.tmp/`.

Apply changes only these Job fields:

- operational status to Complete;
- completed date to the latest posted labour work date;
- hour-meter recorded date to that same work date; and
- the bounded meter provenance reference to match the corrected date.

It does not write Equipment, current Equipment hours, service plans, saved historical baselines,
assignments, Job Cards, or GreenTree.

The labour summary table is not readable by the general application service identity used by older
local meter tools. This administrator-only repair therefore uses the signed-in delegated Dataverse
identity for both planning and application. A normal user-facing workflow must not expose it.

## Production reconciliation — 18 December 2026

The full plan inspected 68 incomplete terminal GreenTree A/B/C Service Jobs with trusted-hour
candidates:

| Result | Count |
| --- | ---: |
| Eligible exact matches | 56 |
| Held: no positive labour date | 10 |
| Held: meter provenance not exact | 2 |

The 56 eligible records comprised 40 A Services, 10 B Services and six C Services. Seven were
Staging and 49 were With Technician. There were no duplicate candidate Equipment records, no
zero/extreme readings, and no candidate above the safety ceiling.

The owner approved the exact count and fingerprint
`8d2dec5899eec141c6e8ebade86039da79cf2c4399fd5834bb0919c14ba34575`. The live replan matched both.
All 56 writes committed in one atomic changeset and all 56 passed immediate independent read-back.
The rollback snapshot is `.tmp/historical-service-completion-rollback-2026-12-18.json`.

A separate post-write audit found 12 remaining scoped Jobs and zero eligible candidates. The ten
missing-labour and two unverified-provenance exceptions remained unchanged.
