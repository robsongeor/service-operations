const test = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { join } = require('node:path')
const { getJobCardCompletionDataverseApplicationToken } = require('../api/services/dataverseApplicationToken')

const original = { ...process.env }

test.beforeEach(() => {
    process.env.DATAVERSE_URL = 'https://completion-test.invalid'
    for (const key of ['TENANT_ID', 'CLIENT_ID', 'CLIENT_SECRET']) delete process.env[`JOB_CARD_COMPLETION_DATAVERSE_${key}`]
})

test.afterEach(() => {
    for (const key of Object.keys(process.env)) if (!(key in original)) delete process.env[key]
    Object.assign(process.env, original)
})

test('completion credentials fail closed without borrowing another application identity', async () => {
    Object.assign(process.env, {
        DATAVERSE_CLIENT_ID: 'portal',
        GREENTREE_DATAVERSE_CLIENT_ID: 'greentree',
        JOB_CARD_METER_DATAVERSE_CLIENT_ID: 'meter',
        TIMECLOUD_DATAVERSE_CLIENT_ID: 'timecloud',
    })
    const fetchImpl = () => { throw new Error('Token request must not be sent') }
    await assert.rejects(getJobCardCompletionDataverseApplicationToken({ fetchImpl }), /dedicated/)
    for (const reserved of ['PORTAL', 'greentree', 'meter', 'timecloud']) {
        process.env.JOB_CARD_COMPLETION_DATAVERSE_CLIENT_ID = reserved
        await assert.rejects(getJobCardCompletionDataverseApplicationToken({ fetchImpl }), /dedicated/)
    }
})

test('completion token request uses only the dedicated credential', async () => {
    Object.assign(process.env, {
        JOB_CARD_COMPLETION_DATAVERSE_TENANT_ID: 'completion-tenant',
        JOB_CARD_COMPLETION_DATAVERSE_CLIENT_ID: 'completion-app',
        JOB_CARD_COMPLETION_DATAVERSE_CLIENT_SECRET: 'fixture-secret',
    })
    const token = await getJobCardCompletionDataverseApplicationToken({ fetchImpl: async (url, request) => {
        assert.equal(url, 'https://login.microsoftonline.com/completion-tenant/oauth2/v2.0/token')
        assert.deepEqual(Object.fromEntries(request.body), {
            grant_type: 'client_credentials',
            client_id: 'completion-app',
            client_secret: 'fixture-secret',
            scope: 'https://completion-test.invalid/.default',
        })
        return Response.json({ access_token: 'completion-token' })
    } })
    assert.equal(token, 'completion-token')
})

test('completion deployment contract is dedicated, exact and guarded before activation', () => {
    const read = (file) => readFileSync(join(__dirname, '..', file), 'utf8')
    const contract = JSON.parse(read('dataverse/access/job-card-completion-writer.json'))
    assert.equal(contract.baselineRole, null)
    assert.equal(contract.minimumAssemblyVersion, '1.0.34.0')
    assert.deepEqual(contract.privileges.map(({ name }) => name), [
        'prvReadgr_Job', 'prvWritegr_Job', 'prvReadgr_Equipment', 'prvWritegr_Equipment',
        'prvReadUser', 'prvReadRole', 'prvReadTeam',
    ])
    assert.ok(contract.privileges.every(({ depth }) => depth === 'Global'))
    assert.ok(contract.prohibited.includes('human-role-assignment'))
    assert.ok(contract.prohibited.includes('shared-greentree-identity'))
    const configure = read('scripts/configure-job-card-completion-guard.ps1')
    assert.match(configure, /\$Mode = 'Plan'/)
    assert.match(configure, /ConfirmExactCompletionWriter/)
    assert.match(configure, /ConfirmExclusiveDeploymentWindow/)
    assert.match(configure, /ExecuteTransactionRequest/)
    assert.match(configure, /\[IO\.FileMode\]::CreateNew/)
    assert.doesNotMatch(configure, /ClientSecret|AddPrivilegesRoleRequest|AssociateRequest/)
})
