import fs from 'node:fs/promises'
import path from 'node:path'

const repositoryRoot = path.resolve(import.meta.dirname, '..')
const outputDirectory = path.resolve(process.argv[2] || path.join(
    repositoryRoot,
    'outputs',
    `${new Date().toISOString().slice(0, 10)}-customer-duplicate-audit`,
))

async function loadEnvironment() {
    for (const name of ['.env', '.env.local', '.env.development.local']) {
        try {
            const text = await fs.readFile(path.join(repositoryRoot, name), 'utf8')
            for (const line of text.split(/\r?\n/)) {
                const match = line.match(/^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/)
                if (!match || process.env[match[1]]) continue
                process.env[match[1]] = match[2].trim().replace(/^(['"])(.*)\1$/, '$2')
            }
        } catch (error) {
            if (error?.code !== 'ENOENT') throw error
        }
    }
}

function requiredEnvironment(name) {
    const value = String(process.env[name] || '').trim()
    if (!value) throw new Error(`${name} is not configured.`)
    return value
}

async function acquireDataverseToken() {
    const origin = new URL(requiredEnvironment('DATAVERSE_URL')).origin
    const response = await fetch(`https://login.microsoftonline.com/${encodeURIComponent(requiredEnvironment('DATAVERSE_TENANT_ID'))}/oauth2/v2.0/token`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
            grant_type: 'client_credentials',
            client_id: requiredEnvironment('DATAVERSE_CLIENT_ID'),
            client_secret: requiredEnvironment('DATAVERSE_CLIENT_SECRET'),
            scope: `${origin}/.default`,
        }),
    })
    if (!response.ok) throw new Error(`Dataverse application sign-in failed (${response.status}).`)
    const body = await response.json()
    if (!body.access_token) throw new Error('Dataverse application sign-in returned no token.')
    return { origin, token: body.access_token }
}

async function fetchAll(origin, token, entitySet, select, orderBy) {
    const rows = []
    let next = new URL(`/api/data/v9.2/${entitySet}`, origin)
    next.searchParams.set('$select', select)
    if (orderBy) next.searchParams.set('$orderby', orderBy)
    while (next) {
        const response = await fetch(next, {
            headers: {
                Accept: 'application/json',
                Authorization: `Bearer ${token}`,
                Prefer: 'odata.maxpagesize=5000',
            },
        })
        if (!response.ok) throw new Error(`Dataverse ${entitySet} read failed (${response.status}).`)
        const body = await response.json()
        rows.push(...(body.value || []))
        next = body['@odata.nextLink'] ? new URL(body['@odata.nextLink']) : null
    }
    return rows
}

function normalizeText(value) {
    return String(value || '')
        .normalize('NFKD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/&/g, ' and ')
        .replace(/[^a-z0-9]+/g, ' ')
        .trim()
        .replace(/\s+/g, ' ')
}

function normalizedCustomerName(value) {
    return normalizeText(value)
        .replace(/^the\s+/, '')
        .replace(/\s+(limited|ltd|incorporated|inc|company|co)$/g, '')
        .trim()
}

function normalizePhone(value) {
    const digits = String(value || '').replace(/\D/g, '')
    return digits.length >= 7 ? digits.slice(-9) : ''
}

function normalizeEmail(value) {
    return String(value || '').trim().toLowerCase()
}

function bigrams(value) {
    if (value.length < 2) return value ? [value] : []
    return Array.from({ length: value.length - 1 }, (_, index) => value.slice(index, index + 2))
}

function diceSimilarity(left, right) {
    if (left === right) return left ? 1 : 0
    if (!left || !right) return 0
    const available = new Map()
    for (const pair of bigrams(left)) available.set(pair, (available.get(pair) || 0) + 1)
    let matches = 0
    for (const pair of bigrams(right)) {
        const count = available.get(pair) || 0
        if (!count) continue
        matches += 1
        available.set(pair, count - 1)
    }
    return (2 * matches) / (bigrams(left).length + bigrams(right).length)
}

function tokenSimilarity(left, right) {
    const leftTokens = new Set(left.split(' ').filter(Boolean))
    const rightTokens = new Set(right.split(' ').filter(Boolean))
    if (!leftTokens.size || !rightTokens.size) return 0
    const intersection = [...leftTokens].filter((token) => rightTokens.has(token)).length
    const union = new Set([...leftTokens, ...rightTokens]).size
    return intersection / union
}

function textSimilarity(left, right) {
    return Math.max(diceSimilarity(left, right), tokenSimilarity(left, right))
}

function leadingNameSimilarity(left, right) {
    const leftToken = left.split(' ').find(Boolean) || ''
    const rightToken = right.split(' ').find(Boolean) || ''
    return diceSimilarity(leftToken, rightToken)
}

function maximumSiteSimilarity(leftSites, rightSites, field) {
    let maximum = 0
    for (const left of leftSites) {
        const normalizedLeft = normalizeText(left[field])
        if (!normalizedLeft) continue
        for (const right of rightSites) {
            const normalizedRight = normalizeText(right[field])
            if (!normalizedRight) continue
            maximum = Math.max(maximum, textSimilarity(normalizedLeft, normalizedRight))
        }
    }
    return maximum
}

function hasExactSiteValue(leftSites, rightSites, field, minimumLength = 1) {
    const left = new Set(leftSites.map((site) => normalizeText(site[field])).filter((value) => value.length >= minimumLength))
    return rightSites.some((site) => left.has(normalizeText(site[field])))
}

function isActive(row) {
    return row.statecode == null || row.statecode === 0
}

function compareCustomers(left, right, sitesByCustomer) {
    const leftName = normalizeText(left.gr_name)
    const rightName = normalizeText(right.gr_name)
    const leftCoreName = normalizedCustomerName(left.gr_name)
    const rightCoreName = normalizedCustomerName(right.gr_name)
    const nameSimilarity = Math.max(
        textSimilarity(leftName, rightName),
        textSimilarity(leftCoreName, rightCoreName),
    )
    const distinctiveNameSimilarity = leadingNameSimilarity(leftCoreName, rightCoreName)
    const exactName = Boolean(leftName && leftName === rightName)
    const sameCoreName = Boolean(leftCoreName && leftCoreName === rightCoreName)
    const sameEmail = Boolean(normalizeEmail(left.gr_accountsemail)
        && normalizeEmail(left.gr_accountsemail) === normalizeEmail(right.gr_accountsemail))
    const samePhone = Boolean(normalizePhone(left.gr_accountsphone)
        && normalizePhone(left.gr_accountsphone) === normalizePhone(right.gr_accountsphone))
    const leftSites = sitesByCustomer.get(left.gr_customerid.toLowerCase()) || []
    const rightSites = sitesByCustomer.get(right.gr_customerid.toLowerCase()) || []
    const exactAddress = hasExactSiteValue(leftSites, rightSites, 'gr_address', 8)
    const addressSimilarity = maximumSiteSimilarity(leftSites, rightSites, 'gr_address')
    const exactDistinctiveSiteName = hasExactSiteValue(leftSites, rightSites, 'gr_name', 5)
    const siteNameSimilarity = maximumSiteSimilarity(leftSites, rightSites, 'gr_name')

    const reasons = []
    if (exactName) reasons.push('Exact normalized Customer name')
    else if (sameCoreName) reasons.push('Same Customer name after legal suffixes are removed')
    else if (nameSimilarity >= .82) reasons.push(`Customer names are ${Math.round(nameSimilarity * 100)}% similar`)
    if (sameEmail) reasons.push('Same accounts email')
    if (samePhone) reasons.push('Same accounts phone')
    if (exactAddress) reasons.push('Same Site address')
    else if (addressSimilarity >= .9) reasons.push(`Site addresses are ${Math.round(addressSimilarity * 100)}% similar`)
    if (exactDistinctiveSiteName) reasons.push('Same Site name')
    else if (siteNameSimilarity >= .92) reasons.push(`Site names are ${Math.round(siteNameSimilarity * 100)}% similar`)

    let confidence = null
    if (exactName || sameCoreName || sameEmail || samePhone && nameSimilarity >= .65 || exactAddress && nameSimilarity >= .55) {
        confidence = 'High'
    } else if (nameSimilarity >= .9 || addressSimilarity >= .92 && nameSimilarity >= .65 || siteNameSimilarity >= .95 && nameSimilarity >= .72) {
        confidence = 'Medium'
    } else if (nameSimilarity >= .82 && distinctiveNameSimilarity >= .55
        || addressSimilarity >= .9 && nameSimilarity >= .55) {
        confidence = 'Low'
    }
    if (!confidence) return null
    return {
        confidence,
        score: Math.round(Math.max(nameSimilarity, addressSimilarity * .9, siteNameSimilarity * .8) * 100),
        reasons,
        left: customerSummary(left, leftSites),
        right: customerSummary(right, rightSites),
    }
}

function customerSummary(customer, sites) {
    return {
        id: customer.gr_customerid,
        name: String(customer.gr_name || '').trim(),
        status: isActive(customer) ? 'Active' : 'Inactive',
        createdOn: customer.createdon || '',
        sites: sites.map((site) => ({
            id: site.gr_siteid,
            name: String(site.gr_name || '').trim(),
            address: String(site.gr_address || '').trim(),
            status: isActive(site) ? 'Active' : 'Inactive',
            createdOn: site.createdon || '',
        })),
    }
}

function markdownCell(value) {
    return String(value ?? '').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ').trim()
}

function siteSummary(sites) {
    if (!sites.length) return 'No Sites'
    return sites.map((site) => site.address ? `${site.name} — ${site.address}` : site.name || 'Unnamed Site').join('; ')
}

function buildMarkdown(generatedOn, customers, sitesByCustomer, candidates) {
    const counts = Object.fromEntries(['High', 'Medium', 'Low'].map((confidence) => [
        confidence,
        candidates.filter((candidate) => candidate.confidence === confidence).length,
    ]))
    const rows = customers.flatMap((customer) => {
        const sites = sitesByCustomer.get(customer.gr_customerid.toLowerCase()) || []
        if (!sites.length) return [[customer, null]]
        return sites.map((site) => [customer, site])
    })
    return `# Dataverse Customer and Site duplicate audit

Generated: ${generatedOn}

This is a read-only candidate report. Similarity is evidence for review, not permission to merge or delete records.

## Summary

- Customers: ${customers.length.toLocaleString()}
- Active Customers checked for duplicates: ${customers.filter(isActive).length.toLocaleString()}
- Sites: ${[...sitesByCustomer.values()].flat().length.toLocaleString()}
- High-confidence candidate pairs: ${counts.High.toLocaleString()}
- Medium-confidence candidate pairs: ${counts.Medium.toLocaleString()}
- Low-confidence candidate pairs: ${counts.Low.toLocaleString()}

## Duplicate candidates

| Confidence | Score | Customer A | Created | Customer A Sites | Customer B | Created | Customer B Sites | Reasons |
| --- | ---: | --- | --- | --- | --- | --- | --- | --- |
${candidates.length ? candidates.map((candidate) => `| ${candidate.confidence} | ${candidate.score}% | ${markdownCell(candidate.left.name)} | ${candidate.left.createdOn.slice(0, 10) || 'Unknown'} | ${markdownCell(siteSummary(candidate.left.sites))} | ${markdownCell(candidate.right.name)} | ${candidate.right.createdOn.slice(0, 10) || 'Unknown'} | ${markdownCell(siteSummary(candidate.right.sites))} | ${markdownCell(candidate.reasons.join('; '))} |`).join('\n') : '| — | — | No duplicate candidates found | — | — | — | — | — | — |'}

## Complete Customer and Site list

| Customer status | Customer | Customer ID | Site status | Site | Address | Site ID |
| --- | --- | --- | --- | --- | --- | --- |
${rows.map(([customer, site]) => `| ${isActive(customer) ? 'Active' : 'Inactive'} | ${markdownCell(customer.gr_name)} | ${customer.gr_customerid} | ${site ? isActive(site) ? 'Active' : 'Inactive' : '—'} | ${markdownCell(site?.gr_name || 'No Sites')} | ${markdownCell(site?.gr_address || '')} | ${site?.gr_siteid || '—'} |`).join('\n')}
`
}

await loadEnvironment()
const { origin, token } = await acquireDataverseToken()
const [customers, sites] = await Promise.all([
    fetchAll(
        origin,
        token,
        'gr_customers',
        'gr_customerid,gr_name,gr_accountsphone,gr_accountsemail,createdon,modifiedon,statecode',
        'gr_name asc',
    ),
    fetchAll(
        origin,
        token,
        'gr_sites',
        'gr_siteid,gr_name,gr_address,_gr_customer_value,createdon,modifiedon,statecode',
        'gr_name asc',
    ),
])

const sitesByCustomer = new Map()
for (const site of sites) {
    const customerId = String(site._gr_customer_value || '').toLowerCase()
    if (!customerId) continue
    const customerSites = sitesByCustomer.get(customerId) || []
    customerSites.push(site)
    sitesByCustomer.set(customerId, customerSites)
}

const activeCustomers = customers.filter(isActive)
const candidates = []
for (let leftIndex = 0; leftIndex < activeCustomers.length; leftIndex += 1) {
    for (let rightIndex = leftIndex + 1; rightIndex < activeCustomers.length; rightIndex += 1) {
        const candidate = compareCustomers(activeCustomers[leftIndex], activeCustomers[rightIndex], sitesByCustomer)
        if (candidate) candidates.push(candidate)
    }
}
const confidenceOrder = { High: 0, Medium: 1, Low: 2 }
candidates.sort((left, right) => confidenceOrder[left.confidence] - confidenceOrder[right.confidence]
    || right.score - left.score
    || left.left.name.localeCompare(right.left.name))

const generatedOn = new Date().toISOString()
const customerSummaries = customers.map((customer) => customerSummary(
    customer,
    sitesByCustomer.get(customer.gr_customerid.toLowerCase()) || [],
))
await fs.mkdir(outputDirectory, { recursive: true })
await Promise.all([
    fs.writeFile(
        path.join(outputDirectory, 'customer-duplicate-audit.md'),
        buildMarkdown(generatedOn, customers, sitesByCustomer, candidates),
    ),
    fs.writeFile(
        path.join(outputDirectory, 'customer-duplicate-audit.json'),
        JSON.stringify({ generatedOn, customerCount: customers.length, siteCount: sites.length, candidates, customers: customerSummaries }, null, 2),
    ),
])

const counts = Object.fromEntries(['High', 'Medium', 'Low'].map((confidence) => [
    confidence.toLowerCase(),
    candidates.filter((candidate) => candidate.confidence === confidence).length,
]))
process.stdout.write(`${JSON.stringify({ customers: customers.length, sites: sites.length, candidates: counts })}\n`)
process.stdout.write(`Report: ${path.join(outputDirectory, 'customer-duplicate-audit.md')}\n`)
process.stdout.write('No Dataverse records were changed.\n')
