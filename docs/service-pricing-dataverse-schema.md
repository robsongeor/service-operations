# Service Pricing Dataverse Schema

This document defines the persisted contract for packaged servicing prices. All tables use the
existing `gr_` publisher and should use the same ownership model as Pricing Items and Quotes.

## Deployment status

Provisioned and fully verified on 23 October 2026 in
`https://org0d4246d7.crm6.dynamics.com`, solution `ServiceOperationsNew`. Verification covered the
five tables, columns, relationships, package-price choice, Fluids category additions, alternate key,
and organisation-depth privileges on the existing Service Operations role. No Service Family seed
records were created; the editor intentionally starts empty.

## Pricing Item category addition

Add `Fluids` with value `122830006` to the `gr_category` choice used by both Pricing Item and Quote
Line (whether it is shared or table-local). Existing values must not be renumbered. Fluids include engine oils, transmission oils,
hydraulic oils, and coolants; brake cleaner and chain lubricant remain Consumables.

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
| Sort order | `gr_sortorder` | Whole number | Yes | Line display order |

Do not copy category, unit, unit price, or GST onto this table. Those are deliberately read live from
Pricing Item until a package is inserted into a Quote.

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

The current rollout uses existing Service Operations access; no new app role is enforced yet. The
route is `/service-pricing`. A later rollout may restrict create/update/delete permissions to Service
Operations Managers without changing the stored model.

Validate the deployment definition without connecting:

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts/manage-service-pricing-schema.ps1 -ValidateDefinition
```

Use `-Mode Provision` through the normal controlled Dataverse deployment process, then run
`-Mode Verify`. When multiple Microsoft identities are available, pass the intended account with
`-UserName`. Provisioning creates the five tables, adds the Fluids choice to Pricing Item and
Quote Line, and grants organisation-depth table privileges to the existing Service Operations role.
