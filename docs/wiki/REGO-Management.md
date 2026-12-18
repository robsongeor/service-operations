# REGO management

This guide is for **Full Access** and **Service Coordinator** users monitoring registration expiry.

## Review the renewal queue

Open **REGO** from the main menu. The register shows Road Registered Equipment only.

- **Action Required** combines expired, due-soon and missing-expiry records.
- **Due Soon** and **Expired** isolate renewals by date.
- **Missing Expiry** identifies Equipment needing setup.
- **Current** shows registrations outside the warning window.
- **All** shows the complete eligible population.

Search by fleet/serial, make/model, registration number, expiry, Customer or Site. Select the REGO,
Customer or REGO Expiry heading to sort; select the active heading again to reverse it.

## Record a renewal

1. Select **Record renewal** beside the Equipment.
2. Check the Customer, Site and current expiry.
3. Confirm or correct the registration number.
4. Enter the new REGO expiry and select **Save renewal**.

The new expiry must be later than the current expiry. If somebody changed the Equipment after the
register loaded, the save is stopped; reload and review the latest record before trying again.

REGO renewal updates the Equipment registration number and expiry only. It does not create or
complete a Job, change WOF history or send anything to NZTA.

## Configure and copy the action list

Open **Settings** to choose how many days before expiry count as Due Soon. The value is remembered
for your signed-in browser account.

Select **Copy Action Required REGOs** to copy every expired, due-soon and missing-expiry record as an
email-ready table. The copied population is not reduced by the current tab or search. Review the
table before pasting or sending it; copying does not change Dataverse.

Back to [Service Operations user guides](Home) · [Equipment guide](Equipment-Guide)

_Last reviewed: 18 December 2026._
