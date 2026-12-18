import assert from 'node:assert/strict'
import test from 'node:test'

import { resolveCustomerServicingMeterBasis } from '../src/alpha/customers/customerServicingHours.ts'

test('Customer Servicing leaves hours unavailable when the Equipment meter is missing', () => {
    assert.deepEqual(resolveCustomerServicingMeterBasis(null, [
        { gr_lastcompletedhours: 1_335 },
    ]), {
        effectiveHours: null,
        highestCompletedHours: 1_335,
        isStale: false,
    })
})

test('Customer Servicing uses completed-service evidence as the floor for a stale saved meter', () => {
    assert.deepEqual(resolveCustomerServicingMeterBasis(8_875, [
        { gr_lastcompletedhours: 9_360 },
        { gr_lastcompletedhours: 8_100 },
    ]), {
        effectiveHours: 9_360,
        highestCompletedHours: 9_360,
        isStale: true,
    })
})

test('Customer Servicing keeps a saved meter that is at or above service history', () => {
    assert.deepEqual(resolveCustomerServicingMeterBasis(9_500, [
        { gr_lastcompletedhours: 9_360 },
    ]), {
        effectiveHours: 9_500,
        highestCompletedHours: 9_360,
        isStale: false,
    })
})

test('Customer Servicing ignores invalid completion-hour evidence', () => {
    assert.deepEqual(resolveCustomerServicingMeterBasis(700, [
        { gr_lastcompletedhours: Number.NaN },
        { gr_lastcompletedhours: -1 },
        { gr_lastcompletedhours: null },
    ]), {
        effectiveHours: 700,
        highestCompletedHours: null,
        isStale: false,
    })
})
