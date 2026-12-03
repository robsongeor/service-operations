# Service Pricing Architecture

## Purpose

Service Pricing is the manager-facing editor for reusable packaged servicing. A Service Family
groups equipment models that share servicing content. Each family owns configurable Service Levels,
and each level combines live Pricing Items, customer wording, inheritance, and a package-price rule.

It is deliberately separate from the Quotes register. The editor exposes the internal build-up;
the future Quote action will copy one customer-facing packaged Service line as a snapshot.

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
limit.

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

The Dataverse schema was provisioned and verified in the production Service Operations environment
on 23 October 2026. It contains no seeded families; managers create the required families through the
editor.

## Related files

- [`../../src/alpha/service-pricing/ServicePricingScreen.tsx`](../../src/alpha/service-pricing/ServicePricingScreen.tsx)
- [`../../src/alpha/service-pricing/servicePricingRules.ts`](../../src/alpha/service-pricing/servicePricingRules.ts)
- [`../../src/alpha/service-pricing/services/servicePricingApi.ts`](../../src/alpha/service-pricing/services/servicePricingApi.ts)
- [`../../src/alpha/quotes/utils/quoteServicePackage.ts`](../../src/alpha/quotes/utils/quoteServicePackage.ts)
- [Service pricing Dataverse schema](../service-pricing-dataverse-schema.md)
- [Quotes architecture](quotes.md)
