# Service Operations user guides

Welcome to the user guide for Service Operations.

These guides explain the everyday tasks available to your assigned role. The options you see may
be different from another person's because access is matched to the work each person performs.

## Why Service Operations was created

Service Operations is replacing disconnected spreadsheets and manual hand-offs with one controlled
record of each Job. It is intended to:

- reduce duplicate entry, missed Jobs and Job Number conflicts;
- keep the Job, Customer, Site, Contact and Equipment information connected;
- make it clear who created or changed a record and what still needs attention;
- automate reliable steps such as permanent Job Number allocation and TimeCloud entry creation;
- show GreenTree and TimeCloud status in the same place as the Job; and
- provide a consistent process that can be introduced to other branches and workflows over time.

The Auckland Job Book is the first spreadsheet process moving into the app. The rollout is staged so
the new process can be supported and improved before any other branch changes its existing process.

## Auckland Job Book migration

From **Wednesday 21 October 2026**, Auckland will use Service Operations instead of the Job Book
spreadsheet. Waikato, Hastings and Christchurch will continue using their existing processes until
a separate change is announced.

- [Auckland Job Book migration](Auckland-Job-Book-Migration)
- [Getting started and signing in](Getting-Started-and-Signing-In)
- [Job Book Admin guide](Job-Book-Admin-Guide)
- [Office Admin guide](Office-Admin-Guide)
- [Customers, Sites and Contacts](Customers-Sites-and-Contacts)
- [Equipment guide](Equipment-Guide)
- [REGO management](REGO-Management)
- [Customer servicing and machine hours](Customer-Servicing-and-Machine-Hours)
- [Service Coordination](Service-Coordination)
- [Office Job Card review](Office-Job-Card-Review)
- [Private Analytics](Private-Analytics) — currently visible only to George Robson's Full Access account

## New in V3

- Operational Job status is now workflow-controlled: confirmed dispatch, technician returns and
  final office processing move a Job through Staging, With Technician, Completion Review and
  Complete.
- Service Coordination has a separate **Workflow exceptions** view for GreenTree Closed or
  Finalised Jobs whose operational workflow still needs attention.
- Authorised Job Card reviewers can use **Reconcile Job statuses** to retry safe workflow transitions
  after evidence is already present.
- Customer Servicing can sort independently by Hours remaining or Due date and export the filtered
  schedule to CSV.
- The separate **REGO** register groups road-registered Equipment by renewal condition, records a
  guarded new expiry and copies the complete action list for email.
- When all required cards for an A/B/C Service are submitted, valid consistent service hours/date
  update servicing immediately as **Awaiting office review**; final office processing still marks
  the Job Complete.
- Submitted and completed Job Card readings, plus verified historical GreenTree Job readings,
  contribute to machine hours and average-usage forecasting.
- Open jobs can be filtered by technician and exported to CSV with GreenTree labour hours and the
  latest labour date, making missing Job Card follow-up more focused.
- New and resent technician Job Card links are valid for 14 days. Existing links keep the expiry
  saved when they were created.

## Important rules

- Search before creating a Job, Customer, Site or Equipment record.
- Check every Job carefully before selecting **Add to Job Book**. A permanent Job Number cannot be
  deleted, reused or undone after it has been allocated.
- Do not create a second Job while the first save or TimeCloud upload is still pending.
- Most GreenTree Equipment is present, but some Equipment may still need its Customer and Site
  relationship set. Search before creating records and never duplicate existing Equipment.
- New Site addresses must be selected from the verified New Zealand address suggestions. Results can
  take a few seconds to appear; free-text manual addresses cannot be saved.
- Bulk Job creation and Site Check creation are not available in this release.
- TimeCloud creation is live in production mode. Its status is automatic and read-only.
- Operational Job status is also read-only in ordinary Job editing. Use dispatch, Job Card review and
  reconciliation rather than trying to override it.

## Need help?

Report problems as soon as possible. Include what you were trying to do, what happened and the
exact message shown on screen.

To include a screenshot on Windows, hold **Windows key + Shift + S**, select the affected area,
then paste the screenshot into your support email. Never include a password or verification code.

> These pages are user instructions. Technical architecture, security controls and rollout records
> remain in the main Service Operations repository.

_Last reviewed: 18 December 2026._
