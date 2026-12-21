# Service Pricing Dataverse Schema

This document defines the persisted contract for packaged servicing prices. All tables use the
existing `gr_` publisher and should use the same ownership model as Pricing Items and Quotes.

## Deployment status

Provisioned on 23 October 2026 and reverified on 11 December 2026 in
`https://org0d4246d7.crm6.dynamics.com`, solution `ServiceOperationsNew`. Verification covered the
five tables, columns, relationships, package-price choice, pricing category additions, alternate key,
and organisation-depth privileges on the existing Service Operations role. Production contains one
Service Family, three models, three levels, six lines and three inheritance records. Integrity checks
found no orphans, invalid or inactive Pricing Item references, non-positive referenced prices,
invalid/duplicate inheritance, cycles or mixed-tax levels. The active generic `CUSTOMPART` Pricing
Item was added on 11 December 2026. No automatic Service Family seed records or migration are used.

## Pricing Item category additions

Add `Fluids` with value `122830006` and `Tyres` with value `122830007` to the `gr_category` choice
used by both Pricing Item and Quote Line (whether it is shared or table-local). Existing values must
not be renumbered. Fluids include engine oils, transmission oils,
hydraulic oils, and coolants; brake cleaner and chain lubricant remain Consumables.

Tyre Pricing Items additionally store tyre size, tyre type, supplier cost excluding GST, the date
that cost was recorded, and the margin percentage. Four variant records sharing one tyre size are
presented and edited as one grouped catalogue entry. The catalogue calculates each variant selling
price as `cost × (1 + margin ÷ 100)`. These fields remain empty for non-tyre catalogue items.

The Pricing catalogue also contains one active generic part item used by the Service Pricing editor:

| Name | Code | Category | Unit | Catalogue unit price ex GST | GST |
| --- | --- | --- | --- | ---: | --- |
| Parts | `CUSTOMPART` | Parts | each | $1.00 placeholder | Yes |

For this item only, a Service Level Line's description is the actual part name and its
`gr_UnitPriceOverride` is the price used by the package calculation. The catalogue price is not used
for custom-part calculations.

## Package price method choice

| Label | Value |
| --- | ---: |
| Calculated total | `122830000` |
| Fixed package price | `122830001` |
| Percentage discount | `122830002` |

## Service Family

Display name **Service Family**, plural **Service Families**, schema `gr_ServiceFamily`, entity set
`gr_servicefamilies`.

| Display name | Schema name | Type | Required | Notes |
| --- | --- | --- | --- | --- |
| Name | `gr_name` | Text (200) | Yes | Family name shown in the left editor rail |
| Sort order | `gr_sortorder` | Whole number | No | Optional future manual ordering |

## Service Family Model

Display name **Service Family Model**, plural **Service Family Models**, schema
`gr_ServiceFamilyModel`, entity set `gr_servicefamilymodels`.

| Display name | Schema name | Type | Required | Notes |
| --- | --- | --- | --- | --- |
| Name | `gr_name` | Text (200) | Yes | Model/range/equipment-group label |
| Service Family | `gr_ServiceFamily` | Lookup | Yes | Parent Service Family; cascade delete |
| Sort order | `gr_sortorder` | Whole number | Yes | Tag display order |

## Service Level

Display name **Service Level**, plural **Service Levels**, schema `gr_ServiceLevel`, entity set
`gr_servicelevels`.

| Display name | Schema name | Type | Required | Notes |
| --- | --- | --- | --- | --- |
| Name | `gr_name` | Text (200) | Yes | User-defined level name |
| Service Family | `gr_ServiceFamily` | Lookup | Yes | Parent family; cascade delete |
| Customer coverage | `gr_customercoverage` | Multiple lines | No | Customer-facing included work |
| Customer exclusions | `gr_customerexclusions` | Multiple lines | No | Customer-facing exclusions |
| Price method | `gr_pricemethod` | Choice | Yes | Package price method; default Calculated |
| Fixed price | `gr_fixedprice` | Currency | No | Used only by Fixed package price |
| Discount percent | `gr_discountpercent` | Decimal | No | 0–100; used only by Percentage discount |
| Sort order | `gr_sortorder` | Whole number | Yes | Tab order |

## Service Level Line

Display name **Service Level Line**, plural **Service Level Lines**, schema `gr_ServiceLevelLine`,
entity set `gr_servicelevellines`.

| Display name | Schema name | Type | Required | Notes |
| --- | --- | --- | --- | --- |
| Name | `gr_name` | Text (200) | Yes | Short service-line name |
| Service Level | `gr_ServiceLevel` | Lookup | Yes | Owning level; cascade delete |
| Pricing Item | `gr_PricingItem` | Lookup | Yes | Live catalogue source; restrict deletion |
| Description | `gr_description` | Multiple lines | No | Service-specific wording |
| Quantity | `gr_quantity` | Decimal | Yes | Must be greater than zero in the app |
| Unit price override | `gr_unitpriceoverride` | Currency | No | Required by the app for `CUSTOMPART`; ignored for normal catalogue items |
| Sort order | `gr_sortorder` | Whole number | Yes | Line display order |

Do not copy category, unit or GST onto this table. Normal line prices remain live Pricing Item
values; only `CUSTOMPART` uses the optional line price override. The resolved package price is
snapshotted when the package is inserted into a Quote.

## Service Level Inheritance

Display name **Service Level Inheritance**, plural **Service Level Inheritances**, schema
`gr_ServiceLevelInheritance`, entity set `gr_servicelevelinheritances`.

| Display name | Schema name | Type | Required | Notes |
| --- | --- | --- | --- | --- |
| Name | `gr_name` | Text (200) | Yes | Readable relationship name |
| Service Level | `gr_ServiceLevel` | Lookup | Yes | Receiving level; cascade delete |
| Inherited Level | `gr_InheritedLevel` | Lookup to Service Level | Yes | Source level; restrict delete |
| Sort order | `gr_sortorder` | Whole number | Yes | Inheritance evaluation/display order |

Application validation requires both levels to belong to the same Service Family and rejects cycles.
Add an alternate key across Service Level and Inherited Level to prevent duplicate direct links.

Quote Lines intentionally do not gain Service Family or Service Level lookups. Package insertion
uses the existing Quote Line snapshot fields so historical quotations remain independent of later
service-pricing changes.

## Security and route

The current deployment uses the existing Service Operations role, which has organisation-depth CRUD
on all five Service Pricing tables. A read-only production inspection on 8 December 2026 confirmed
five shared Read grants and all 25 non-read mutation/link grants; the dedicated manager role does not
yet exist. No manager-only Dataverse role is enforced. The deployed
`/service-pricing` route is visible to Full Access and Service Coordinator users. A local application
release candidate restricts the navigation, route and actions to Full Access, but this is not a
Dataverse security boundary. Create, update and delete must be restricted consistently in both the
app and Dataverse before broad release.
See [Service Pricing V3 release readiness](features/SERVICE_PRICING_V3_RELEASE_READINESS.md).

The prepared target contract uses `Service Operations - Service Pricing Manager` for organization
Create, Read, Write, Delete, Append and Append To on the five package tables. The shared `Service
Operations` role retains only organization Read so Service Coordinators can select approved packages
in Quotes. The access script assigns approved managers before removing shared mutation privileges
and refuses Apply without an explicit manager email.

Validate the deployment definition without connecting:

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts/manage-service-pricing-schema.ps1 -ValidateDefinition
```

Use `-Mode Provision` through the normal controlled Dataverse deployment process, then run
`-Mode Verify`. When multiple Microsoft identities are available, pass the intended account with
`-UserName`. Schema provisioning creates the five tables, adds the Fluids and Tyres choices to Pricing Item and
Quote Line, and grants only organization Read on the five package tables to the shared Service
Operations role. It never restores shared mutation privileges.

Validate and inspect the manager boundary without changing Dataverse:

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts/manage-service-pricing-access.ps1 -ValidateDefinition
powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts/manage-service-pricing-access.ps1 -Mode Inspect -UserName manager@liftrucks.co.nz
```

After the Full Access manager list is reviewed and the application release is scheduled, the
controlled operator can use `-Mode Apply -ManagerEmails ...` and then independently run `-Mode
Verify` with the same manager list. Apply changes live security and must not be run as an ordinary
development check.
