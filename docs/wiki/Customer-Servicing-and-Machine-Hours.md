# Customer servicing and machine hours

This guide is for **Full Access** and **Service Coordinator** users who plan servicing from the
Customer Dashboard or the Servicing register.

## Customer Dashboard Servicing tab

Open a Customer and select **Servicing**. Use the status filters to separate:

- **Active servicing** — machines included in servicing calculations and work queues;
- **Not active** — retained machines that are deliberately excluded from servicing work; and
- **Not configured** — machines that still need an explicit servicing decision.

Search or filter by Site and ownership. Select machines only when you need to change their servicing
status.

## Sort and export the schedule

The final column can be sorted independently by **Hours remaining** or **Due date**. The active
choice appears in bold; select it again to reverse the order.

Select **Export filtered CSV** to download the rows currently shown, in their displayed order. The
file contains:

- Fleet Number and Serial Number;
- Make and Model;
- Last Known Hour Meter and its recorded date;
- Next Service and its due hours/date; and
- Hours Remaining.

The export follows the current Customer, servicing-status, search, Site and ownership filters.

## Where the hours come from

The app prefers trusted dated readings recorded against Jobs. A reading from the final processed Job
Card can update both that Job and the machine's Last Known Hour Meter. Verified historical GreenTree
Job-story readings can also contribute to the displayed latest reading and average-usage forecast.
The Equipment value is used as a fallback when there is no newer trusted Job reading.

Job History shows the reading saved against each individual Job. It is therefore normal for an older
Job to show a lower value than the machine's current Last Known Hour Meter.

Average Machine Usage uses dated trusted readings rather than a manually entered average. More
valid readings over a useful time span improve confidence. Missing, conflicting or implausible
readings are not silently treated as normal usage.

## Read the servicing status

The Servicing screen shows **Hours** and **Date** separately:

- green means the limit is currently okay;
- yellow means it is due soon;
- red means it is due or overdue; and
- grey means that limit cannot be calculated from the available setup or evidence.

A machine can have different colours for Hours and Date because the two limits are evaluated
independently. The first limit reached determines when attention is required.

## Use the rolling 52-week planner

Open **52-week planner** from the Servicing header. It opens on the current week and shows the next
calculated Service visit for Active Servicing machines. Use it to spot quiet and overloaded weeks,
then open the listed Equipment or Job when work needs to be brought forward or rescheduled.

The planner is a capacity view. It does not change a due date, create speculative repeat Jobs or
rewrite maintenance history by itself.

Back to [Service Operations user guides](Home) · [Equipment guide](Equipment-Guide)

_Last reviewed: 18 December 2026._
