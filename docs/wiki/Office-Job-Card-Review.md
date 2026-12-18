# Office Job Card review

This guide is for **Full Access**, **Service Coordinator**, and **Office Admin / Job Card Admin**
users processing technician Job Card submissions. Job Book Admin and Job Book Only do not have this
access. Reviewing a single Job Card records the office workflow. The Job closes only after every
current required card is processed and its latest dated meter evidence passes the completion checks.
Review does not send information to GreenTree automatically.

Some recovery controls, including **Resume entry**, office corrections and **Technician returns**,
appear only when the shared Job Card service supports them. Their absence is a release capability
boundary, not proof that no recovery or missing-return case exists.

## Understand the queues

Open **Job Card reviews** and select the required stage:

| Stage | Meaning |
| --- | --- |
| **Open jobs** | Numbered Jobs sent to technicians and still awaiting a Job Card. GreenTree Closed or Finalised Jobs are excluded. |
| **Submitted** | Job Cards received and ready for office processing. |
| **Needs follow-up** | Cards whose GreenTree entry has started or that need more information. |
| **Completed** | Cards whose office processing has a final recorded outcome. |

Use search and filters to find a Job Number, Customer, technician, Job type, attention item or office
administrator. Refresh before acting if another person may be working in the same queue.

## Export a technician's open Jobs

Use **Export CSV** on **Open jobs** when a technician needs a list of the Job Cards still expected
from them.

1. Select the technician. Add a Job type, Customer or search filter when the list needs to be
   narrower.
2. Wait until the complete Open jobs list has loaded. Export stays unavailable while loading is
   incomplete or the queue has an error, so a partial list is not sent by mistake.
3. Select **Export CSV** and send the downloaded file to the technician after checking it.

The file follows the current filters and displayed sort order. It includes the Job Number, sent
date/time, Job type and progress, Equipment details, Customer/Site, work required and technician.
It also includes the technician's GreenTree labour status, total recorded hours and latest labour
date. **No labour recorded** means no matching labour has been found for that technician; it does
not prove that the Job is finished or that another technician has not worked on it.

New and resent Job Card links are valid for **14 days**. An older link keeps the expiry saved when
it was created. If Open jobs shows **Expired link — resend needed**, use the normal resend workflow;
opening or exporting the queue does not extend the link or send an email.

## Review the submitted evidence

Open a card from **Submitted** and check:

- Job Number, Customer, Site, Equipment and technician;
- work performed and work still required;
- time, travel, parts and notes;
- safety and further-work flags;
- hour-meter reading, when supplied; and
- photos or other submitted evidence.

The technician's original submission is retained. Office notes and corrections do not rewrite that
original evidence.

Use **Save all documentation** when a complete offline record is required. The download can include
the completed Job Card PDF and original photos in one ZIP. Downloading does not complete the review.

## Start GreenTree entry

1. Select **Start GreenTree entry**.
2. Confirm the action.
3. Enter the card in GreenTree using the submitted evidence.

Starting records who began the work and when. It coordinates the shared queue but does not lock the
card, so always refresh and check the latest activity before completing it.

## Record follow-up

Select **Needs follow-up** when information or another action is required before GreenTree entry can
be completed. Enter a clear note explaining:

- what is missing or uncertain;
- who needs to respond; and
- what must happen next.

This saves an office note; it does not send a message automatically. When the issue is resolved and
**Resume entry** is available, select it. Earlier notes remain in Activity history.

Use **Record office correction** to append an audited explanation of an office correction and who
confirmed it. This does not alter the technician's original Job Card or update GreenTree.

## Mark office processing complete

Use **Mark complete** only after GreenTree entry is genuinely complete.

1. Recheck the submitted evidence and office notes.
2. Enter the optional GreenTree reference when available.
3. Confirm **Mark complete**.

This moves the card to **Completed** and records who completed it and when. It cannot be reopened in
this workflow. When all current required cards are processed, the server selects the latest dated
submitted reading, checks that the Job still belongs to the same Equipment, and rejects different
readings on the same latest date. It then marks the Job Complete, saves that reading as Actual, and
updates the machine's Last Known Hour Meter in one transaction when Equipment does not already hold
a newer reading. This does not send data to GreenTree.

For a classified A/B/C Service Job, the system acts sooner after the final required technician
submission. A valid consistent dated meter is published provisionally while the Job moves to
Completion Review. Servicing then shows the reported service and recalculated due point as
**Awaiting office review**; the Job is not Complete and has no completion date yet. This prevents a
machine remaining falsely overdue while office staff enter the work in GreenTree. Different readings
for the same latest date, missing dates or an Equipment mismatch do not update servicing and must be
resolved in review.

For a Service Job, Checkover/A/B/C must already be saved on the Job. A completed A/B/C Job then
appears in servicing history and advances the derived maintenance recommendation; no manual service
baseline or Equipment Service Plan baseline is written. Checkover updates meter history only. A card
with hours but no valid submitted reading date, an Equipment mismatch, or a same-day meter conflict
stays in Completion Review and needs reconciliation; the application does not invent a date.

The older **Retry Job meter update** control belongs to the separately gated early Job-only meter
writer. It may still appear for an existing pending/failed early-write approval, but terminal
all-cards completion no longer depends on that feature being enabled.

## Reconcile operational Job statuses

Use **Reconcile Job statuses** when Job Card evidence is already present but one or more Jobs have
not moved to Completion Review or Complete. The action checks a bounded group of records with the
same current technician-roster, evidence and concurrency rules used by normal processing.

The result reports:

- **completed** — Jobs safely moved to Complete;
- **moved to review** — Jobs safely moved to Completion Review;
- **failed** — Jobs that still need evidence or individual investigation; and
- **more remain** — another bounded group is available, so run the action again after reviewing the
  current result.

Reconciliation does not edit Job Card evidence, invent meter readings or override a conflict. A
failed Job remains available for investigation. Check **Workflow exceptions** in Service
Coordination when GreenTree is Closed or Finalised but the operational Job is still incomplete.

## Technician returns

When available, expand **Technician returns** to see whether each assigned technician's card is:

- Received;
- Awaiting card;
- Expired link — resend needed;
- Withdrawn; or
- No matching card sent.

Refresh the list before deciding that a submission is missing.

## Concurrent changes

If the app says another administrator changed the card, keep your draft open, select **Refresh
review**, read the saved change and then decide whether your action is still required. Do not try to
overwrite the other person's work.

## Report a problem

Include the Job Number, queue stage, action attempted, exact message and a screenshot. Hold
**Windows key + Shift + S**, select the affected area, then paste it into your support email.

Back to [Office Admin guide](Office-Admin-Guide) · [Service Operations user guides](Home)

_Last reviewed: 18 December 2026._
