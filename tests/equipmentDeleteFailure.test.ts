import assert from 'node:assert/strict'
import test from 'node:test'
import {
    mergeEquipmentDeleteDependencies,
    parseEquipmentDeleteDependencies,
    readableEquipmentDeleteFailure,
} from '../src/alpha/equipment/services/equipmentDeleteFailure.ts'

test('equipment delete failure identifies a restricting Dataverse record', () => {
    const detail = JSON.stringify({
        error: {
            code: '0x80040227',
            message: 'The object you tried to delete is associated with another object and cannot be deleted. Cascade Delete failed due to cascade restrict relation. Details below:\r\nRestricting entity gr_JobBookEntry (ObjectTypeCode: 10822) has Id: 5f352c33-3c39-46b9-80f7-e7fa8a0feba0 and is collected by Relationship with name: gr_jobbookentry_Equipment_gr_equipment',
        },
    })

    assert.deepEqual(parseEquipmentDeleteDependencies(detail), [{
        entityLogicalName: 'gr_JobBookEntry',
        entityLabel: 'Auckland Job Book entry',
        recordId: '5f352c33-3c39-46b9-80f7-e7fa8a0feba0',
    }])
    assert.equal(readableEquipmentDeleteFailure(detail, 'fallback'), 'This equipment is still linked to another record and cannot be deleted.')
})

test('equipment delete dependencies merge discovered labels with parsed blockers', () => {
    const parsed = [{ entityLogicalName: 'gr_jobbookentry', entityLabel: 'Auckland Job Book entry', recordId: '5f352c33-3c39-46b9-80f7-e7fa8a0feba0' }]
    const discovered = [{ ...parsed[0], recordLabel: 'Job 147880' }]
    assert.deepEqual(mergeEquipmentDeleteDependencies(parsed, discovered), discovered)
})
