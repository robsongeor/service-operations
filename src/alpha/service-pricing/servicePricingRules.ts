import type { PricingItem } from '../quotes/types/pricing.types.ts'
import {
    SERVICE_PRICE_METHODS,
    type ServiceFamily,
    type ServiceFamilyInput,
    type ServiceLevelInput,
    type ServiceLevelLineInput,
} from './types/servicePricing.types.ts'

export type ResolvedServiceLine = ServiceLevelLineInput & {
    sourceLevelKey: string
    inherited: boolean
}

function roundMoney(value: number) {
    return Math.round((value + Number.EPSILON) * 100) / 100
}

export function serviceFamilyToInput(family: ServiceFamily): ServiceFamilyInput {
    return {
        id: family.gr_servicefamilyid,
        name: family.gr_name,
        sortOrder: family.gr_sortorder,
        applicableModels: [...family.models]
            .sort((first, second) => first.gr_sortorder - second.gr_sortorder)
            .map((model) => model.gr_name),
        levels: [...family.levels]
            .sort((first, second) => first.gr_sortorder - second.gr_sortorder)
            .map((level) => ({
                key: level.gr_servicelevelid,
                name: level.gr_name,
                customerCoverage: level.gr_customercoverage ?? '',
                customerExclusions: level.gr_customerexclusions ?? '',
                priceMethod: level.gr_pricemethod,
                fixedPrice: level.gr_fixedprice,
                discountPercent: level.gr_discountpercent,
                sortOrder: level.gr_sortorder,
                inheritedLevelKeys: level.inheritedLevelIds,
                lines: [...level.lines]
                    .sort((first, second) => first.gr_sortorder - second.gr_sortorder)
                    .map((line) => ({
                        key: line.gr_servicelevellineid,
                        pricingItemId: line._gr_pricingitem_value,
                        description: line.gr_description ?? '',
                        quantity: line.gr_quantity,
                        sortOrder: line.gr_sortorder,
                    })),
            })),
    }
}

export function emptyServiceFamily(): ServiceFamilyInput {
    return {
        name: '',
        sortOrder: null,
        applicableModels: [],
        levels: [],
    }
}

export function emptyServiceLevel(sortOrder: number): ServiceLevelInput {
    return {
        key: crypto.randomUUID(),
        name: '',
        customerCoverage: '',
        customerExclusions: '',
        priceMethod: SERVICE_PRICE_METHODS.CALCULATED,
        fixedPrice: null,
        discountPercent: null,
        sortOrder,
        inheritedLevelKeys: [],
        lines: [],
    }
}

export function createsInheritanceCycle(levels: ServiceLevelInput[], levelKey: string, inheritedLevelKey: string) {
    const graph = new Map(levels.map((level) => [level.key, level.inheritedLevelKeys]))
    const pending = [inheritedLevelKey]
    const visited = new Set<string>()
    while (pending.length) {
        const current = pending.pop()!
        if (current === levelKey) return true
        if (visited.has(current)) continue
        visited.add(current)
        pending.push(...(graph.get(current) ?? []))
    }
    return false
}

export function resolveServiceLines(levels: ServiceLevelInput[], levelKey: string): ResolvedServiceLine[] {
    const byKey = new Map(levels.map((level) => [level.key, level]))
    const selected = byKey.get(levelKey)
    if (!selected) return []

    const inherited: ResolvedServiceLine[] = []
    const seenSourceLines = new Set<string>()
    const visitedLevels = new Set<string>()

    const visit = (sourceKey: string) => {
        if (visitedLevels.has(sourceKey)) return
        visitedLevels.add(sourceKey)
        const source = byKey.get(sourceKey)
        if (!source) return
        source.inheritedLevelKeys.forEach(visit)
        source.lines.forEach((line) => {
            const identity = `${source.key}:${line.key}`
            if (seenSourceLines.has(identity)) return
            seenSourceLines.add(identity)
            inherited.push({ ...line, sourceLevelKey: source.key, inherited: true })
        })
    }

    selected.inheritedLevelKeys.forEach(visit)
    return [
        ...inherited,
        ...selected.lines.map((line) => ({ ...line, sourceLevelKey: selected.key, inherited: false })),
    ]
}

export function calculateServiceLevelPrice(
    family: ServiceFamilyInput,
    levelKey: string,
    pricingItems: PricingItem[],
) {
    const level = family.levels.find((candidate) => candidate.key === levelKey)
    if (!level) return { calculated: 0, packagePrice: 0 }
    const items = new Map(pricingItems.map((item) => [item.gr_pricingitemid, item]))
    const calculated = roundMoney(resolveServiceLines(family.levels, levelKey).reduce((total, line) => (
        total + line.quantity * (items.get(line.pricingItemId)?.gr_unitprice ?? 0)
    ), 0))
    if (level.priceMethod === SERVICE_PRICE_METHODS.FIXED) {
        return { calculated, packagePrice: roundMoney(level.fixedPrice ?? 0) }
    }
    if (level.priceMethod === SERVICE_PRICE_METHODS.DISCOUNT) {
        return {
            calculated,
            packagePrice: roundMoney(calculated * (1 - (level.discountPercent ?? 0) / 100)),
        }
    }
    return { calculated, packagePrice: calculated }
}

export function validateServiceFamily(family: ServiceFamilyInput) {
    if (!family.name.trim()) return 'Enter a service family name.'
    if (family.applicableModels.length === 0) return 'Add at least one applicable model or equipment group.'
    if (family.levels.length === 0) return 'Add at least one service level.'
    const normalizedNames = new Set<string>()
    for (const level of family.levels) {
        const name = level.name.trim().toLowerCase()
        if (!name) return 'Every service level needs a name.'
        if (normalizedNames.has(name)) return `Service level names must be unique within ${family.name.trim()}.`
        normalizedNames.add(name)
        if (level.lines.length === 0 && level.inheritedLevelKeys.length === 0) {
            return `${level.name.trim()} needs at least one catalogue item or inherited level.`
        }
        if (level.lines.some((line) => !line.pricingItemId || !Number.isFinite(line.quantity) || line.quantity <= 0)) {
            return `${level.name.trim()} contains a catalogue item with an invalid quantity.`
        }
        if (level.priceMethod === SERVICE_PRICE_METHODS.FIXED && (level.fixedPrice ?? 0) < 0) {
            return `${level.name.trim()} has an invalid fixed package price.`
        }
        if (level.priceMethod === SERVICE_PRICE_METHODS.DISCOUNT
            && ((level.discountPercent ?? 0) < 0 || (level.discountPercent ?? 0) > 100)) {
            return `${level.name.trim()} discount must be between 0% and 100%.`
        }
        if (level.inheritedLevelKeys.some((key) => createsInheritanceCycle(family.levels, level.key, key))) {
            return `${level.name.trim()} contains a circular inheritance selection.`
        }
    }
    return ''
}
