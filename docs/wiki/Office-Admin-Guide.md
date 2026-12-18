# Office Admin guide

This guide is for people assigned the **Office Admin** role. In the app this access profile is also
called Job Card Admin. The Auckland spreadsheet migration begins on **Wednesday 21 October 2026**.
Full Access and Service Coordinator users share the Job Card review capability; Job Book Admin and
Job Book Only users do not.

## What this role can do

Office Admins can:

- create and correct Auckland Job Book entries;
- select the initial mechanic and email the assigned technician from an eligible Job Book row;
- monitor GreenTree and TimeCloud status;
- review submitted Job Cards and record office processing;
- view Quotes; Jess can also create and edit Quotes through her separately assigned Quote Creator access; and
- view Customers and Equipment and use the permitted Job Book master-data actions, including current
  road-use/compliance status, registration number, WOF expiry and REGO expiry.

Office Admins cannot:

- schedule operational work;
- use Service coordination;
- manually close the operational Job outside the all-required-cards-processed workflow; or
- delete a Job or manually change a permanent Job Number.

Equipment compliance editing does not permit changing WOF inspection history, last-WOF-completed
evidence, maintenance programmes/baselines, meter history, ownership, Equipment state or deletion.

## Create a Job

Use the same Auckland creation workflow described in the [Job Book Admin guide](Job-Book-Admin-Guide):

1. Search Job Book first.
2. Select **Auckland**, then **+ New entry**.
3. Select and verify Equipment, Customer, Site, address and Contact.
4. Use **+ Add new site** or **+ Add new contact** when the correct record does not exist.
5. Select the required Job type: **Service**, **Breakdown**, **Transport**,
   **Workshop/Prep** or **Other**. For Service, also select **Checkover**, **A**, **B** or **C** in
   the field beside it. The create drawer does not show the maintenance schedule.
6. Enter the description, initial mechanic and Customer PO.
7. Recheck everything and select **Add to Job Book** once.
8. Wait for the permanent Job Number and TimeCloud status.

Most GreenTree Equipment is already present, but some machines may not yet be linked to a Customer
and Site. Many Customers and Sites may also need to be created during the initial rollout. Search
before creating records and do not duplicate existing Equipment. New Site addresses must be selected
from the verified New Zealand address suggestions; allow a few seconds for results to appear because
manual free-text addresses cannot be saved.

> **Creating a Job is irreversible.** The allocated Job Number cannot be deleted, reused or undone.
> An eligible Void action retains the number and history; it does not remove the Job.

TimeCloud now runs in production mode. It shows **Uploading…** while the automatic request is
running, **Entered** after TimeCloud confirms the production entry and **Error** only when the
request fails. The Service Operations Job is already saved if TimeCloud shows Error, so report it
instead of creating another Job.

## Email the assigned technician

The email action is available only when the numbered Job has an assigned technician with a valid
email address.

1. Find the Job Book row and check the assigned technician.
2. Select the email action.
3. Review the recipient, subject and Job details.
4. Add email-only comments when needed.
5. Send once and wait for the delivery result.

Sending the email does not change the Job status, GreenTree status or TimeCloud status.

## Review Job Cards

Open **Job Card reviews**. The queue is divided into:

- **Open jobs** — numbered Jobs sent to technicians and awaiting submission;
- **Submitted** — technician Job Cards ready for office entry;
- **Review** — cards being processed or needing follow-up; and
- **Completed** — office processing history.

On **Open jobs**, filter to a technician and select **Export CSV** to create the list you can send
them. The export contains the currently filtered and sorted Jobs together with that technician's
GreenTree labour status, total labour hours and latest labour date. Wait for all Open jobs to load;
the button stays unavailable when the queue is incomplete or has an error. Newly created or resent
Job Card links remain valid for 14 days; existing links keep their previously saved expiry.

For a submitted card:

1. Open the submission and check the Job, technician, work details, hours, notes and attachments.
2. Select **Start GreenTree entry** when you begin processing it.
3. Record a correction, request clarification or place it on hold when necessary. Include a clear
   office note.
4. When GreenTree entry is genuinely complete, use the completion action and provide any requested
   reference or hour-meter confirmation.

When every current required Job Card for a classified A/B/C Service is submitted, a valid consistent
dated meter immediately updates the provisional service history and can advance the machine's Last
Known Hour Meter. Servicing labels it **Awaiting office review**; the Job remains in Completion
Review with no completion date while you finish GreenTree entry. Conflicting or missing readings do
not change servicing. When every required card is office-processed, the system confirms the evidence
and can close the operational Job. Office processing does not itself send information to GreenTree.

For Job Book corrections, also check the Job Type in **Edit entry**. Service requires the correct
Checkover/A/B/C subtype. WOF and Site Check remain in their specialist workflows; changing Job Type
does not change operational status, scheduling or Job Card evidence.

If evidence is already present but Jobs have not caught up, select **Reconcile Job statuses** from
the Job Card reviews header. Read the completed, moved-to-review and failed counts, then investigate
failures rather than changing Job status manually. Select it again only when the result says more
records remain or after the missing evidence has been corrected.

See [Office Job Card review](Office-Job-Card-Review) for the complete queue, evidence, follow-up,
automatic meter processing and completion workflow.

## GreenTree and TimeCloud status

- Select a Job Book row's **GT Status** button to perform a fresh GreenTree check.
- TimeCloud status is automatic and read-only: **Uploading…**, **Entered** or **Error**.
- Do not create another Job to resolve a status error.

## Current limitations

- Bulk Job creation is not available.
- Site Check creation is not available from this workflow.
- Only Auckland is migrating from the spreadsheet in this rollout.

## Report an issue

Report problems as soon as possible. Include what you were trying to do, what happened, the Job
Number and the exact message. Hold **Windows key + Shift + S**, select the affected area, then paste
the screenshot into your email.

Back to [Service Operations user guides](Home) · [Auckland Job Book migration](Auckland-Job-Book-Migration) · [Customers, Sites and Contacts](Customers-Sites-and-Contacts) · [Office Job Card review](Office-Job-Card-Review)

_Last reviewed: 18 December 2026._
