# Service Pricing Architecture

## Purpose

Service Pricing is the manager-facing editor for reusable packaged servicing. A Service Family
groups equipment models that share servicing content. Each family owns configurable Service Levels,
and each level combines live Pricing Items, customer wording, inheritance, and a package-price rule.

It is deliberately separate from the Quotes register. The editor exposes the internal build-up;
the implemented Quote action copies one customer-facing packaged Service line as a snapshot.

## Release status — 8 December 2026

The core editor, atomic persistence and Quote snapshot workflow are implemented, the production
schema and current records pass read-only integrity checks, and the production build and focused
tests pass. The feature is suitable for a controlled named-manager pilot, but not unrestricted V3
use. The deployed V3 route is visible to Full Access and Service Coordinator users and relies on
organisation-depth CRUD from the shared Service Operations role. A local release candidate now
limits administration to Full Access, adds ETag-protected update/delete, guards edited drafts and
rejects mixed-GST packages and blank overrides. An Inspect-first access script now prepares the
matching Dataverse boundary, but it has not been applied or deployed.

The authoritative decision, evidence, pilot controls and full-release gates are in
[Service Pricing V3 release readiness](../features/SERVICE_PRICING_V3_RELEASE_READINESS.md).

## Domain model

- **Service Family** — a named package family such as `Komatsu FG18–30`.
- **Applicable Model** — a model or equipment-group label shown as a tag on the family.
- **Service Level** — a user-named service such as A, B, C, Checkover, 500h, or 2000h.
- **Service Level Line** — a Pricing Item reference plus service-specific quantity and description.
- **Service Level Inheritance** — a directed link from one level to another level in the same family.

Level names and inheritance are configuration, not hard-coded A/B/C logic. A level may inherit more
than one other level. The client prevents self-reference and directed cycles. When the same source
line is reachable through multiple inheritance paths it is included once; separate source lines are
not merged merely because they reference the same Pricing Item.

## Pricing and presentation rules

- Pricing Item category, unit, GST flag, and unit price remain live catalogue values.
- Quantity and service-specific wording belong to the Service Level Line.
- Unlisted parts use the active Pricing Item whose code is `CUSTOMPART`. The line description is the
  real part name; quantity is the count; and `gr_UnitPriceOverride` stores that service level's
  ex-GST unit price. The editor provides a direct **Add custom part** action and refuses to save a
  blank part name or unit price. This retains the required Pricing Item relationship and keeps
  calculated totals accurate without creating a permanent catalogue record for every one-off part.
- Inherited lines are visible and locked in the receiving level.
- Package pricing supports calculated total, fixed override, and percentage discount.
- Customer coverage and exclusions belong to each Service Level.
- A customer-facing quote must show one Service line with quantity 1 and the package price. Internal
  parts, labour hours, component prices, and discounts remain hidden.
- Once inserted into a Quote, description, unit, package price, category, and GST become ordinary
  Quote Line snapshot fields. Later catalogue or package changes must not rewrite the Quote.

## Persistence and save integrity

The page loads the five service-pricing tables in parallel under one account/environment-scoped
Operational Data Client key, then joins them in memory. The Pricing catalogue uses its existing
shared query key so Pricing, Quotes, and Service Pricing see the same cached catalogue result.

Saving replaces the selected family's child graph in one Dataverse `$batch` change set. Client-made
GUIDs allow the newly created inheritance records to refer to newly created Service Levels inside
that atomic operation. An existing family keeps its family identity; child identities are replaced.
Deleting a family also uses one atomic change set. Each operation is capped below the Dataverse batch
limit. The local release candidate preserves the family ETag and sends `If-Match` on the parent
update/delete inside the same change set. A stale editor receives a reload-and-review conflict and
the atomic child changes are not retained.

## Access boundary

The application editor is a Full Access-only capability. Service Coordinators still need read access
to the five package tables because the Quote editor consumes approved packages; they do not need to
create, update, delete or link package configuration. The prepared Dataverse contract therefore:

- keeps organization Read on all five tables in the shared `Service Operations` role;
- grants organization Create, Read, Write, Delete, Append and Append To on the five tables to
  `Service Operations - Service Pricing Manager`; and
- removes the other 25 package-table privileges from the shared role only after every explicitly
  approved manager has the dedicated role.

`scripts/manage-service-pricing-access.ps1` defaults to read-only Inspect mode. Apply requires at
least one explicit manager email and finishes with verification. The manager list must match the
Full Access application-role list; the script deliberately does not infer that cross-system policy.
System Administrators retain their Dataverse administrative authority independently of this feature
role.

## Quote integration

The canonical Quote editor loads Service Families alongside its other optional editor support. A
failure to load Service Pricing does not block ordinary Quote editing. **Add packaged service** opens
an inline selector for family and level, shows the applicable-model tags, customer coverage,
exclusions, and current package price, then creates one ordinary editable Quote Line snapshot:

- Category: Service
- Quantity: 1
- Unit: Service
- Unit price: current package price ex GST
- Description: family/level title plus customer coverage and exclusions

The snapshot deliberately has no Pricing Item lookup and no Service Level lookup. This prevents
later catalogue or package changes from rewriting a saved Quote and keeps internal parts, labour
hours, and discount calculations out of customer-facing Quote content.

The `/service-pricing` editor, live catalogue calculations, inheritance rules, package overrides,
navigation, persistence API, and Quote package insertion are implemented.

The Dataverse schema was provisioned in the production Service Operations environment on 23 October
2026 and reverified on 8 December 2026. Production now contains one manager-created family; there is
no automatic seed or migration process.

## Related files

- [`../../src/alpha/service-pricing/ServicePricingScreen.tsx`](../../src/alpha/service-pricing/ServicePricingScreen.tsx)
- [`../../src/alpha/service-pricing/servicePricingRules.ts`](../../src/alpha/service-pricing/servicePricingRules.ts)
- [`../../src/alpha/service-pricing/services/servicePricingApi.ts`](../../src/alpha/service-pricing/services/servicePricingApi.ts)
- [`../../src/alpha/quotes/utils/quoteServicePackage.ts`](../../src/alpha/quotes/utils/quoteServicePackage.ts)
- [`../../scripts/manage-service-pricing-access.ps1`](../../scripts/manage-service-pricing-access.ps1)
- [Service pricing Dataverse schema](../service-pricing-dataverse-schema.md)
- [V3 release readiness](../features/SERVICE_PRICING_V3_RELEASE_READINESS.md)
- [Quotes architecture](quotes.md)
