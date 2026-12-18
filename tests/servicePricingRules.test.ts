import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import type { PricingItem } from '../src/alpha/quotes/types/pricing.types.ts'
import { PRICING_CATEGORIES } from '../src/alpha/quotes/types/pricing.types.ts'
import {
    calculateServiceLevelPrice,
    createsInheritanceCycle,
    resolveServiceLines,
    serviceFamilyDraftFingerprint,
    validateServiceFamily,
} from '../src/alpha/service-pricing/servicePricingRules.ts'
import {
    SERVICE_PRICE_METHODS,
    type ServiceFamilyInput,
    type ServiceLevelInput,
} from '../src/alpha/service-pricing/types/servicePricing.types.ts'
import { buildQuoteServicePackage } from '../src/alpha/quotes/utils/quoteServicePackage.ts'
import type { ServiceFamily } from '../src/alpha/service-pricing/types/servicePricing.types.ts'

function line(key: string, pricingItemId = 'item', quantity = 1) {
    return { key, pricingItemId, description: key, quantity, unitPriceOverride: null, sortOrder: 0 }
}

function level(key: string, inheritedLevelKeys: string[] = [], lines = [line(`${key}-line`)]): ServiceLevelInput {
    return {
        key,
        name: key.toUpperCase(),
        customerCoverage: '',
        customerExclusions: '',
        priceMethod: SERVICE_PRICE_METHODS.CALCULATED,
        fixedPrice: null,
        discountPercent: null,
        sortOrder: 0,
        inheritedLevelKeys,
        lines,
    }
}

function family(levels: ServiceLevelInput[]): ServiceFamilyInput {
    return { name: 'Komatsu FG18–30', sortOrder: null, applicableModels: ['FG18', 'FG25'], levels }
}

const item: PricingItem = {
    gr_pricingitemid: 'item',
    gr_name: 'Standard labour',
    gr_code: 'LABOUR',
    gr_category: PRICING_CATEGORIES.LABOUR,
    gr_description: null,
    gr_unitlabel: 'hour',
    gr_unitprice: 100,
    gr_taxable: true,
    gr_sortorder: 0,
    statecode: 0,
}

const nonTaxableItem: PricingItem = {
    ...item,
    gr_pricingitemid: 'non-taxable-item',
    gr_name: 'Non-taxable allowance',
    gr_taxable: false,
}

const customPartItem: PricingItem = {
    ...item,
    gr_pricingitemid: 'custom-part',
    gr_name: 'Parts',
    gr_code: 'CUSTOMPART',
    gr_category: PRICING_CATEGORIES.PARTS,
    gr_unitlabel: 'each',
    gr_unitprice: 1,
}

test('inheritance rejects direct and indirect cycles', () => {
    const levels = [level('a'), level('b', ['a']), level('c', ['b'])]
    assert.equal(createsInheritanceCycle(levels, 'a', 'a'), true)
    assert.equal(createsInheritanceCycle(levels, 'a', 'c'), true)
    assert.equal(createsInheritanceCycle(levels, 'c', 'a'), false)
})

test('diamond inheritance includes the same source line once', () => {
    const levels = [level('a'), level('b', ['a']), level('c', ['a']), level('d', ['b', 'c'], [])]
    const resolved = resolveServiceLines(levels, 'd')
    assert.deepEqual(resolved.map((entry) => `${entry.sourceLevelKey}:${entry.key}`), [
        'a:a-line', 'b:b-line', 'c:c-line',
    ])
})

test('distinct source lines using the same catalogue item remain separate', () => {
    const levels = [level('a', [], [line('a-one')]), level('b', [], [line('b-one')]), level('c', ['a', 'b'], [])]
    assert.equal(resolveServiceLines(levels, 'c').length, 2)
})

test('calculated, fixed and discounted package prices use current catalogue values', () => {
    const levels = [level('a', [], [line('labour', 'item', 2.5)])]
    const input = family(levels)
    assert.deepEqual(calculateServiceLevelPrice(input, 'a', [item]), { calculated: 250, packagePrice: 250 })

    levels[0].priceMethod = SERVICE_PRICE_METHODS.FIXED
    levels[0].fixedPrice = 220
    assert.equal(calculateServiceLevelPrice(input, 'a', [item]).packagePrice, 220)

    levels[0].priceMethod = SERVICE_PRICE_METHODS.DISCOUNT
    levels[0].discountPercent = 10
    assert.equal(calculateServiceLevelPrice(input, 'a', [item]).packagePrice, 225)
})

test('family validation requires models, levels and usable content', () => {
    assert.equal(validateServiceFamily(family([level('a')])), '')
    assert.match(validateServiceFamily({ ...family([level('a')]), applicableModels: [] }), /applicable model/i)
    assert.match(validateServiceFamily(family([level('a', [], [])])), /catalogue item or inherited level/i)
    assert.match(validateServiceFamily(family([level('a', [], [line('bad', 'item', 0)])])), /invalid quantity/i)
})

test('family validation requires explicit package overrides and one GST treatment', () => {
    const fixed = level('fixed')
    fixed.priceMethod = SERVICE_PRICE_METHODS.FIXED
    fixed.fixedPrice = null
    assert.match(validateServiceFamily(family([fixed]), [item]), /invalid fixed package price/i)

    const discounted = level('discount')
    discounted.priceMethod = SERVICE_PRICE_METHODS.DISCOUNT
    discounted.discountPercent = null
    assert.match(validateServiceFamily(family([discounted]), [item]), /discount must be between/i)

    const mixed = level('mixed', [], [line('taxable'), line('non-taxable', 'non-taxable-item')])
    assert.match(validateServiceFamily(family([mixed]), [item, nonTaxableItem]), /mixes taxable and non-taxable/i)

    const inactiveItem = { ...item, statecode: 1 }
    assert.match(validateServiceFamily(family([level('inactive')]), [inactiveItem]), /inactive catalogue item/i)
})

test('custom parts require a part name and use their line-specific unit price', () => {
    const unnamedPart = { ...line('part', 'custom-part', 2), unitPriceOverride: 122.75 }
    unnamedPart.description = '   '
    assert.match(validateServiceFamily(family([level('a', [], [unnamedPart])]), [customPartItem]), /part name/i)

    const missingPrice = { ...unnamedPart, description: 'Hydraulic filter', unitPriceOverride: null }
    assert.match(validateServiceFamily(family([level('a', [], [missingPrice])]), [customPartItem]), /unit price/i)

    const namedPart = { ...unnamedPart, description: 'Hydraulic filter' }
    const input = family([level('a', [], [namedPart])])
    assert.equal(validateServiceFamily(input, [customPartItem]), '')
    assert.deepEqual(calculateServiceLevelPrice(input, 'a', [customPartItem]), { calculated: 245.5, packagePrice: 245.5 })
})

test('draft fingerprint changes when editable family content changes', () => {
    const first = family([level('a')])
    const second = { ...first, name: 'Changed family' }
    assert.notEqual(serviceFamilyDraftFingerprint(first), serviceFamilyDraftFingerprint(second))
    assert.equal(serviceFamilyDraftFingerprint(first), serviceFamilyDraftFingerprint(structuredClone(first)))
})

test('Service Pricing screen guards draft replacement, navigation and browser unload', () => {
    const screen = readFileSync(new URL('../src/alpha/service-pricing/ServicePricingScreen.tsx', import.meta.url), 'utf8')
    assert.match(screen, /hasUnsavedChanges/)
    assert.match(screen, /pendingDraftAction/)
    assert.match(screen, /addEventListener\('beforeunload'/)
    assert.match(screen, /addEventListener\('click', guardInternalNavigation, true\)/)
    assert.match(screen, /Discard this Service Pricing draft/)
    assert.match(screen, /\+ Add custom part/)
    assert.match(screen, /Enter the part name/)
    assert.match(screen, /isCustomPartPricingItem\(item\) \? 'each'/)
})

test('Service Pricing provisioning keeps the shared role read-only and uses an explicit manager role', () => {
    const schemaScript = readFileSync(new URL('../scripts/manage-service-pricing-schema.ps1', import.meta.url), 'utf8')
    const accessScript = readFileSync(new URL('../scripts/manage-service-pricing-access.ps1', import.meta.url), 'utf8')
    assert.match(schemaScript, /Ensure-ServiceOperationsReadPrivileges/)
    assert.ok(schemaScript.includes('$names=@($tables|ForEach-Object{"prvRead'))
    assert.doesNotMatch(schemaScript, /foreach\(\$verb in 'Create','Read','Write','Delete','Append','AppendTo'\)/)
    assert.match(accessScript, /\[string\]\$Mode = 'Inspect'/)
    assert.match(accessScript, /Service Operations - Service Pricing Manager/)
    assert.match(accessScript, /Apply requires at least one explicitly approved -ManagerEmails value/)
    assert.match(accessScript, /RemovePrivilegeRoleRequest/)
})

test('quote package is one editable snapshot line without internal component pricing', () => {
    const savedFamily: ServiceFamily = {
        gr_servicefamilyid: 'family',
        gr_name: 'Komatsu FG18–30',
        gr_sortorder: null,
        models: [{ gr_servicefamilymodelid: 'model', gr_name: 'FG25', _gr_servicefamily_value: 'family', gr_sortorder: 0 }],
        levels: [{
            gr_servicelevelid: 'a',
            gr_name: 'A',
            _gr_servicefamily_value: 'family',
            gr_customercoverage: 'Carry out scheduled servicing and safety checks.',
            gr_customerexclusions: 'Repairs and travel.',
            gr_pricemethod: SERVICE_PRICE_METHODS.CALCULATED,
            gr_fixedprice: null,
            gr_discountpercent: null,
            gr_sortorder: 0,
            inheritedLevelIds: [],
            inheritances: [],
            lines: [{
                gr_servicelevellineid: 'line',
                gr_name: 'Labour',
                _gr_servicelevel_value: 'a',
                _gr_pricingitem_value: 'item',
                gr_description: 'Internal labour allowance',
                gr_quantity: 2.5,
                gr_unitpriceoverride: null,
                gr_sortorder: 0,
            }],
        }],
    }
    const snapshot = buildQuoteServicePackage(savedFamily, 'a', [item], 3)
    assert.equal(snapshot.line.category, PRICING_CATEGORIES.SERVICE)
    assert.equal(snapshot.line.quantity, 1)
    assert.equal(snapshot.line.unitLabel, 'Service')
    assert.equal(snapshot.line.unitPrice, 250)
    assert.equal(snapshot.line.sortOrder, 3)
    assert.match(snapshot.line.description, /Komatsu FG18–30 — A Service/)
    assert.match(snapshot.line.description, /Includes: Carry out scheduled servicing/)
    assert.match(snapshot.line.description, /Excludes: Repairs and travel/)
    assert.doesNotMatch(snapshot.line.description, /2\.5|Internal labour allowance|\$250/)
})

test('quote insertion rejects a package with mixed GST treatment', () => {
    const savedFamily: ServiceFamily = {
        gr_servicefamilyid: 'family',
        gr_name: 'Mixed package',
        gr_sortorder: null,
        models: [],
        levels: [{
            gr_servicelevelid: 'a',
            gr_name: 'A',
            _gr_servicefamily_value: 'family',
            gr_customercoverage: '',
            gr_customerexclusions: '',
            gr_pricemethod: SERVICE_PRICE_METHODS.CALCULATED,
            gr_fixedprice: null,
            gr_discountpercent: null,
            gr_sortorder: 0,
            inheritedLevelIds: [],
            inheritances: [],
            lines: [
                { gr_servicelevellineid: 'one', gr_name: 'One', _gr_servicelevel_value: 'a', _gr_pricingitem_value: 'item', gr_description: '', gr_quantity: 1, gr_unitpriceoverride: null, gr_sortorder: 0 },
                { gr_servicelevellineid: 'two', gr_name: 'Two', _gr_servicelevel_value: 'a', _gr_pricingitem_value: 'non-taxable-item', gr_description: '', gr_quantity: 1, gr_unitpriceoverride: null, gr_sortorder: 1 },
            ],
        }],
    }
    assert.throws(() => buildQuoteServicePackage(savedFamily, 'a', [item, nonTaxableItem], 0), /mixes taxable and non-taxable/i)
})
