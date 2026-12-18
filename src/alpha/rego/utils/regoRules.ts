import type { RegoDueStatus, RegoRenewalInput } from '../types/rego.types'

export const REGO_DUE_SOON_DAYS = 30

const localDateOnly = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
const todayDateOnly = () => localDateOnly(new Date())

export function normalizeRegoDateOnly(value?: string | null) {
    if (!value) return ''
    const iso = /^(\d{4})-(\d{2})-(\d{2})(?:T.*)?$/.exec(value.trim())
    if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`
    const display = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(value.trim())
    return display ? `${display[3]}-${display[2]}-${display[1]}` : ''
}

export function formatRegoDateOnly(value?: string | null) {
    const normalized = normalizeRegoDateOnly(value)
    if (!normalized) return ''
    const [year, month, day] = normalized.split('-')
    return `${day}/${month}/${year}`
}

export function getRegoDueStatus(expiry?: string | null, today = todayDateOnly(), dueSoonDays = REGO_DUE_SOON_DAYS): RegoDueStatus {
    const normalized = normalizeRegoDateOnly(expiry)
    if (!normalized) return 'unknown'
    if (normalized < today) return 'expired'
    const threshold = new Date(`${today}T12:00:00`)
    threshold.setDate(threshold.getDate() + dueSoonDays)
    return normalized <= localDateOnly(threshold) ? 'due-soon' : 'current'
}

export const REGO_STATUS_LABELS: Record<RegoDueStatus, string> = {
    expired: 'Expired',
    'due-soon': 'Due Soon',
    current: 'Current',
    unknown: 'Expiry Not Recorded',
}

export function validateRegoRenewal(input: RegoRenewalInput, currentExpiry?: string | null) {
    if (!input.registrationNumber.trim()) return 'Enter the registration number.'
    const expiry = normalizeRegoDateOnly(input.regoExpiry)
    if (!expiry) return 'Enter a valid new REGO expiry date.'
    const current = normalizeRegoDateOnly(currentExpiry)
    if (current && expiry <= current) return 'The new REGO expiry must be later than the current expiry.'
    return ''
}
