import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { mechanicSelectOptions } from '../src/alpha/jobs/utils/mechanicSelectOptions.ts'
import type { Mechanic } from '../src/alpha/jobs/types/mechanic.types.ts'

const staff = (id: string, name: string, extra: Partial<Mechanic> = {}): Mechanic => ({
    gr_mechanicid: id, gr_name: name, gr_email: '', gr_phone: '', ...extra,
})
const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8')

test('Mechanic choices are capped at eight, sorted, and preserve the directory', () => {
    const mechanics = Array.from({ length: 5000 }, (_, n) => staff(String(n), `Technician ${String(5000 - n).padStart(4, '0')}`))
    const before = structuredClone(mechanics)
    const options = mechanicSelectOptions(mechanics, '')
    assert.equal(options.length, 9)
    assert.equal(options[0].kind, 'unassigned')
    assert.equal(options[1].name, 'Technician 0001')
    assert.equal(options[8].name, 'Technician 0008')
    assert.deepEqual(mechanics, before)
})

test('Mechanic search matches name, email, and phone, with whitespace and case normalization', () => {
    const mechanics = [staff('a', 'Sample Technician', { gr_email: 'sample@example.invalid', gr_phone: '021 000 000' }), staff('b', 'Another person')]
    for (const query of [' SAMPLE   TECH ', 'SAMPLE@', '021 000']) {
        const options = mechanicSelectOptions(mechanics, query)
        assert.deepEqual(options.map((option) => option.id), ['', 'a'])
    }
    assert.equal(mechanicSelectOptions(mechanics, 'missing').length, 1)
})

test('Job technician choices keep the display name short when Staff has a separate surname', () => {
    const options = mechanicSelectOptions([staff('a', 'Anura', { gr_surname: 'Sirimal' })], '')
    assert.equal(options[1].name, 'Anura')
    assert.ok(options.every((option) => !option.name.includes('Sirimal')))
})

test('Only active assignable staff can be selected; legacy assignment flags remain compatible', () => {
    const mechanics = [
        staff('inactive', 'Inactive', { statecode: 1 }),
        staff('office', 'Office', { gr_jobassignmentenabled: false }),
        staff('legacy', 'Legacy'),
        staff('null', 'Null flag', { gr_jobassignmentenabled: null }),
    ]
    assert.deepEqual(mechanicSelectOptions(mechanics, '').map((option) => option.id), ['', 'legacy', 'null'])
})

test('Other supplier is opt-in and never synthesizes a Staff lookup ID', () => {
    assert.equal(mechanicSelectOptions([], 'Outwork').length, 1)
    assert.equal(mechanicSelectOptions([], '   ', true).length, 2)
    assert.deepEqual(mechanicSelectOptions([], ' Outwork ', true).at(0), {
        kind: 'external', id: '', name: 'Other supplier', secondary: 'Enter supplier and booking details manually',
    })
    const options = mechanicSelectOptions([staff('real-id', 'Outwork')], 'Outwork', true)
    assert.equal(options[0].kind, 'external')
    assert.equal(options[0].id, '')
    assert.equal(options[2].kind, 'mechanic')
    assert.equal(options[2].id, 'real-id')
})

test('Job Book and Job drawers reuse one mechanic selector and its existing drawer styling', () => {
    const book = read('../src/alpha/job-book/JobBookPrototypeScreen.tsx')
    const core = read('../src/alpha/jobs/components/JobCoreFields.tsx')
    const details = read('../src/alpha/jobs/components/JobDetailsFields.tsx')
    const selector = read('../src/alpha/jobs/components/SearchableMechanicSelect.tsx')
    assert.match(book, /<JobDetailsFields/)
    assert.match(core, /<JobDetailsFields/)
    assert.match(details, /<SearchableMechanicSelect/)
    assert.match(details, /variant="drawer"/)
    assert.match(details, /selectedName=\{externalSupplierSelected \? 'Other supplier' : mechanicName\}/)
    assert.match(details, /onSelectExternal=\{allowExternalSupplier/)
    assert.match(book, /allowExternalSupplier=\{canAssignInitialTechnician && EXTERNAL_SUPPLIER_ASSIGNMENT_ENABLED\}/)
    assert.match(core, /allowExternalSupplier=\{mechanicEditable && EXTERNAL_SUPPLIER_ASSIGNMENT_ENABLED\}/)
    assert.match(selector, /selected\?\.gr_name \|\| selectedName \|\| 'Unassigned'/)
    assert.doesNotMatch(read('../src/alpha/job-book/JobBookPrototypeScreen.css'), /job-book-mechanic-/)
})

test('Shared mechanic dropdown coordinates opening and closes outside the trigger AND portal', () => {
    const selector = read('../src/alpha/jobs/components/SearchableMechanicSelect.tsx')
    assert.match(selector, /if \(!isOpen\) return\s+return closeWhenAnotherDropdownOpens/)
    assert.match(selector, /announceExclusiveDropdownOpen\(resultsId\)/)
    assert.match(selector, /!rootRef\.current\?\.contains\(target\) && !menuRef\.current\?\.contains\(target\)/)
    for (const event of ['mousedown', 'focusin']) {
        assert.ok(selector.includes(`document.addEventListener('${event}', closeOnOutsideClick, true)`))
        assert.ok(selector.includes(`document.removeEventListener('${event}', closeOnOutsideClick, true)`))
    }
    assert.match(selector, /const resultsId = useId\(\)/)
    assert.match(selector, /aria-controls=\{resultsId\}/)
    assert.match(selector, /event\.key === 'Escape'[\s\S]*event\.stopPropagation\(\)/)
    assert.match(selector, /choose\(options\[activeOptionIndex\]\)/)
})
