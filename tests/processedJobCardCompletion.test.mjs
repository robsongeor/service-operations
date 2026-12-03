import test from 'node:test'
import assert from 'node:assert/strict'
import {
    classifyProcessedJob,
    processedCompletionDate,
    requiredProcessedCards,
} from '../scripts/lib/processedJobCardCompletion.mjs'

const card = (overrides = {}) => ({
    tokenHash: 'card-1', reviewId: 'review-1', technicianId: 'tech-1', assignmentId: '',
    status: 'reviewed', officeStatus: 'processedInGreenTree', meterSyncStatus: 'applied',
    createdOn: '2026-11-30T01:00:00Z', submittedOn: '2026-11-30T02:00:00Z',
    outcomeOn: '2026-11-30T03:00:00Z', ...overrides,
})
const job = (overrides = {}) => ({ statecode: 0, gr_registrationvoid: false, gr_status: 122830004, ...overrides })
const roster = [{ state: 'received' }]

test('only the latest explicitly processed lifecycle is required', () => {
    assert.equal(requiredProcessedCards([
        card({ tokenHash: 'old', status: 'pendingReview', officeStatus: 'pending', createdOn: '2026-11-29T01:00:00Z' }),
        card({ tokenHash: 'new' }),
    ]).length, 1)
    assert.equal(requiredProcessedCards([card({ officeStatus: 'legacyReviewed' })]).length, 0)
})

test('processed completion uses the latest office outcome', () => {
    assert.equal(processedCompletionDate([
        card(),
        card({ technicianId: 'tech-2', outcomeOn: '2026-12-01T04:00:00Z' }),
    ]), '2026-12-01T04:00:00.000Z')
})

test('eligible completion requires settled meter evidence and reconciled roster', () => {
    assert.equal(classifyProcessedJob({ job: job(), records: [card({ hourMeter: 100 })], expectedReturns: roster }).outcome, 'eligible')
    assert.equal(classifyProcessedJob({ job: job(), records: [card({ hourMeter: 100, meterSyncStatus: 'failed' })], expectedReturns: roster }).outcome, 'meter-not-settled')
    assert.equal(classifyProcessedJob({ job: job(), records: [card()], expectedReturns: [{ state: 'awaiting' }] }).outcome, 'roster-not-reconciled')
    assert.equal(classifyProcessedJob({ job: job({ gr_status: 122830001 }), records: [card()], expectedReturns: roster }).outcome, 'ineligible-status')
    assert.equal(classifyProcessedJob({ job: job({ gr_status: 122830003 }), records: [card()], expectedReturns: roster }).outcome, 'already-complete')
})
