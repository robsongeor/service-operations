export const SERVICE_TYPES = {
    A: 122830000,
    B: 122830001,
    C: 122830002,
    NONE: 122830003,
    CHECKOVER: 122830004,
} as const

export type ServiceType = typeof SERVICE_TYPES[keyof typeof SERVICE_TYPES]
export type PlannedServiceType = typeof SERVICE_TYPES.A | typeof SERVICE_TYPES.B | typeof SERVICE_TYPES.C
export type ServiceJobType = Exclude<ServiceType, typeof SERVICE_TYPES.NONE>

export const SERVICE_TYPE_OPTIONS: { label: string; value: ServiceType }[] = [
    { label: 'None', value: SERVICE_TYPES.NONE },
    { label: 'Checkover', value: SERVICE_TYPES.CHECKOVER },
    { label: 'A Service', value: SERVICE_TYPES.A },
    { label: 'B Service', value: SERVICE_TYPES.B },
    { label: 'C Service', value: SERVICE_TYPES.C },
]

export const SERVICE_INTERVAL_HOURS: Record<PlannedServiceType, number> = {
    [SERVICE_TYPES.A]: 250,
    [SERVICE_TYPES.B]: 1000,
    [SERVICE_TYPES.C]: 2000,
}

export const ELECTRIC_SERVICE_INTERVAL_HOURS: Record<PlannedServiceType, number> = {
    [SERVICE_TYPES.A]: 500,
    [SERVICE_TYPES.B]: 1000,
    [SERVICE_TYPES.C]: 3000,
}

export type ServicePlanStatus = 'OK' | 'Due Soon' | 'Due' | 'Overdue'

export type ServicePlanDeferral = {
    count: number
    technicalDueHours?: number | null
    technicalDueDate?: string | null
    lastDeferredByServiceType: PlannedServiceType
    lastDeferredDate: string
    lastDeferredHours: number
    lastDeferredJobId?: string
    lastDeferredJobNumber?: string | null
}

export type EquipmentServicePlan = {
    gr_equipmentserviceplanid: string
    gr_servicetype: PlannedServiceType
    gr_intervalhours: number
    gr_lastcompleteddate?: string | null
    gr_lastcompletedhours?: number | null
    gr_nextduehours?: number | null
    gr_nextduedate?: string | null
    gr_active: boolean
    _gr_equipment_value?: string | null
    gr_LastCompletedJob?: { gr_jobid: string; gr_jobnumber?: string | null }
    /** Derived from all required submitted Job Cards; final office processing is still pending. */
    lastCompletionAwaitingReview?: boolean
    /** Derived operational state. This is never persisted as completion history. */
    operationalDeferral?: ServicePlanDeferral
}

export type ServicePlanCompletion = {
    jobId: string
    completedDate: string
    hourMeter: number
    serviceType: PlannedServiceType
}
