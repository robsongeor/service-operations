import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const origin = String(process.argv[2] || 'https://org0d4246d7.crm6.dynamics.com').replace(/\/$/, '')
const manifestPath = resolve(process.argv[3] || '.tmp/unified-job-workflow-1.0.33-equipment-drawer-access/ServiceOperations.UnifiedJobWorkflow.manifest.json')
const expected = JSON.parse(readFileSync(manifestPath, 'utf8'))
const officeUsers = [
    { upn: 'jessamynb@liftrucks.co.nz', label: 'Jess' },
    { upn: 'nargiza@liftrucks.co.nz', label: 'Nargiza' },
]

function azureCli(arguments_) {
    const executable = process.platform === 'win32' ? process.env.ComSpec || 'cmd.exe' : 'az'
    const command = process.platform === 'win32' ? ['/d', '/s', '/c', 'az', ...arguments_] : arguments_
    return execFileSync(executable, command, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
}

let token
try {
    token = JSON.parse(azureCli(['account', 'get-access-token', '--resource', origin, '--output', 'json'])).accessToken
} catch {
    process.stderr.write('A delegated Dataverse token could not be obtained.\n')
    process.exit(1)
}

async function get(entitySet, options) {
    const response = await fetch(`${origin}/api/data/v9.2/${entitySet}?${new URLSearchParams(options)}`, {
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
    })
    if (!response.ok) throw new Error(`${entitySet} returned HTTP ${response.status}.`)
    return response.json()
}

const assemblies = (await get('pluginassemblies', {
    '$select': 'pluginassemblyid,name,version,publickeytoken,content',
    '$filter': `name eq '${expected.assembly}'`,
})).value || []
if (assemblies.length !== 1) throw new Error(`Expected one workflow assembly; found ${assemblies.length}.`)
const assembly = assemblies[0]
const liveHash = createHash('sha256').update(Buffer.from(assembly.content, 'base64')).digest('hex')
if (assembly.version !== expected.version || assembly.publickeytoken !== expected.publicKeyToken || liveHash !== expected.sha256) {
    throw new Error(`Live assembly mismatch: version=${assembly.version} token=${assembly.publickeytoken} hash=${liveHash}.`)
}
process.stdout.write(`ASSEMBLY_OK version=${assembly.version} token=${assembly.publickeytoken} sha256=${liveHash}\n`)

const types = (await get('plugintypes', {
    '$select': 'plugintypeid,typename',
    '$filter': `_pluginassemblyid_value eq ${assembly.pluginassemblyid}`,
})).value || []
if (types.length !== 4) throw new Error(`Expected four plug-in types; found ${types.length}.`)
const typeFilter = types.map((row) => `_plugintypeid_value eq ${row.plugintypeid}`).join(' or ')
const steps = (await get('sdkmessageprocessingsteps', {
    '$select': 'statecode,_plugintypeid_value,_sdkmessageprocessingstepsecureconfigid_value',
    '$filter': `(${typeFilter})`,
    '$top': '100',
})).value || []
const enabled = steps.filter((row) => row.statecode === 0)
const secureIds = new Set(enabled.map((row) => row._sdkmessageprocessingstepsecureconfigid_value).filter(Boolean))
if (steps.length !== 35 || enabled.length !== 35 || secureIds.size !== 1) {
    throw new Error(`Workflow step mismatch: registered=${steps.length} enabled=${enabled.length} secureConfigs=${secureIds.size}.`)
}
process.stdout.write(`STEPS_OK registered=${steps.length} enabled=${enabled.length} sharedSecureConfigs=${secureIds.size}\n`)

const roles = (await get('roles', {
    '$select': 'roleid,name',
    '$filter': "name eq 'Service Operations - Office Admin'",
})).value || []
if (roles.length !== 1) throw new Error(`Expected one Office Admin role; found ${roles.length}.`)
const officeRole = roles[0]
const direct = await get('systemuserrolescollection', { '$select': 'systemuserroleid', '$filter': `roleid eq ${officeRole.roleid}`, '$count': 'true' })
const teams = await get('teamrolescollection', { '$select': 'teamroleid', '$filter': `roleid eq ${officeRole.roleid}`, '$count': 'true' })
if ((direct['@odata.count'] ?? direct.value?.length ?? 0) !== 2 || (teams['@odata.count'] ?? teams.value?.length ?? 0) !== 0) {
    throw new Error('Office Admin assignment counts changed unexpectedly.')
}

for (const expectedUser of officeUsers) {
    const users = (await get('systemusers', {
        '$select': 'systemuserid,fullname,isdisabled',
        '$filter': `domainname eq '${expectedUser.upn}' or internalemailaddress eq '${expectedUser.upn}'`,
    })).value || []
    if (users.length !== 1 || users[0].isdisabled) throw new Error(`${expectedUser.label} is not one enabled Dataverse user.`)
    const assignment = await get('systemuserrolescollection', {
        '$select': 'systemuserroleid',
        '$filter': `roleid eq ${officeRole.roleid} and systemuserid eq ${users[0].systemuserid}`,
        '$count': 'true',
    })
    if ((assignment['@odata.count'] ?? assignment.value?.length ?? 0) !== 1) throw new Error(`${expectedUser.label} does not hold Office Admin exactly once.`)
    process.stdout.write(`USER_OK name=${expectedUser.label} enabled=true role=Office_Admin\n`)
}

const organizations = (await get('organizations', { '$select': 'plugintracelogsetting', '$top': '1' })).value || []
if (organizations[0]?.plugintracelogsetting !== 0) throw new Error('Plug-in tracing is not Off.')
process.stdout.write('TRACE_OK setting=Off\n')
process.stdout.write('WOF_REGO_ACCESS_DEPLOYMENT_OK read-only verification; no Dataverse records or settings were changed.\n')
