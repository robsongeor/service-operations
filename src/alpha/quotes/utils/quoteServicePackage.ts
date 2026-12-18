import { PRICING_CATEGORIES, type PricingItem } from '../types/pricing.types.ts'
import type { QuoteLineInput } from '../types/quote.types.ts'
import { calculateServiceLevelPrice, resolveServiceLines, serviceFamilyToInput } from '../../service-pricing/servicePricingRules.ts'
import type { ServiceFamily } from '../../service-pricing/types/servicePricing.types.ts'

export type QuoteServicePackagePreview = {
    title: string
    coverage: string
    exclusions: string
    packagePrice: number
    calculatedPrice: number
    taxable: boolean
    line: QuoteLineInput
}

export function buildQuoteServicePackage(
    family: ServiceFamily,
    serviceLevelId: string,
    pricingItems: PricingItem[],
    sortOrder: number,
): QuoteServicePackagePreview {
    const input = serviceFamilyToInput(family)
    const level = input.levels.find((candidate) => candidate.key === serviceLevelId)
    if (!level) throw new Error('Select a service level before adding the package.')

    const levelName = level.name.trim()
    const title = `${input.name.trim()} — ${levelName}${/\bservice$/i.test(levelName) ? '' : ' Service'}`
    const coverage = level.customerCoverage.trim()
    const exclusions = level.customerExclusions.trim()
    const description = [
        title,
        coverage ? `Includes: ${coverage}` : '',
        exclusions ? `Excludes: ${exclusions}` : '',
    ].filter(Boolean).join(' — ')
    const price = calculateServiceLevelPrice(input, level.key, pricingItems)
    const items = new Map(pricingItems.map((item) => [item.gr_pricingitemid, item]))
    const resolved = resolveServiceLines(input.levels, level.key)
    const missingItems = resolved.filter((line) => !items.has(line.pricingItemId))
    if (missingItems.length > 0) {
        throw new Error('This service package contains a catalogue item that is no longer available. Update the family before quoting it.')
    }
    if (resolved.some((line) => items.get(line.pricingItemId)!.statecode !== 0)) {
        throw new Error('This service package contains an inactive catalogue item. Update the family before quoting it.')
    }
    const taxTreatments = new Set(resolved.map((line) => items.get(line.pricingItemId)!.gr_taxable))
    if (taxTreatments.size > 1) {
        throw new Error('This service package mixes taxable and non-taxable catalogue items. Update the family before quoting it.')
    }
    const taxable = taxTreatments.has(true)

    return {
        title,
        coverage,
        exclusions,
        packagePrice: price.packagePrice,
        calculatedPrice: price.calculated,
        taxable,
        line: {
            pricingItemId: null,
            category: PRICING_CATEGORIES.SERVICE,
            description,
            quantity: 1,
            unitLabel: 'Service',
            unitPrice: price.packagePrice,
            taxable,
            sortOrder,
        },
    }
}
