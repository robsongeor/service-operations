import { fetchAllDataversePages } from '../../shared/dataverse/fetchAllDataversePages.ts'
import type {
    ServiceFamily,
    ServiceFamilyInput,
    ServiceFamilyModel,
    ServiceLevel,
    ServiceLevelInheritance,
    ServiceLevelLine,
} from '../types/servicePricing.types.ts'

const DATAVERSE_URL = import.meta.env?.VITE_DATAVERSE_URL ?? 'https://dataverse.invalid'
const API_URL = `${DATAVERSE_URL}/api/data/v9.2`

function headers(accessToken: string, includeContentType = false) {
    return {
        Authorization: `Bearer ${accessToken}`,
        Accept: 'application/json',
        ...(includeContentType ? { 'Content-Type': 'application/json' } : {}),
    }
}

async function ensureSuccess(response: Response, action: string) {
    if (response.ok) return
    const responseText = await response.text()
    let detail = responseText
    try {
        detail = JSON.parse(responseText).error?.message || responseText
    } catch {
        // Dataverse occasionally returns plain text.
    }
    throw new Error(`${action}: ${detail || `${response.status} ${response.statusText}`}`)
}

async function fetchRows<T>(collection: string, query: string, accessToken: string, signal?: AbortSignal) {
    return fetchAllDataversePages<T>(
        `${API_URL}/${collection}?${query}`,
        { cache: 'no-store', headers: { ...headers(accessToken), 'Cache-Control': 'no-cache' }, signal },
        (response) => ensureSuccess(response, `Failed to load ${collection}`),
    )
}

export async function fetchServiceFamilies(accessToken: string, signal?: AbortSignal): Promise<ServiceFamily[]> {
    const [families, models, levels, inheritances, lines] = await Promise.all([
        fetchRows<Omit<ServiceFamily, 'models' | 'levels'>>(
            'gr_servicefamilies',
            '$select=gr_servicefamilyid,gr_name,gr_sortorder&$orderby=gr_sortorder asc,gr_name asc',
            accessToken,
            signal,
        ),
        fetchRows<ServiceFamilyModel>(
            'gr_servicefamilymodels',
            '$select=gr_servicefamilymodelid,gr_name,_gr_servicefamily_value,gr_sortorder&$orderby=gr_sortorder asc',
            accessToken,
            signal,
        ),
        fetchRows<Omit<ServiceLevel, 'lines' | 'inheritedLevelIds'>>(
            'gr_servicelevels',
            '$select=gr_servicelevelid,gr_name,_gr_servicefamily_value,gr_customercoverage,gr_customerexclusions,gr_pricemethod,gr_fixedprice,gr_discountpercent,gr_sortorder&$orderby=gr_sortorder asc',
            accessToken,
            signal,
        ),
        fetchRows<ServiceLevelInheritance>(
            'gr_servicelevelinheritances',
            '$select=gr_servicelevelinheritanceid,_gr_servicelevel_value,_gr_inheritedlevel_value,gr_sortorder&$orderby=gr_sortorder asc',
            accessToken,
            signal,
        ),
        fetchRows<ServiceLevelLine>(
            'gr_servicelevellines',
            '$select=gr_servicelevellineid,gr_name,_gr_servicelevel_value,_gr_pricingitem_value,gr_description,gr_quantity,gr_unitpriceoverride,gr_sortorder&$orderby=gr_sortorder asc',
            accessToken,
            signal,
        ),
    ])

    return families.map((family) => ({
        ...family,
        models: models.filter((model) => model._gr_servicefamily_value === family.gr_servicefamilyid),
        levels: levels
            .filter((level) => level._gr_servicefamily_value === family.gr_servicefamilyid)
            .map((level) => ({
                ...level,
                lines: lines.filter((line) => line._gr_servicelevel_value === level.gr_servicelevelid),
                inheritances: inheritances
                    .filter((inheritance) => inheritance._gr_servicelevel_value === level.gr_servicelevelid)
                    .sort((first, second) => first.gr_sortorder - second.gr_sortorder)
                    ,
                inheritedLevelIds: inheritances
                    .filter((inheritance) => inheritance._gr_servicelevel_value === level.gr_servicelevelid)
                    .sort((first, second) => first.gr_sortorder - second.gr_sortorder)
                    .map((inheritance) => inheritance._gr_inheritedlevel_value),
            })),
    }))
}

type BatchOperation = {
    method: 'POST' | 'PATCH' | 'DELETE'
    path: string
    payload?: Record<string, unknown>
    ifMatch?: string
}

function addOperation(lines: string[], boundary: string, operation: BatchOperation, contentId: number) {
    lines.push(
        `--${boundary}`,
        'Content-Type: application/http',
        'Content-Transfer-Encoding: binary',
        `Content-ID: ${contentId}`,
        '',
        `${operation.method} /api/data/v9.2/${operation.path} HTTP/1.1`,
        'Accept: application/json',
        ...(operation.ifMatch ? [`If-Match: ${operation.ifMatch}`] : []),
        ...(operation.payload ? ['Content-Type: application/json', '', JSON.stringify(operation.payload)] : ['', '']),
    )
}

async function runAtomicBatch(accessToken: string, operations: BatchOperation[], action: string) {
    if (operations.length > 900) throw new Error('This service family is too large to save safely in one operation.')
    const suffix = crypto.randomUUID().replaceAll('-', '')
    const batchBoundary = `batch_${suffix}`
    const changeBoundary = `changeset_${suffix}`
    const body = [
        `--${batchBoundary}`,
        `Content-Type: multipart/mixed; boundary=${changeBoundary}`,
        '',
    ]
    operations.forEach((operation, index) => addOperation(body, changeBoundary, operation, index + 1))
    body.push(`--${changeBoundary}--`, `--${batchBoundary}--`, '')

    const response = await fetch(`${API_URL}/$batch`, {
        method: 'POST',
        headers: {
            ...headers(accessToken),
            'Content-Type': `multipart/mixed; boundary=${batchBoundary}`,
            'OData-MaxVersion': '4.0',
            'OData-Version': '4.0',
        },
        body: body.join('\r\n'),
    })
    const responseBody = await response.text()
    const statuses = [...responseBody.matchAll(/HTTP\/1\.1\s+(\d{3})/g)].map((match) => Number(match[1]))
    const failedStatus = statuses.find((status) => status >= 400)
    if (!response.ok || failedStatus || statuses.filter((status) => status >= 200 && status < 300).length !== operations.length) {
        if (response.status === 412 || failedStatus === 412) {
            throw new Error('This service family changed after you opened it. Reload the family and review the latest version before saving again.')
        }
        const errorMessage = /"message"\s*:\s*"([^"]+)/.exec(responseBody)?.[1]
        throw new Error(`${action}: ${errorMessage || 'Dataverse did not accept every change.'}`)
    }
}

function buildCreateOperations(family: ServiceFamilyInput, familyId: string): BatchOperation[] {
    const levelIds = new Map(family.levels.map((level) => [level.key, crypto.randomUUID()]))
    const operations: BatchOperation[] = [{
        method: 'POST',
        path: 'gr_servicefamilies',
        payload: {
            gr_servicefamilyid: familyId,
            gr_name: family.name.trim(),
            gr_sortorder: family.sortOrder,
        },
    }]

    family.applicableModels.forEach((model, index) => operations.push({
        method: 'POST',
        path: 'gr_servicefamilymodels',
        payload: {
            gr_servicefamilymodelid: crypto.randomUUID(),
            gr_name: model.trim(),
            'gr_ServiceFamily@odata.bind': `/gr_servicefamilies(${familyId})`,
            gr_sortorder: index,
        },
    }))

    family.levels.forEach((level, index) => {
        const levelId = levelIds.get(level.key)!
        operations.push({
            method: 'POST',
            path: 'gr_servicelevels',
            payload: {
                gr_servicelevelid: levelId,
                gr_name: level.name.trim(),
                'gr_ServiceFamily@odata.bind': `/gr_servicefamilies(${familyId})`,
                gr_customercoverage: level.customerCoverage.trim() || null,
                gr_customerexclusions: level.customerExclusions.trim() || null,
                gr_pricemethod: level.priceMethod,
                gr_fixedprice: level.fixedPrice,
                gr_discountpercent: level.discountPercent,
                gr_sortorder: index,
            },
        })
        level.lines.forEach((line, lineIndex) => operations.push({
            method: 'POST',
            path: 'gr_servicelevellines',
            payload: {
                gr_servicelevellineid: crypto.randomUUID(),
                gr_name: line.description.trim().slice(0, 200) || 'Service item',
                'gr_ServiceLevel@odata.bind': `/gr_servicelevels(${levelId})`,
                'gr_PricingItem@odata.bind': `/gr_pricingitems(${line.pricingItemId})`,
                gr_description: line.description.trim() || null,
                gr_quantity: line.quantity,
                gr_unitpriceoverride: line.unitPriceOverride,
                gr_sortorder: lineIndex,
            },
        }))
    })

    family.levels.forEach((level) => level.inheritedLevelKeys.forEach((inheritedKey, index) => {
        const levelId = levelIds.get(level.key)!
        const inheritedLevelId = levelIds.get(inheritedKey)
        if (!inheritedLevelId) return
        operations.push({
            method: 'POST',
            path: 'gr_servicelevelinheritances',
            payload: {
                gr_servicelevelinheritanceid: crypto.randomUUID(),
                gr_name: `${level.name.trim()} inherits ${family.levels.find((candidate) => candidate.key === inheritedKey)?.name.trim() ?? 'level'}`,
                'gr_ServiceLevel@odata.bind': `/gr_servicelevels(${levelId})`,
                'gr_InheritedLevel@odata.bind': `/gr_servicelevels(${inheritedLevelId})`,
                gr_sortorder: index,
            },
        })
    }))
    return operations
}

export async function saveServiceFamily(
    accessToken: string,
    family: ServiceFamilyInput,
    existing?: ServiceFamily,
): Promise<string> {
    const familyId = existing?.gr_servicefamilyid ?? family.id ?? crypto.randomUUID()
    if (existing && !existing['@odata.etag']) {
        throw new Error('This service family has no version information. Reload it before saving.')
    }
    const createOperations = buildCreateOperations(family, familyId)
    const operations: BatchOperation[] = existing ? [
        ...existing.levels.flatMap((level) => [
            ...level.lines.map((line) => ({ method: 'DELETE' as const, path: `gr_servicelevellines(${line.gr_servicelevellineid})` })),
        ]),
        ...existing.levels.flatMap((level) => level.inheritances).map((inheritance) => ({
            method: 'DELETE' as const,
            path: `gr_servicelevelinheritances(${inheritance.gr_servicelevelinheritanceid})`,
        })),
        ...existing.models.map((model) => ({ method: 'DELETE' as const, path: `gr_servicefamilymodels(${model.gr_servicefamilymodelid})` })),
        ...existing.levels.map((level) => ({ method: 'DELETE' as const, path: `gr_servicelevels(${level.gr_servicelevelid})` })),
        {
            method: 'PATCH',
            path: `gr_servicefamilies(${familyId})`,
            payload: { gr_name: family.name.trim(), gr_sortorder: family.sortOrder },
            ifMatch: existing['@odata.etag'],
        },
        ...createOperations.slice(1),
    ] : createOperations

    await runAtomicBatch(accessToken, operations, 'Failed to save service family')
    return familyId
}

export async function deleteServiceFamily(accessToken: string, family: ServiceFamily): Promise<void> {
    if (!family['@odata.etag']) {
        throw new Error('This service family has no version information. Reload it before deleting.')
    }
    const inheritanceRows = family.levels.length === 0 ? [] : await fetchRows<ServiceLevelInheritance>(
        'gr_servicelevelinheritances',
        `$select=gr_servicelevelinheritanceid,_gr_servicelevel_value,_gr_inheritedlevel_value,gr_sortorder&$filter=${family.levels.map((level) => `_gr_servicelevel_value eq ${level.gr_servicelevelid}`).join(' or ')}`,
        accessToken,
    )
    const operations: BatchOperation[] = [
        ...inheritanceRows.map((item) => ({ method: 'DELETE', path: `gr_servicelevelinheritances(${item.gr_servicelevelinheritanceid})` }) as BatchOperation),
        ...family.levels.flatMap((level) => level.lines.map((line) => ({ method: 'DELETE', path: `gr_servicelevellines(${line.gr_servicelevellineid})` }) as BatchOperation)),
        ...family.models.map((model) => ({ method: 'DELETE', path: `gr_servicefamilymodels(${model.gr_servicefamilymodelid})` }) as BatchOperation),
        ...family.levels.map((level) => ({ method: 'DELETE', path: `gr_servicelevels(${level.gr_servicelevelid})` }) as BatchOperation),
        { method: 'DELETE', path: `gr_servicefamilies(${family.gr_servicefamilyid})`, ifMatch: family['@odata.etag'] },
    ]
    await runAtomicBatch(accessToken, operations, 'Failed to delete service family')
}
