# Service Coordination

This guide is for **Full Access** and **Service Coordinator** users. Service Coordination is the
working list for Jobs that coordinators actively manage. It is not the complete numbered Job Book.

## Choose the right view

| View | What it contains |
| --- | --- |
| **Home branch** | Managed Jobs for your configured home branch. |
| **All branches** | Managed Jobs across the available operating branches. |
| **My watchlist** | Managed Jobs you personally selected with **Watch**. |
| **Workflow exceptions** | Managed Jobs that GreenTree says are Closed or Finalised but whose Service Operations workflow is not Complete. |

GreenTree Closed and Finalised Jobs are excluded from the normal worklist. Use **Workflow
exceptions** when the GreenTree and Service Operations states do not agree; do not leave terminal
GreenTree Jobs mixed into day-to-day work.

## Understand Job status

Operational status is controlled by the workflow and is read-only in the normal Job editor and
Service Coordination table.

| Status | Meaning | What moves it forward |
| --- | --- | --- |
| **Staging** | The Job is being prepared and has not been dispatched. | A confirmed technician dispatch. |
| **With Technician** | The Job has been sent to its current required technician or technicians. | All current required Job Cards are received or formally withdrawn. |
| **Completion Review** | Technician evidence has returned and office processing must be finished. An A/B/C Service may already show provisional hours/date in servicing as **Awaiting office review**. | Every current required Job Card is processed and its completion evidence passes the checks. |
| **Complete** | The operational workflow has finished. | No further status action is required. |

Changing ordinary Job details does not change status. GreenTree status is separate and does not
complete a Job in Service Operations.

For classified A/B/C Service work, the final required technician submission can update the reported
service date, service hours and machine Last Known Hour Meter before office processing finishes.
This removes a false overdue warning promptly, but it does not mark the Job Complete. Missing or
conflicting readings leave servicing unchanged and require office review.

## Add, stop managing, and watch work

- A Job created in Service Coordination is managed automatically.
- Eligible Jobs created from the Customer Dashboard are also added to the managed worklist.
- Use **Add to Service Coordination** in Job Book to start coordinating an eligible numbered Job.
- Use **Stop managing** to remove a numbered Job from the worklist without deleting its number,
  assignment, schedule, evidence or history.
- Use **Watch** for a personal shortcut. Removing a watch does not stop managing the Job.

## Work through a workflow exception

1. Open **Workflow exceptions** and find the Job.
2. Check its Job type, Equipment, assignments and Job Card history.
3. Open **Job Card reviews** to confirm whether all current technician returns have been received and
   processed.
4. Correct missing classification or evidence through the appropriate workflow. Do not try to type a
   replacement status into the Job.
5. Use **Reconcile Job statuses** in Job Card reviews when the evidence is already correct but the
   operational status has not caught up.
6. Refresh Service Coordination and recheck **Workflow exceptions**.

If the Job remains, report its Job Number, current operational status, GreenTree status and the
reconciliation result.

Some older A/B/C Service Jobs predate the current automatic completion workflow. An administrator
may repair these through the controlled historical reconciliation only when the exact GreenTree
meter and positive posted labour agree. Coordinators should still use the normal reconciliation
action first and should not treat GreenTree Closed by itself as permission to mark a Job Complete.
The approved 18 December 2026 historical batch repaired 56 exact matches and deliberately retained
12 exceptions whose labour or meter provenance was insufficient.

See [Office Job Card review](Office-Job-Card-Review) for submission processing and reconciliation.

Back to [Service Operations user guides](Home)

_Last reviewed: 18 December 2026._
