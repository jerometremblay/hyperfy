import test from 'node:test'
import assert from 'node:assert/strict'
import { normalizeSettingValue } from './settingsPolicy.js'

const valid = {
  groups: [
    { id: 'a', name: 'A', parent: null },
    { id: 'b', name: 'B', parent: 'a' },
  ],
  apps: { blueprint: 'b' },
}

test('app groups accept empty and nested groups and reject invalid hierarchies', () => {
  assert.equal(normalizeSettingValue('appGroups', { groups: [], apps: {} }).ok, true)
  assert.deepEqual(normalizeSettingValue('appGroups', valid).value, valid)
  assert.equal(
    normalizeSettingValue('appGroups', { ...valid, groups: [{ ...valid.groups[0], parent: 'b' }, valid.groups[1]] }).ok,
    false
  )
  assert.equal(normalizeSettingValue('appGroups', { ...valid, apps: { blueprint: 'missing' } }).ok, false)
  assert.equal(normalizeSettingValue('appGroups', { ...valid, groups: [valid.groups[1]] }).ok, false)
})
