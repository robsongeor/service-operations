export type RegoDueStatus = 'expired' | 'due-soon' | 'current' | 'unknown'

export type RegoTab = 'attention' | 'due-soon' | 'expired' | 'missing' | 'current' | 'all'

export type RegoRenewalInput = {
    registrationNumber: string
    regoExpiry: string
}
