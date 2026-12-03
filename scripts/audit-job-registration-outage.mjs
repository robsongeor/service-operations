import { execFileSync } from 'node:child_process'

const origin = String(process.argv[2] || 'https://org0d4246d7.crm6.dynamics.com').replace(/\/$/, '')
if (!/^https:\/\/[a-z0-9.-]+$/i.test(origin)) {
    process.stderr.write('Use a valid HTTPS Dataverse URL.\n')
    process.exit(1)
}

function azureCli(arguments_) {
    const executable = process.platform === 'win32' ? process.env.ComSpec || 'cmd.exe' : 'az'
    const command = process.platform === 'win32' ? ['/d', '/s', '/c', 'az', ...arguments_] : arguments_
    return execFileSync(executable, command, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
}

let token
try {
    token = JSON.parse(azureCli(['account', 'get-access-token', '--resource', origin, '--output', 'json'])).accessToken
} catch {
    process.stderr.write('A delegated Dataverse token could not be obtained with the current Azure CLI session.\n')
    process.exit(1)
}

async function rows(entitySet, options) {
    const query = new URLSearchParams(options)
    const response = await fetch(`${origin}/api/data/v9.2/${entitySet}?${query}`, {
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
    })
    if (!response.ok) {
        const detail = (await response.text()).slice(0, 500).replace(/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/gi, '<guid>')
        throw new Error(`${entitySet} returned HTTP ${response.status}: ${detail}`)
    }
    return (await response.json()).value || []
}

const apis = await rows('customapis', {
    '$select': 'customapiid,uniquename',
    '$filter': "uniquename eq 'gr_RegisterJobBookJob'",
})
if (apis.length !== 1) throw new Error(`Expected one gr_RegisterJobBookJob API; found ${apis.length}.`)

const parameters = await rows('customapirequestparameters', {
    '$select': 'uniquename,type,isoptional',
    '$filter': `_customapiid_value eq ${apis[0].customapiid}`,
    '$orderby': 'uniquename asc',
})
const classification = parameters.filter((row) => row.uniquename === 'JobType' || row.uniquename === 'ServiceType')
process.stdout.write(`ACTION classification=${JSON.stringify(classification)}\n`)

const organizations = await rows('organizations', { '$select': 'plugintracelogsetting', '$top': '1' })
process.stdout.write(`TRACE_SETTING=${organizations[0]?.plugintracelogsetting ?? 'unknown'}\n`)

const equipment = await rows('gr_equipments', {
    '$select': 'gr_fleet,statecode',
    '$filter': "gr_fleet eq 'FN1523'",
    '$expand': 'gr_Site($select=gr_name,gr_address,statecode;$expand=gr_Customer($select=gr_name,statecode))',
})
process.stdout.write(`EQUIPMENT_FN1523 matches=${equipment.length}\n`)
for (const row of equipment) {
    process.stdout.write(`EQUIPMENT active=${row.statecode === 0} site=${row.gr_Site?.gr_name || 'missing'} siteActive=${row.gr_Site?.statecode === 0} addressPresent=${Boolean(String(row.gr_Site?.gr_address || '').trim())} customer=${row.gr_Site?.gr_Customer?.gr_name || 'missing'} customerActive=${row.gr_Site?.gr_Customer?.statecode === 0}\n`)
}

const mechanics = await rows('gr_mechanics', {
    '$select': 'gr_name,statecode,gr_jobassignmentenabled',
    '$filter': "gr_name eq 'Shalvin'",
})
process.stdout.write(`MECHANIC_SHALVIN matches=${mechanics.length}\n`)
for (const row of mechanics) {
    process.stdout.write(`MECHANIC active=${row.statecode === 0} assignmentEnabled=${row.gr_jobassignmentenabled !== false}\n`)
}

process.stdout.write('Read-only outage audit completed; no settings or business data were changed.\n')
