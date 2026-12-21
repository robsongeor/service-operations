import assert from 'node:assert/strict'
import test from 'node:test'
import { isMartyClickSoundPreview, isMartyClickSoundUser } from '../src/auth/martyClickSoundUser.ts'

test('targets a signed-in user whose first name is Marty', () => {
  assert.equal(isMartyClickSoundUser({
    storageId: 'marty-account',
    displayName: 'Marty McFly',
    username: 'mmcfly@example.com',
  }), true)
})

test('targets an exact Marty username when a display name is unavailable', () => {
  assert.equal(isMartyClickSoundUser({
    storageId: 'marty-account',
    displayName: 'Signed in',
    username: 'Marty@example.com',
  }), true)
})

test('does not target other users or partial name matches', () => {
  assert.equal(isMartyClickSoundUser({
    storageId: 'jess-account',
    displayName: 'Jess Martin',
    username: 'jess@example.com',
  }), false)
  assert.equal(isMartyClickSoundUser({
    storageId: 'martyn-account',
    displayName: 'Martyn Smith',
    username: 'martyn@example.com',
  }), false)
  assert.equal(isMartyClickSoundUser(null), false)
})

test('allows an explicit local-development preview without enabling it in production', () => {
  assert.equal(isMartyClickSoundPreview('?testMartySound=1', true), true)
  assert.equal(isMartyClickSoundPreview('?testMartySound=0', true), false)
  assert.equal(isMartyClickSoundPreview('?testMartySound=1', false), false)
})
