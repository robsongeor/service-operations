# GreenTree timesheet synchronisation

## Purpose

GreenTree is the source of truth for labour posted to a job. This integration copies technician timesheet lines into Dataverse so Job Card Reviews can distinguish:

- jobs a technician has actually worked on;
- jobs that are open under their name but have no posted labour; and
- jobs with GreenTree labour but no matching submitted job card.

The initial history boundary is **20 October 2026**, when the Job Book was deployed to all staff. Older GreenTree timesheets are intentionally excluded.

## Pilot status

The Dataverse schema was provisioned and verified on 11 December 2026. The initial V3 service-identity import completed on the same date with:

| Measure | Result |
| --- | ---: |
| Mapped active staff checked | 30 |
| Staff fetches that succeeded | 30 |
| GreenTree timesheets | 237 |
| Positive-hour job labour lines | 1,976 |
| Technician/job summaries | 1,347 |
| Total labour hours | 5,646.62 |

All 1,976 previewed lines used GreenTree work centre `LAB` and activity code `51000`. The synchroniser retains the source work centre and activity code on every row so this classification can be audited later.

An immediate incremental verification checked all 30 mapped staff records successfully and returned zero changed timesheets, zero new/deactivated lines and zero changed summaries. This confirmed that all technician checkpoints advanced and the retry did not create duplicates.

## Dataverse model

### GreenTree Timesheet Line (`gr_greentreetimesheetline`)

One row per GreenTree timesheet cost line. Important fields include:

- immutable source key and GreenTree line/timesheet OIDs;
- Staff lookup and GreenTree employee code;
- job number, work date, hours, work centre and activity code;
- GreenTree edition and source-modified timestamp; and
- last synchronised timestamp.

The alternate source key prevents duplicate rows when a run is retried. If GreenTree removes a line from a modified timesheet, the corresponding Dataverse row is deactivated instead of being silently retained.

### GreenTree Job Labour (`gr_greentreejoblabour`)

One summary row per technician and job number. It stores total hours, line count, first/latest work dates, a Staff lookup, and `Has labour`. Job Card Reviews should query this table rather than calculate totals from raw lines on every screen load.

## Job Card Reviews integration

Match the submitted job card to GreenTree labour using:

1. the job number; and
2. the submitting technician's Staff record / GreenTree employee code.

Job Card Review queue and detail responses are enriched server-side from `GreenTree Job Labour`. The match uses the saved technician Staff ID and job number; the technician's displayed first name is never used as a join key. The internal Staff ID is removed before the response is returned to the browser.

The UI shows:

- the GreenTree total hours and latest work date when labour is found;
- `No labour` when the technician is mapped but has no posted labour for that job;
- `Not mapped` when the saved technician has no GreenTree employee match; and
- `Unavailable` when the supplementary Dataverse lookup fails.

A labour lookup failure does not hide or fail the Job Card queue. Labour is evidence that work has started; it does not by itself prove that the job or job card is complete.

## Technician analytics integration

The owner-only Analytics workspace reads active positive-hour Timesheet Line rows over a bounded
work-date range. It reports distinct Jobs by technician, technician/job days, averages per active
day and active week, and posted labour hours. Raw lines are required here because the Job Labour
summary stores only the first/latest work dates and cannot reproduce daily or weekly activity.
Repeated lines for the same technician and Job are de-duplicated within each displayed period.
The application shows the 20 October 2026 history boundary and never treats earlier dates as zero
activity. The analytics read does not write or infer Job lifecycle state.

## Synchronisation behaviour

The server-only endpoint is `POST /api/greentreetimesheetsync`. It requires both:

- `GREENTREE_TIMESHEET_SYNC_ENABLED=true`; and
- the scheduler secret in `X-GreenTree-Sync-Secret` with `{ "mode": "scheduled" }`.

For each mapped active Staff record, the synchroniser:

1. acquires a technician-specific lease in Azure Table Storage;
2. requests GreenTree `JCTimesheet/<employee>` records changed since that technician's checkpoint;
3. upserts the current positive-hour lines into Dataverse;
4. deactivates removed lines from changed timesheets;
5. recalculates affected technician/job summaries; and
6. advances the checkpoint only after all writes for that technician succeed.

A five-minute overlap is used on later runs to avoid missing changes at a checkpoint boundary. Upserts and alternate keys make overlapping and repeated runs safe. One technician failing does not stop the remaining technicians, and that technician's checkpoint is not advanced.

## Security

- GreenTree and Dataverse application credentials remain in the Static Web App settings and are never sent to the browser.
- `Service Operations GreenTree Sync` has organisation-level create, read and write access to both integration tables.
- `Service Operations` and `Service Operations - Office Admin` have organisation-level read access only.
- The synchroniser uses the dedicated GreenTree Dataverse application identity, not an interactive user's identity.

## Operations

Validate the schema without changing Dataverse:

```powershell
./scripts/manage-greentree-timesheet-schema.ps1 -Mode Verify -AuthenticationMode Auto
```

Run a read-only GreenTree preview:

```powershell
node ./scripts/preview-greentree-timesheet-import.mjs
```

Provision or repair the schema and role grants:

```powershell
./scripts/manage-greentree-timesheet-schema.ps1 -Mode Provision -AuthenticationMode Auto
```

Production imports are triggered through the deployed endpoint so they use the dedicated service identity and Azure checkpoint store. The initial history is loaded, but no recurring scheduler is enabled during the pilot. Every run must be checked for per-technician failures before the Job Card Review UI relies on newly changed summaries.

## Pause and rollback

Set `GREENTREE_TIMESHEET_SYNC_ENABLED=false` to stop future imports. Existing rows are integration-owned and do not alter GreenTree, jobs, job cards, or Staff. During the pilot, they can be retained for diagnosis or removed separately without changing operational job records.

