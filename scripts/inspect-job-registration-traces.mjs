import { execFileSync } from 'node:child_process'

const args = new Map(process.argv.slice(2).map((value, index, values) => {
    if (!value.startsWith('--')) return [value, true]
    const next = values[index + 1]
    return [value.slice(2), next && !next.startsWith('--') ? next : true]
}))
const origin = String(args.get('environment-url') || 'https://org0d4246d7.crm6.dynamics.com').replace(/\/$/, '')
const lastMinutes = Number(args.get('last-minutes') || 90)
if (!/^https:\/\/[a-z0-9.-]+$/i.test(origin) || !Number.isInteger(lastMinutes) || lastMinutes < 1 || lastMinutes > 240) {
    process.stderr.write('Use a valid HTTPS Dataverse URL and a 1-240 minute window.\n')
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
if (typeof token !== 'string' || !token) {
    process.stderr.write('The Azure CLI returned no Dataverse token.\n')
    process.exit(1)
}

function redact(value) {
    return String(value || '')
        .replace(/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/gi, '<guid>')
        .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, '<email>')
        .slice(0, 6000)
}

const since = new Date(Date.now() - lastMinutes * 60_000).toISOString()
const query = new URLSearchParams({
    '$select': 'createdon,typename,messagename,primaryentity,exceptiondetails,messageblock,performanceconstructorduration,performanceexecutionduration',
    '$filter': `createdon ge ${since} and (messagename eq 'gr_RegisterJobBookJob' or contains(typename,'JobRegistration') or contains(typename,'RestrictedAccessPlugin'))`,
    '$orderby': 'createdon desc',
    '$top': '50',
})
const response = await fetch(`${origin}/api/data/v9.2/plugintracelogs?${query}`, {
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
})
if (!response.ok) {
    process.stderr.write(`Dataverse trace inspection failed with HTTP ${response.status}.\n`)
    process.exit(1)
}
const rows = (await response.json()).value || []
process.stdout.write(`JOB_REGISTRATION_TRACE_COUNT=${rows.length} windowMinutes=${lastMinutes}\n`)
for (const row of rows) {
    process.stdout.write(`TRACE created=${row.createdon || ''} message=${row.messagename || ''} type=${row.typename || ''} entity=${row.primaryentity || ''}\n`)
    const exception = redact(row.exceptiondetails)
    const message = redact(row.messageblock)
    if (exception) process.stdout.write(`EXCEPTION\n${exception}\n`)
    if (message) process.stdout.write(`MESSAGE\n${message}\n`)
}
process.stdout.write('Read-only trace inspection completed; no settings or business data were changed.\n')
