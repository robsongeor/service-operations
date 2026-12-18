import { REGO_DUE_SOON_DAYS } from '../utils/regoRules'

export type RegoSortKey = 'expiry' | 'customer' | 'rego'
export type RegoSortDirection = 'ascending' | 'descending'
export type RegoTablePreferences = { dueSoonDays: number; sort: { key: RegoSortKey; direction: RegoSortDirection } }

export const DEFAULT_REGO_PREFERENCES: RegoTablePreferences = { dueSoonDays: REGO_DUE_SOON_DAYS, sort: { key: 'expiry', direction: 'ascending' } }
const key = (accountId: string) => `service-operations.rego-table-preferences.v1.${encodeURIComponent(accountId)}`

export function loadRegoPreferences(accountId: string): RegoTablePreferences {
    try {
        const parsed = JSON.parse(sessionStorage.getItem(key(accountId)) || '') as Partial<RegoTablePreferences>
        const dueSoonDays = Number(parsed.dueSoonDays)
        const sortKey = parsed.sort?.key
        const direction = parsed.sort?.direction
        return {
            dueSoonDays: Number.isInteger(dueSoonDays) && dueSoonDays >= 1 && dueSoonDays <= 365 ? dueSoonDays : REGO_DUE_SOON_DAYS,
            sort: { key: sortKey === 'customer' || sortKey === 'rego' || sortKey === 'expiry' ? sortKey : 'expiry', direction: direction === 'descending' ? 'descending' : 'ascending' },
        }
    } catch { return DEFAULT_REGO_PREFERENCES }
}

export function saveRegoPreferences(accountId: string, preferences: RegoTablePreferences) {
    sessionStorage.setItem(key(accountId), JSON.stringify(preferences))
}
