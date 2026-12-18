import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { buildRegoTableClipboard } from '../src/alpha/rego/utils/regoTableClipboard.ts'
import { formatRegoDateOnly, getRegoDueStatus, normalizeRegoDateOnly, validateRegoRenewal } from '../src/alpha/rego/utils/regoRules.ts'

test('REGO dates classify expired, upcoming, current and missing records', () => {
    assert.equal(getRegoDueStatus('2026-12-17', '2026-12-18', 30), 'expired')
    assert.equal(getRegoDueStatus('2027-01-17', '2026-12-18', 30), 'due-soon')
    assert.equal(getRegoDueStatus('2027-01-18', '2026-12-18', 30), 'current')
    assert.equal(getRegoDueStatus('', '2026-12-18', 30), 'unknown')
    assert.equal(normalizeRegoDateOnly('18/12/2026'), '2026-12-18')
    assert.equal(formatRegoDateOnly('2026-12-18T00:00:00Z'), '18/12/2026')
})

test('REGO renewal requires a registration number and a later expiry', () => {
    assert.equal(validateRegoRenewal({ registrationNumber: '', regoExpiry: '2027-01-01' }, '2026-12-01'), 'Enter the registration number.')
    assert.equal(validateRegoRenewal({ registrationNumber: 'ABC123', regoExpiry: '2026-12-01' }, '2026-12-01'), 'The new REGO expiry must be later than the current expiry.')
    assert.equal(validateRegoRenewal({ registrationNumber: 'ABC123', regoExpiry: '2027-12-01' }, '2026-12-01'), '')
})

test('REGO clipboard output is email-ready and escapes customer data', () => {
    const content = buildRegoTableClipboard([{ status: 'Due Soon', expiry: '18/01/2027', equipment: 'FN1', rego: 'ABC123', customer: 'A & B', site: 'Auckland' }])
    assert.match(content.html, /A &amp; B/)
    assert.match(content.plainText, /Status\tREGO Expiry\tEquipment\tREGO\tCustomer\tSite/)
})

test('REGO screen is available to full and coordinator navigation', () => {
    const app = readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8')
    const sidebar = readFileSync(new URL('../src/Sidebar.tsx', import.meta.url), 'utf8')
    const access = readFileSync(new URL('../src/auth/applicationAccess.ts', import.meta.url), 'utf8')
    const screen = readFileSync(new URL('../src/alpha/rego/RegoScreen.tsx', import.meta.url), 'utf8')
    assert.match(app, /lazy\(\(\) => import\('\.\/alpha\/rego\/RegoScreen'\)\)/)
    assert.equal((app.match(/path="\/rego"/g) || []).length, 2)
    assert.match(sidebar, /label: 'REGO', shortLabel: 'R', path: '\/rego'/)
    assert.match(access, /'\/rego'/)
    assert.match(screen, /Action Required/)
    assert.match(screen, /Record renewal/)
})
