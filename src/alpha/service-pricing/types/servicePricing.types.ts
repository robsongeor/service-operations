export const SERVICE_PRICE_METHODS = {
    CALCULATED: 122830000,
    FIXED: 122830001,
    DISCOUNT: 122830002,
} as const

export type ServicePriceMethod = typeof SERVICE_PRICE_METHODS[keyof typeof SERVICE_PRICE_METHODS]

export type ServiceFamilyModel = {
    gr_servicefamilymodelid: string
    gr_name: string
    _gr_servicefamily_value: string
    gr_sortorder: number
}

export type ServiceLevelLine = {
    gr_servicelevellineid: string
    gr_name: string
    _gr_servicelevel_value: string
    _gr_pricingitem_value: string
    gr_description: string | null
    gr_quantity: number
    gr_unitpriceoverride: number | null
    gr_sortorder: number
}

export type ServiceLevelInheritance = {
    gr_servicelevelinheritanceid: string
    _gr_servicelevel_value: string
    _gr_inheritedlevel_value: string
    gr_sortorder: number
}

export type ServiceLevel = {
    gr_servicelevelid: string
    gr_name: string
    _gr_servicefamily_value: string
    gr_customercoverage: string | null
    gr_customerexclusions: string | null
    gr_pricemethod: ServicePriceMethod
    gr_fixedprice: number | null
    gr_discountpercent: number | null
    gr_sortorder: number
    lines: ServiceLevelLine[]
    inheritances: ServiceLevelInheritance[]
    inheritedLevelIds: string[]
}

export type ServiceFamily = {
    '@odata.etag'?: string
    gr_servicefamilyid: string
    gr_name: string
    gr_sortorder: number | null
    models: ServiceFamilyModel[]
    levels: ServiceLevel[]
}

export type ServiceLevelLineInput = {
    key: string
    pricingItemId: string
    description: string
    quantity: number
    unitPriceOverride: number | null
    sortOrder: number
}

export type ServiceLevelInput = {
    key: string
    name: string
    customerCoverage: string
    customerExclusions: string
    priceMethod: ServicePriceMethod
    fixedPrice: number | null
    discountPercent: number | null
    sortOrder: number
    inheritedLevelKeys: string[]
    lines: ServiceLevelLineInput[]
}

export type ServiceFamilyInput = {
    id?: string
    name: string
    sortOrder: number | null
    applicableModels: string[]
    levels: ServiceLevelInput[]
}
