import type { AccountInfo } from '@azure/msal-browser'

export const APPLICATION_ROLES = {
    FULL_ACCESS: 'ServiceOperations.FullAccess',
    SERVICE_COORDINATOR: 'ServiceOperations.ServiceCoordinator',
    QUOTE_CREATOR: 'ServiceOperations.QuoteCreator',
    JOB_BOOK_ADMIN: 'ServiceOperations.JobBookAdmin',
    JOB_BOOK_ONLY: 'ServiceOperations.JobBookOnly',
    JOB_CARD_ADMIN: 'ServiceOperations.JobCardAdmin',
} as const

export const SERVICE_COORDINATOR_NAVIGATION_PATHS = [
    '/customers',
    '/equipment',
    '/wof',
    '/rego',
    '/servicing',
    '/jobs',
    '/job-card-reviews',
    '/job-book',
    '/scheduling',
    '/quotes',
    '/pricing',
] as const

export type ApplicationAccessMode = 'full' | 'service-coordinator' | 'job-book-admin' | 'job-book-only' | 'job-card-admin' | 'denied'
export type SimulatedAccessMode = ApplicationAccessMode | null

export type ApplicationAccess = {
    mode: ApplicationAccessMode
    canUseFullApplication: boolean
    canUseJobBook: boolean
    canManageJobs: boolean
    canScheduleJobs: boolean
    canUpdateEntryMarkers: boolean
    canAssignInitialTechnician: boolean
    canEditEquipmentDetails: boolean
    canCorrectJobDetails: boolean
    canEmailAssignedTechnician: boolean
    canReviewJobCards: boolean
    canViewQuotes: boolean
    canEditQuotes: boolean
    canManageServicePricing: boolean
    canViewEquipment: boolean
    canEditEquipment: boolean
    canMoveEquipment: boolean
    canCreateEquipmentDestination: boolean
    canViewCustomers: boolean
    canEditCustomers: boolean
    isSimulated: boolean
}

type ResolveApplicationAccessOptions = {
    enforceAccessControl: boolean
    isDevelopment: boolean
    simulatedMode?: string | null
}

function roleClaims(account?: AccountInfo | null) {
    const claims = account?.idTokenClaims as Record<string, unknown> | undefined
    return Array.isArray(claims?.roles)
        ? claims.roles.filter((role): role is string => typeof role === 'string')
        : []
}

export function parseSimulatedAccessMode(value?: string | null): SimulatedAccessMode {
    const normalized = value?.trim().toLowerCase()
    return normalized === 'full' || normalized === 'service-coordinator' || normalized === 'job-book-admin' || normalized === 'job-book-only' || normalized === 'job-card-admin' || normalized === 'denied'
        ? normalized
        : null
}

function accessForMode(mode: ApplicationAccessMode, isSimulated = false, quoteCreator = false): ApplicationAccess {
    const coordinator = mode === 'full' || mode === 'service-coordinator'
    const office = mode === 'job-card-admin'
    const bookAdmin = mode === 'job-book-admin'
    const admin = office || bookAdmin
    return {
        mode,
        canUseFullApplication: mode === 'full',
        canUseJobBook: mode !== 'denied',
        canManageJobs: coordinator,
        canScheduleJobs: coordinator,
        canCorrectJobDetails: coordinator || admin,
        canUpdateEntryMarkers: coordinator || office || mode === 'job-book-only',
        // Every admitted Job Book role can select the initial technician. Dispatch,
        // scheduling and broader operational management remain separate capabilities.
        canAssignInitialTechnician: mode !== 'denied',
        canEmailAssignedTechnician: coordinator || office,
        canReviewJobCards: coordinator || office,
        canViewQuotes: coordinator || office,
        // Quote Creator is an additive claim. It grants quote authoring only when the
        // account also has an admitted management role; it never admits an account alone.
        canEditQuotes: mode !== 'denied' && (coordinator || quoteCreator),
        // Service package definitions control future customer pricing and remain a
        // Full Access administration workflow. Quote users may still consume saved packages.
        canManageServicePricing: mode === 'full',
        canViewEquipment: coordinator || admin,
        canEditEquipment: coordinator,
        canEditEquipmentDetails: coordinator || admin,
        canMoveEquipment: mode !== 'denied',
        canCreateEquipmentDestination: mode !== 'denied',
        canViewCustomers: coordinator || admin,
        canEditCustomers: coordinator,
        isSimulated,
    }
}

export function resolveApplicationAccess(
    account: AccountInfo | null | undefined,
    options: ResolveApplicationAccessOptions,
): ApplicationAccess {
    const simulatedMode = options.isDevelopment
        ? parseSimulatedAccessMode(options.simulatedMode)
        : null
    if (simulatedMode) return accessForMode(simulatedMode, true)

    // Access enforcement is opt-in so deploying the client code cannot lock out the existing
    // workforce before the Entra application roles and Dataverse roles are assigned.
    if (!options.enforceAccessControl) return accessForMode('full')

    const roles = new Set(roleClaims(account).map((role) => role.toLowerCase()))
    const quoteCreator = roles.has(APPLICATION_ROLES.QUOTE_CREATOR.toLowerCase())
    if (roles.has(APPLICATION_ROLES.FULL_ACCESS.toLowerCase())) return accessForMode('full', false, quoteCreator)
    if (roles.has(APPLICATION_ROLES.SERVICE_COORDINATOR.toLowerCase())) return accessForMode('service-coordinator', false, quoteCreator)
    if (roles.has(APPLICATION_ROLES.JOB_CARD_ADMIN.toLowerCase())) return accessForMode('job-card-admin', false, quoteCreator)
    if (roles.has(APPLICATION_ROLES.JOB_BOOK_ADMIN.toLowerCase())) return accessForMode('job-book-admin', false, quoteCreator)
    if (roles.has(APPLICATION_ROLES.JOB_BOOK_ONLY.toLowerCase())) return accessForMode('job-book-only', false, quoteCreator)
    return accessForMode('denied', false, quoteCreator)
}

export function applicationAccessFromEnvironment(account?: AccountInfo | null) {
    return resolveApplicationAccess(account, {
        enforceAccessControl: import.meta.env.VITE_APPLICATION_ACCESS_CONTROL_ENABLED === 'true',
        isDevelopment: import.meta.env.DEV,
        simulatedMode: import.meta.env.VITE_SIMULATED_ACCESS_MODE,
    })
}
