export const PRICING_CATEGORIES = {
    LABOUR: 122830000,
    PARTS: 122830001,
    SERVICE: 122830002,
    CONSUMABLES: 122830003,
    OTHER: 122830004,
    TRAVEL: 122830005,
    FLUIDS: 122830006,
    TYRES: 122830007,
} as const

export type PricingCategory = typeof PRICING_CATEGORIES[keyof typeof PRICING_CATEGORIES]

export const TYRE_TYPES = {
    NON_MARKING_STANDARD: 122830000,
    BLACK_STANDARD: 122830001,
    NON_MARKING_CLICK: 122830002,
    BLACK_CLICK: 122830003,
} as const

export type TyreType = typeof TYRE_TYPES[keyof typeof TYRE_TYPES]

export const TYRE_TYPE_LABELS: Record<TyreType, string> = {
    [TYRE_TYPES.NON_MARKING_STANDARD]: 'Non-marking standard',
    [TYRE_TYPES.BLACK_STANDARD]: 'Black standard',
    [TYRE_TYPES.NON_MARKING_CLICK]: 'Non-marking click',
    [TYRE_TYPES.BLACK_CLICK]: 'Black click',
}

export const PRICING_CATEGORY_LABELS: Record<PricingCategory, string> = {
    [PRICING_CATEGORIES.LABOUR]: 'Labour',
    [PRICING_CATEGORIES.PARTS]: 'Parts',
    [PRICING_CATEGORIES.SERVICE]: 'Service',
    [PRICING_CATEGORIES.CONSUMABLES]: 'Consumables',
    [PRICING_CATEGORIES.OTHER]: 'Other',
    [PRICING_CATEGORIES.TRAVEL]: 'Travel',
    [PRICING_CATEGORIES.FLUIDS]: 'Fluids',
    [PRICING_CATEGORIES.TYRES]: 'Tyres',
}

export type PricingItem = {
    gr_pricingitemid: string
    gr_name: string
    gr_code: string | null
    gr_category: PricingCategory
    gr_description: string | null
    gr_unitlabel: string
    gr_unitprice: number
    gr_tyresize?: string | null
    gr_tyretype?: TyreType | null
    gr_costprice?: number | null
    gr_costrecordedon?: string | null
    gr_marginpercent?: number | null
    gr_taxable: boolean
    gr_sortorder: number | null
    statecode: number
}

export type PricingItemInput = {
    name: string
    code: string
    category: PricingCategory
    description: string
    unitLabel: string
    unitPrice: number
    tyreSize?: string
    tyreType?: TyreType | null
    costPrice?: number | null
    costRecordedOn?: string
    marginPercent?: number | null
    taxable: boolean
    sortOrder: number | null
}
