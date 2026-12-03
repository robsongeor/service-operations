import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'

const origin = String(process.argv[2] || 'https://org0d4246d7.crm6.dynamics.com').replace(/\/$/, '')
const expectedHash = 'e1a9fe24d281869b538112ebab73bf9336e9f09b128c7c3e5524fe2906e87631'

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
    '$filter': "name eq 'ServiceOperations.UnifiedJobWorkflow'",
})).value || []
if (assemblies.length !== 1) throw new Error(`Expected one workflow assembly; found ${assemblies.length}.`)
const assembly = assemblies[0]
const liveHash = createHash('sha256').update(Buffer.from(assembly.content, 'base64')).digest('hex')
if (assembly.version !== '1.0.31.0' || assembly.publickeytoken !== '0edea2881bb8578c' || liveHash !== expectedHash) {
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
    '$select': 'name,statecode,_plugintypeid_value,_sdkmessageprocessingstepsecureconfigid_value',
    '$filter': `(${typeFilter})`,
    '$top': '100',
})).value || []
const enabled = steps.filter((row) => row.statecode === 0)
const secureIds = new Set(enabled.map((row) => row._sdkmessageprocessingstepsecureconfigid_value).filter(Boolean))
const typeNames = new Map(types.map((row) => [row.plugintypeid, row.typename]))
const groupCounts = new Map([...Map.groupBy(steps, (row) => typeNames.get(row._plugintypeid_value)).entries()]
    .map(([name, rows]) => [name, { registered: rows.length, enabled: rows.filter((row) => row.statecode === 0).length }]))
const expectedGroups = new Map([
    ['ServiceOperations.JobRegistration.JobWorkflowPlugin', 4],
    ['ServiceOperations.JobRegistration.JobRegistrationPlugin', 2],
    ['ServiceOperations.JobRegistration.JobNumberInvariantPlugin', 15],
    ['ServiceOperations.Access.RestrictedAccessPlugin', 14],
])
const groupsMatch = [...expectedGroups].every(([name, count]) => groupCounts.get(name)?.registered === count && groupCounts.get(name)?.enabled === count)
if (steps.length !== 35 || enabled.length !== 35 || secureIds.size !== 1 || !groupsMatch) {
    throw new Error(`Workflow step mismatch: registered=${steps.length} enabled=${enabled.length} secureConfigs=${secureIds.size}.`)
}
process.stdout.write(`STEPS_OK registered=${steps.length} enabled=${enabled.length} guards=29 apiOperations=6 sharedSecureConfigs=${secureIds.size}\n`)

const apis = (await get('customapis', {
    '$select': 'customapiid,uniquename',
    '$filter': "uniquename eq 'gr_RegisterJobBookJob'",
})).value || []
if (apis.length !== 1) throw new Error(`Expected one registration API; found ${apis.length}.`)
const parameters = (await get('customapirequestparameters', {
    '$select': 'uniquename,type,isoptional',
    '$filter': `_customapiid_value eq ${apis[0].customapiid} and (uniquename eq 'JobType' or uniquename eq 'ServiceType')`,
    '$orderby': 'uniquename asc',
})).value || []
if (parameters.length !== 2 || parameters.some((row) => row.type !== 7 || row.isoptional !== true)) {
    throw new Error('Registration classification parameters no longer match the optional Integer contract.')
}
process.stdout.write(`API_OK ${parameters.map((row) => `${row.uniquename}=optional-integer`).join(' ')}\n`)

const roles = (await get('roles', {
    '$select': 'roleid,name',
    '$filter': "name eq 'Service Operations - Office Admin' or name eq 'Service Operations - Job Book Admin'",
})).value || []
for (const name of ['Service Operations - Office Admin', 'Service Operations - Job Book Admin']) {
    const matches = roles.filter((row) => row.name === name)
    if (matches.length !== 1) throw new Error(`Expected one ${name} role; found ${matches.length}.`)
    const direct = await get('systemuserrolescollection', { '$select': 'systemuserroleid', '$filter': `roleid eq ${matches[0].roleid}`, '$count': 'true' })
    const teams = await get('teamrolescollection', { '$select': 'teamroleid', '$filter': `roleid eq ${matches[0].roleid}`, '$count': 'true' })
    process.stdout.write(`ROLE_OK name=${name} direct=${direct['@odata.count'] ?? direct.value?.length ?? 0} teams=${teams['@odata.count'] ?? teams.value?.length ?? 0}\n`)
}

const organizations = (await get('organizations', { '$select': 'plugintracelogsetting', '$top': '1' })).value || []
if (organizations[0]?.plugintracelogsetting !== 0) throw new Error('Plug-in tracing is not Off.')
process.stdout.write('TRACE_OK setting=Off\n')
process.stdout.write('POST_DEPLOYMENT_VERIFICATION_OK read-only; no Dataverse records or settings were changed.\n')
