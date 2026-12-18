import type { IncomingMessage, ServerResponse } from 'node:http'
import { Buffer } from 'node:buffer'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { defineConfig, loadEnv, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'

const require = createRequire(import.meta.url)
const siteCheckAssignmentService = require('./api/services/siteCheckAssignmentService') as {
  generate: (request: LocalFunctionRequest) => Promise<LocalFunctionResponse>
  revoke: (request: LocalFunctionRequest) => Promise<LocalFunctionResponse>
  handlePublicGet: (request: LocalFunctionRequest) => Promise<LocalFunctionResponse>
  submitJob: (request: LocalFunctionRequest) => Promise<LocalFunctionResponse>
  jsonResponse: (status: number, body: object, headers?: Record<string, string>) => LocalFunctionResponse
}
const chargeableInvoicePreviewService = require('./api/services/chargeableInvoicePreviewService') as {
  preview: (request: LocalFunctionRequest) => Promise<LocalFunctionResponse>
  jsonResponse: (status: number, body: object, headers?: Record<string, string>) => LocalFunctionResponse
}
const equipmentGeocodingService = require('./api/services/equipmentGeocodingService') as {
  geocode: (request: LocalFunctionRequest) => Promise<LocalFunctionResponse>
  searchAddresses: (request: LocalFunctionRequest) => Promise<LocalFunctionResponse>
  jsonResponse: (status: number, body: object, headers?: Record<string, string>) => LocalFunctionResponse
}
const equipmentPhotoService = require('./api/services/equipmentPhotoService') as {
  searchJobs: (request: LocalFunctionRequest) => Promise<LocalFunctionResponse>
  upload: (request: LocalFunctionRequest) => Promise<LocalFunctionResponse>
  jsonResponse: (status: number, body: object, headers?: Record<string, string>) => LocalFunctionResponse
}
const mapTileService = require('./api/services/mapTileService') as {
  getTile: (request: LocalFunctionRequest & { params: Record<string, string> }) => Promise<LocalFunctionResponse>
}
const serviceCoordinationService = require('./api/services/serviceCoordinationService') as {
  handleServiceCoordination: (request: LocalFunctionRequest) => Promise<LocalFunctionResponse>
  jsonResponse: (status: number, body: object, headers?: Record<string, string>) => LocalFunctionResponse
}
const workshopAssistantService = require('./api/services/workshopAssistantService') as {
  handleWorkshopAssistant: (request: LocalFunctionRequest) => Promise<LocalFunctionResponse>
  jsonResponse: (status: number, body: object, headers?: Record<string, string>) => LocalFunctionResponse
}
const greenTreeEquipmentHistoryService = require('./api/services/greenTreeEquipmentHistoryService') as {
  handleGreenTreeEquipmentHistory: (request: LocalFunctionRequest) => Promise<LocalFunctionResponse>
  jsonResponse: (status: number, body: object, headers?: Record<string, string>) => LocalFunctionResponse
}
type GreenTreeJobChangesEndpoint = (
  context: { res?: LocalFunctionResponse },
  request: LocalFunctionRequest,
) => Promise<void>
type GreenTreeJobChangesModule = GreenTreeJobChangesEndpoint & {
  localDevelopment: GreenTreeJobChangesEndpoint
}

const LIFTTRUCKS_API_ORIGIN = 'https://webview.liftrucks.co.nz'
const LIFTTRUCKS_TIMEOUT_MS = 15_000

function sendJson(response: ServerResponse, statusCode: number, body: object) {
  response.statusCode = statusCode
  response.setHeader('Content-Type', 'application/json; charset=utf-8')
  response.end(JSON.stringify(body))
}

type LocalFunctionRequest = {
  method?: string
  headers: Record<string, string | string[] | undefined>
  query?: Record<string, string>
  body?: Record<string, unknown>
}

type LocalFunctionResponse = {
  status: number
  headers?: Record<string, string>
  body?: string | Buffer
}

async function readJsonBody(request: IncomingMessage) {
  const chunks: Buffer[] = []
  for await (const chunk of request) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk))
  if (chunks.length === 0) return {}
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8')) as Record<string, unknown>
  } catch {
    return null
  }
}

async function readLimitedJsonBody(request: IncomingMessage, maximumBytes: number) {
  const chunks: Buffer[] = []
  let length = 0
  for await (const chunk of request) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
    length += buffer.length
    if (length > maximumBytes) return { tooLarge: true as const, body: null }
    chunks.push(buffer)
  }
  if (chunks.length === 0) return { tooLarge: false as const, body: {} }
  try {
    return {
      tooLarge: false as const,
      body: JSON.parse(Buffer.concat(chunks).toString('utf8')) as Record<string, unknown>,
    }
  } catch {
    return { tooLarge: false as const, body: null }
  }
}

function sendFunctionResponse(response: ServerResponse, result: LocalFunctionResponse) {
  response.statusCode = result.status
  Object.entries(result.headers ?? {}).forEach(([name, value]) => response.setHeader(name, value))
  response.end(result.body ?? '')
}

function jobSubmissionProxy(env: Record<string, string | undefined>): Plugin {
  for (const name of ['JOB_CARD_STORAGE_MODE', 'JOB_CARD_LOCAL_DEVELOPMENT', 'JOB_CARD_NOTIFICATION_MODE', 'JOB_CARD_COORDINATION_SUMMARY_ENABLED', 'AZURE_STORAGE_CONNECTION_STRING', 'JOB_CARD_TABLE_NAME', 'JOB_CARD_PHOTO_CONTAINER', 'ACS_EMAIL_CONNECTION_STRING', 'ACS_EMAIL_SENDER', 'JOB_CARD_REVIEW_EMAIL_TO', 'JOB_CARD_REVIEWER_EMAILS', 'APP_PUBLIC_URL']) {
    if (env[name]) process.env[name] ||= env[name]
  }
  process.env.DATAVERSE_URL ||= env.DATAVERSE_URL || env.VITE_DATAVERSE_URL
  process.env.DATAVERSE_TENANT_ID ||= env.DATAVERSE_TENANT_ID || env.VITE_MSAL_TENANT_ID
  process.env.DATAVERSE_CLIENT_ID ||= env.DATAVERSE_CLIENT_ID
  process.env.DATAVERSE_CLIENT_SECRET ||= env.DATAVERSE_CLIENT_SECRET

  const servicePath = require.resolve('./api/services/jobSubmissionService')
  const sharedSubmissionProxyPath = require.resolve('./api/services/jobSubmissionProxy')
  const sharedReviewProxyPath = require.resolve('./api/services/jobCardReviewsProxy')
  const loadService = () => {
    // The browser can hot-reload its API client while Vite otherwise retains the
    // CommonJS server module. Reload per request so delegated-auth header changes
    // cannot leave localhost running mismatched client and server versions.
    delete require.cache[servicePath]
    return require('./api/services/jobSubmissionService') as {
      generate: (request: LocalFunctionRequest) => Promise<LocalFunctionResponse>
      handlePublicGet: (request: LocalFunctionRequest) => Promise<LocalFunctionResponse>
      handlePublicPost: (request: LocalFunctionRequest) => Promise<LocalFunctionResponse>
      handleReviewRequest: (request: LocalFunctionRequest) => Promise<LocalFunctionResponse>
      jsonResponse: (status: number, body: object, headers?: Record<string, string>) => LocalFunctionResponse
    }
  }

  const installMiddleware = (middlewares: { use: (handler: (request: IncomingMessage, response: ServerResponse, next: () => void) => void) => void }) => {
    middlewares.use((request, response, next) => {
      if (!request.url) return next()
      const requestUrl = new URL(request.url, 'http://localhost')
      const reviewRoute = requestUrl.pathname.match(/^\/api\/jobcardreviews(?:\/([^/]+))?(?:\/([^/]+))?$/)
      if (requestUrl.pathname !== '/api/jobsubmission' && !reviewRoute) return next()

      void (async () => {
        try {
          const jobSubmissionService = loadService()
          const parsed = request.method === 'POST' ? await readLimitedJsonBody(request, 15 * 1024 * 1024) : { body: {}, tooLarge: false }
          if (parsed.tooLarge) return sendFunctionResponse(response, jobSubmissionService.jsonResponse(413, { error: 'The request is too large.' }))
          const body: Record<string, unknown> | null = parsed.body
          if (body === null) {
            return sendFunctionResponse(response, jobSubmissionService.jsonResponse(400, { error: 'The request body is invalid.' }))
          }
          const localRequest: LocalFunctionRequest = {
            method: request.method,
            headers: request.headers,
            query: { ...Object.fromEntries(requestUrl.searchParams), ...(reviewRoute ? { reviewId: reviewRoute[1] || '', photoId: reviewRoute[2] || '' } : {}) },
            body,
          }
          let result: LocalFunctionResponse
          const sharedBackend = require(sharedSubmissionProxyPath) as {
            usesSharedBackend: (request: LocalFunctionRequest) => boolean
            proxyJobSubmission: (request: LocalFunctionRequest) => Promise<LocalFunctionResponse>
          }
          if (sharedBackend.usesSharedBackend(localRequest)) {
            if (reviewRoute) {
              const sharedReviews = require(sharedReviewProxyPath) as {
                proxyJobCardReviews: (request: LocalFunctionRequest & { params: Record<string, string> }) => Promise<LocalFunctionResponse>
              }
              result = await sharedReviews.proxyJobCardReviews({
                ...localRequest,
                query: Object.fromEntries(requestUrl.searchParams),
                params: { reviewId: reviewRoute[1] || '', photoId: reviewRoute[2] || '' },
              })
            } else result = await sharedBackend.proxyJobSubmission(localRequest)
          } else if (reviewRoute) result = await jobSubmissionService.handleReviewRequest(localRequest)
          else if (request.method === 'GET') result = await jobSubmissionService.handlePublicGet(localRequest)
          else if (request.method === 'POST' && body.action === 'generate') result = await jobSubmissionService.generate(localRequest)
          else if (request.method === 'POST') result = await jobSubmissionService.handlePublicPost(localRequest)
          else result = jobSubmissionService.jsonResponse(405, { error: 'Method not allowed.' }, { Allow: 'GET, POST' })
          sendFunctionResponse(response, result)
        } catch {
          sendFunctionResponse(response, loadService().jsonResponse(503, {
            code: 'temporary',
            error: 'The job card service is temporarily unavailable.',
          }))
        }
      })()
    })
  }
  return {
    name: 'job-submission-api-proxy',
    configureServer(server) {
      installMiddleware(server.middlewares)
    },
    configurePreviewServer(server) {
      installMiddleware(server.middlewares)
    },
  }
}

function equipmentPhotoProxy(env: Record<string, string | undefined>): Plugin {
  const serverSettings = [
    'DATAVERSE_URL', 'DATAVERSE_TENANT_ID', 'EQUIPMENT_PHOTO_UPLOAD_ENABLED',
    'SHAREPOINT_TENANT_ID', 'SHAREPOINT_CLIENT_ID', 'SHAREPOINT_CLIENT_SECRET',
    'SHAREPOINT_HOSTNAME', 'SHAREPOINT_SITE_PATH', 'SHAREPOINT_LIBRARY_NAME', 'SHAREPOINT_ROOT_FOLDER',
  ]
  serverSettings.forEach((name) => {
    process.env[name] ||= env[name]
  })
  process.env.DATAVERSE_URL ||= env.VITE_DATAVERSE_URL
  process.env.DATAVERSE_TENANT_ID ||= env.VITE_MSAL_TENANT_ID
  const maximumRequestBytes = 11 * 1024 * 1024

  const installMiddleware = (middlewares: { use: (handler: (request: IncomingMessage, response: ServerResponse, next: () => void) => void) => void }) => {
    middlewares.use((request, response, next) => {
      if (!request.url) return next()
      const requestUrl = new URL(request.url, 'http://localhost')
      if (requestUrl.pathname !== '/api/equipmentphotos') return next()
      void (async () => {
        let body: Record<string, unknown> = {}
        if (request.method === 'POST') {
          const parsed = await readLimitedJsonBody(request, maximumRequestBytes)
          if (parsed.tooLarge) return sendFunctionResponse(response, equipmentPhotoService.jsonResponse(413, { error: 'The photo upload request is too large.' }))
          if (parsed.body === null) return sendFunctionResponse(response, equipmentPhotoService.jsonResponse(400, { error: 'The request body is invalid.' }))
          body = parsed.body
        }
        const localRequest: LocalFunctionRequest = {
          method: request.method,
          headers: request.headers,
          query: Object.fromEntries(requestUrl.searchParams),
          body,
        }
        const result = request.method === 'GET'
          ? await equipmentPhotoService.searchJobs(localRequest)
          : request.method === 'POST'
            ? await equipmentPhotoService.upload(localRequest)
            : equipmentPhotoService.jsonResponse(405, { error: 'Method not allowed.' }, { Allow: 'GET, POST' })
        sendFunctionResponse(response, result)
      })().catch(() => sendFunctionResponse(response, equipmentPhotoService.jsonResponse(503, { error: 'The equipment photo service is temporarily unavailable.' })))
    })
  }
  return {
    name: 'equipment-photo-api-proxy',
    configureServer(server) { installMiddleware(server.middlewares) },
    configurePreviewServer(server) { installMiddleware(server.middlewares) },
  }
}

function siteCheckAssignmentProxy(env: Record<string, string | undefined>): Plugin {
  process.env.DATAVERSE_URL ||= env.DATAVERSE_URL || env.VITE_DATAVERSE_URL
  process.env.DATAVERSE_TENANT_ID ||= env.DATAVERSE_TENANT_ID || env.VITE_MSAL_TENANT_ID
  process.env.DATAVERSE_CLIENT_ID ||= env.DATAVERSE_CLIENT_ID
  process.env.DATAVERSE_CLIENT_SECRET ||= env.DATAVERSE_CLIENT_SECRET

  const installMiddleware = (middlewares: { use: (handler: (request: IncomingMessage, response: ServerResponse, next: () => void) => void) => void }) => {
    middlewares.use((request, response, next) => {
      if (!request.url) return next()
      const requestUrl = new URL(request.url, 'http://localhost')
      if (requestUrl.pathname !== '/api/sitecheckassignment') return next()

      void (async () => {
        try {
          const body = request.method === 'POST' ? await readJsonBody(request) : {}
          if (body === null) {
            return sendFunctionResponse(response, siteCheckAssignmentService.jsonResponse(400, { error: 'The request body is invalid.' }))
          }
          const localRequest: LocalFunctionRequest = {
            method: request.method,
            headers: request.headers,
            query: Object.fromEntries(requestUrl.searchParams),
            body,
          }
          let result: LocalFunctionResponse
          if (request.method === 'GET') result = await siteCheckAssignmentService.handlePublicGet(localRequest)
          else if (request.method === 'POST' && body.action === 'generate') result = await siteCheckAssignmentService.generate(localRequest)
          else if (request.method === 'POST' && body.action === 'revoke') result = await siteCheckAssignmentService.revoke(localRequest)
          else if (request.method === 'POST' && body.action === 'submitJob') result = await siteCheckAssignmentService.submitJob(localRequest)
          else result = siteCheckAssignmentService.jsonResponse(405, { error: 'Method not allowed.' }, { Allow: 'GET, POST' })
          sendFunctionResponse(response, result)
        } catch (error) {
          console.error('Local Site Check assignment request failed.', error)
          sendFunctionResponse(response, siteCheckAssignmentService.jsonResponse(503, {
            code: 'temporary',
            error: 'The Site Check assignment service is temporarily unavailable.',
          }))
        }
      })()
    })
  }
  return {
    name: 'site-check-assignment-api-proxy',
    configureServer(server) {
      installMiddleware(server.middlewares)
    },
    configurePreviewServer(server) {
      installMiddleware(server.middlewares)
    },
  }
}

function chargeableInvoicePreviewProxy(env: Record<string, string | undefined>): Plugin {
  process.env.DATAVERSE_URL ||= env.DATAVERSE_URL || env.VITE_DATAVERSE_URL
  process.env.CHARGEABLE_INVOICE_PREVIEW_ENABLED ||= env.CHARGEABLE_INVOICE_PREVIEW_ENABLED
  const maximumRequestBytes = 7 * 1024 * 1024 + 4096

  const installMiddleware = (middlewares: { use: (handler: (request: IncomingMessage, response: ServerResponse, next: () => void) => void) => void }) => {
    middlewares.use((request, response, next) => {
      if (!request.url) return next()
      const requestUrl = new URL(request.url, 'http://localhost')
      if (requestUrl.pathname !== '/api/chargeableinvoicepreview') return next()

      void (async () => {
        if (request.method !== 'POST') {
          return sendFunctionResponse(response, chargeableInvoicePreviewService.jsonResponse(405, { error: 'Method not allowed.' }, { Allow: 'POST' }))
        }
        const parsed = await readLimitedJsonBody(request, maximumRequestBytes)
        if (parsed.tooLarge) {
          return sendFunctionResponse(response, chargeableInvoicePreviewService.jsonResponse(413, { error: 'The invoice preview request is too large.' }))
        }
        if (parsed.body === null) {
          return sendFunctionResponse(response, chargeableInvoicePreviewService.jsonResponse(400, { error: 'The request body is invalid.' }))
        }
        const result = await chargeableInvoicePreviewService.preview({
          method: request.method,
          headers: request.headers,
          body: parsed.body,
        })
        sendFunctionResponse(response, result)
      })().catch(() => {
        sendFunctionResponse(response, chargeableInvoicePreviewService.jsonResponse(503, {
          error: 'Invoice preview is temporarily unavailable.',
        }))
      })
    })
  }

  return {
    name: 'chargeable-invoice-preview-api-proxy',
    configureServer(server) {
      installMiddleware(server.middlewares)
    },
    configurePreviewServer(server) {
      installMiddleware(server.middlewares)
    },
  }
}

function chargeableInvoiceApprovalProxy(env: Record<string, string | undefined>): Plugin {
  process.env.DATAVERSE_URL ||= env.DATAVERSE_URL || env.VITE_DATAVERSE_URL
  process.env.CHARGEABLE_INVOICE_APPROVAL_ENABLED ||= env.CHARGEABLE_INVOICE_APPROVAL_ENABLED
  const maximumRequestBytes = 8192

  const installMiddleware = (middlewares: { use: (handler: (request: IncomingMessage, response: ServerResponse, next: () => void) => void) => void }) => {
    // Azure installs API-only PDF packages when it builds the managed Functions directory.
    // Load them only when Vite actually starts local middleware, not while production config loads.
    const approvalServicePath = require.resolve('./api/services/chargeableInvoiceApprovalService')
    const approvalPdfPath = require.resolve('./api/services/chargeableInvoiceApprovalPdf')
    const greenTreePartyBlocksPath = require.resolve('./api/services/greenTreePartyBlocks')
    const loadApprovalService = () => {
      // Vite hot-reloads the browser, but Node otherwise retains these CommonJS modules until restart.
      // Reload both modules per local request so client and server template versions cannot diverge.
      delete require.cache[approvalServicePath]
      delete require.cache[approvalPdfPath]
      delete require.cache[greenTreePartyBlocksPath]
      return require('./api/services/chargeableInvoiceApprovalService') as {
        generate: (request: LocalFunctionRequest) => Promise<LocalFunctionResponse>
      }
    }
    middlewares.use((request, response, next) => {
      if (!request.url) return next()
      const requestUrl = new URL(request.url, 'http://localhost')
      if (requestUrl.pathname !== '/api/chargeableinvoiceapproval') return next()

      void (async () => {
        if (request.method !== 'POST') {
          return sendFunctionResponse(response, chargeableInvoicePreviewService.jsonResponse(405, { error: 'Method not allowed.' }, { Allow: 'POST' }))
        }
        const parsed = await readLimitedJsonBody(request, maximumRequestBytes)
        if (parsed.tooLarge) {
          return sendFunctionResponse(response, chargeableInvoicePreviewService.jsonResponse(413, { error: 'The approval PDF request is too large.' }))
        }
        if (parsed.body === null) {
          return sendFunctionResponse(response, chargeableInvoicePreviewService.jsonResponse(400, { error: 'The request body is invalid.' }))
        }
        sendFunctionResponse(response, await loadApprovalService().generate({
          method: request.method,
          headers: request.headers,
          body: parsed.body,
        }))
      })().catch(() => {
        sendFunctionResponse(response, chargeableInvoicePreviewService.jsonResponse(503, {
          error: 'Approval PDF generation is temporarily unavailable.',
        }))
      })
    })
  }

  return {
    name: 'chargeable-invoice-approval-api-proxy',
    configureServer(server) { installMiddleware(server.middlewares) },
    configurePreviewServer(server) { installMiddleware(server.middlewares) },
  }
}

function equipmentGeocodingProxy(env: Record<string, string | undefined>): Plugin {
  process.env.DATAVERSE_URL ||= env.DATAVERSE_URL || env.VITE_DATAVERSE_URL
  process.env.GEOAPIFY_API_KEY ||= env.GEOAPIFY_API_KEY
  const maximumRequestBytes = 128 * 1024

  const installMiddleware = (middlewares: { use: (handler: (request: IncomingMessage, response: ServerResponse, next: () => void) => void) => void }) => {
    middlewares.use((request, response, next) => {
      if (!request.url) return next()
      const requestUrl = new URL(request.url, 'http://localhost')
      if (requestUrl.pathname !== '/api/equipmentgeocode' && requestUrl.pathname !== '/api/addresssearch') return next()

      void (async () => {
        if (request.method !== 'POST') {
          return sendFunctionResponse(response, equipmentGeocodingService.jsonResponse(405, { error: 'Method not allowed.' }, { Allow: 'POST' }))
        }
        const parsed = await readLimitedJsonBody(request, maximumRequestBytes)
        if (parsed.tooLarge) {
          return sendFunctionResponse(response, equipmentGeocodingService.jsonResponse(413, { error: 'The location request is too large.' }))
        }
        if (parsed.body === null) {
          return sendFunctionResponse(response, equipmentGeocodingService.jsonResponse(400, { error: 'The request body is invalid.' }))
        }
        const handler = requestUrl.pathname === '/api/addresssearch'
          ? equipmentGeocodingService.searchAddresses
          : equipmentGeocodingService.geocode
        sendFunctionResponse(response, await handler({
          method: request.method,
          headers: request.headers,
          body: parsed.body,
        }))
      })().catch(() => {
        sendFunctionResponse(response, equipmentGeocodingService.jsonResponse(503, {
          error: 'Equipment map geocoding is temporarily unavailable.',
        }))
      })
    })
  }

  return {
    name: 'equipment-geocoding-api-proxy',
    configureServer(server) { installMiddleware(server.middlewares) },
    configurePreviewServer(server) { installMiddleware(server.middlewares) },
  }
}

function liftTrucksProxy(env: Record<string, string | undefined>): Plugin {
  const validateAuthenticatedUser = async (request: IncomingMessage, response: ServerResponse) => {
    const authorization = request.headers.authorization?.trim() ?? ''
    if (!/^Bearer\s+\S+$/i.test(authorization)) {
      response.setHeader('WWW-Authenticate', 'Bearer')
      sendJson(response, 401, { error: 'Authentication is required.' })
      return false
    }

    const configuredOrigin = env.DATAVERSE_URL || env.VITE_DATAVERSE_URL
    let dataverseOrigin = ''
    try {
      const url = new URL(configuredOrigin ?? '')
      if (url.protocol === 'https:') dataverseOrigin = url.origin
    } catch {
      // Invalid configuration is handled without exposing server settings.
    }
    if (!dataverseOrigin) {
      sendJson(response, 500, { error: 'Authentication validation is not configured.' })
      return false
    }

    try {
      const identityResponse = await fetch(`${dataverseOrigin}/api/data/v9.2/WhoAmI`, {
        headers: { Authorization: authorization, Accept: 'application/json' },
      })
      if (!identityResponse.ok) {
        if (identityResponse.status === 401 || identityResponse.status === 403) {
          response.setHeader('WWW-Authenticate', 'Bearer')
          sendJson(response, 401, { error: 'The authenticated session is invalid or expired.' })
        } else {
          sendJson(response, 503, { error: 'Authentication could not be validated.' })
        }
        return false
      }
      const identity = await identityResponse.json() as { UserId?: unknown }
      if (typeof identity.UserId !== 'string' || !identity.UserId) {
        sendJson(response, 401, { error: 'The authenticated identity is invalid.' })
        return false
      }
    } catch {
      sendJson(response, 503, { error: 'Authentication could not be validated.' })
      return false
    }

    return true
  }

  const handleRequest = async (request: IncomingMessage, response: ServerResponse) => {
    if (!request.url) return false

    const requestUrl = new URL(request.url, 'http://localhost')
    if (requestUrl.pathname !== '/api/joblookup') return false

    if (request.method !== 'GET') {
      response.setHeader('Allow', 'GET')
      sendJson(response, 405, { error: 'Method not allowed.' })
      return true
    }

    if (!await validateAuthenticatedUser(request, response)) return true

    const jobNumber = requestUrl.searchParams.get('jobNumber')?.trim() ?? ''
    if (!jobNumber) {
      response.setHeader('X-Job-Lookup-Source', 'internal-proxy')
      sendJson(response, 400, { error: 'Job Number is required.' })
      return true
    }
    if (jobNumber.length > 100 || !/^[A-Za-z0-9._-]+$/.test(jobNumber)) {
      response.setHeader('X-Job-Lookup-Source', 'internal-proxy')
      sendJson(response, 400, { error: 'Job Number is invalid.' })
      return true
    }

    const username = env.LIFTTRUCKS_API_USERNAME
    const password = env.LIFTTRUCKS_API_PASSWORD
    const apiKey = env.LIFTTRUCKS_API_KEY
    if (!username || !password || !apiKey) {
      response.setHeader('X-Job-Lookup-Source', 'internal-proxy')
      sendJson(response, 500, {
        error: 'Lift Trucks API credentials are not configured on the server.',
      })
      return true
    }

    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), LIFTTRUCKS_TIMEOUT_MS)

    try {
      const upstreamUrl = new URL(
        `/api/01/JCJob/${encodeURIComponent(jobNumber)}`,
        env.LIFTTRUCKS_API_ORIGIN || LIFTTRUCKS_API_ORIGIN,
      )
      upstreamUrl.searchParams.set('page', '1')
      upstreamUrl.searchParams.set('pageSize', '50')
      upstreamUrl.searchParams.set('ApiKey', apiKey)

      const upstreamResponse = await fetch(upstreamUrl, {
        headers: {
          Accept: 'application/json',
          Authorization: `Basic ${Buffer.from(`${username}:${password}`).toString('base64')}`,
        },
        signal: controller.signal,
      })

      if (!upstreamResponse.ok) {
        response.setHeader('X-Job-Lookup-Source', 'upstream-service')
        sendJson(response, 502, { error: 'The Lift Trucks API could not complete the request.' })
        return true
      }

      response.statusCode = 200
      response.setHeader('X-Job-Lookup-Source', 'upstream-service')
      const contentType = upstreamResponse.headers.get('content-type')
      if (contentType) response.setHeader('Content-Type', contentType)
      response.end(Buffer.from(await upstreamResponse.arrayBuffer()))
    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') {
        response.setHeader('X-Job-Lookup-Source', 'internal-proxy')
        sendJson(response, 504, { error: 'The Lift Trucks API request timed out.' })
      } else {
        response.setHeader('X-Job-Lookup-Source', 'internal-proxy')
        sendJson(response, 502, { error: 'The Lift Trucks API could not be reached.' })
      }
    } finally {
      clearTimeout(timeout)
    }

    return true
  }

  const installMiddleware = (middlewares: { use: (handler: (request: IncomingMessage, response: ServerResponse, next: () => void) => void) => void }) => {
    middlewares.use((request, response, next) => {
      void handleRequest(request, response).then((handled) => {
        if (!handled) next()
      }).catch((error: unknown) => {
        void error
        sendJson(response, 500, { error: 'The Lift Trucks proxy could not process the request.' })
      })
    })
  }

  return {
    name: 'lifttrucks-api-proxy',
    configureServer(server) {
      installMiddleware(server.middlewares)
    },
    configurePreviewServer(server) {
      installMiddleware(server.middlewares)
    },
  }
}

function mapTileProxy(env: Record<string, string | undefined>): Plugin {
  process.env.GEOAPIFY_API_KEY ||= env.GEOAPIFY_API_KEY
  const tilePath = /^\/api\/maptile\/(\d+)\/(\d+)\/(\d+)$/

  const installMiddleware = (middlewares: { use: (handler: (request: IncomingMessage, response: ServerResponse, next: () => void) => void) => void }) => {
    middlewares.use((request, response, next) => {
      if (!request.url) return next()
      const requestUrl = new URL(request.url, 'http://localhost')
      const match = tilePath.exec(requestUrl.pathname)
      if (!match) return next()
      void mapTileService.getTile({
        method: request.method,
        headers: request.headers,
        params: { z: match[1], x: match[2], y: match[3] },
      }).then((result) => sendFunctionResponse(response, result)).catch(() => {
        sendFunctionResponse(response, {
          status: 503,
          headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' },
          body: 'Map tiles are temporarily unavailable.',
        })
      })
    })
  }

  return {
    name: 'map-tile-api-proxy',
    configureServer(server) { installMiddleware(server.middlewares) },
    configurePreviewServer(server) { installMiddleware(server.middlewares) },
  }
}

function serviceCoordinationProxy(env: Record<string, string | undefined>): Plugin {
  process.env.DATAVERSE_URL ||= env.DATAVERSE_URL || env.VITE_DATAVERSE_URL
  process.env.SERVICE_COORDINATION_BACKEND_ENABLED ||= env.SERVICE_COORDINATION_BACKEND_ENABLED
  const installMiddleware = (middlewares: { use: (handler: (request: IncomingMessage, response: ServerResponse, next: () => void) => void) => void }) => {
    middlewares.use((request, response, next) => {
      if (!request.url) return next()
      const requestUrl = new URL(request.url, 'http://localhost')
      if (requestUrl.pathname !== '/api/servicecoordination') return next()
      void (async () => {
        const parsed = request.method === 'POST' ? await readLimitedJsonBody(request, 4096) : { body: {}, tooLarge: false }
        if (parsed.tooLarge) return sendFunctionResponse(response, serviceCoordinationService.jsonResponse(413, { error: 'The request is too large.' }))
        if (parsed.body === null) return sendFunctionResponse(response, serviceCoordinationService.jsonResponse(400, { error: 'The request body is invalid.' }))
        const result = await serviceCoordinationService.handleServiceCoordination({
          method: request.method,
          headers: request.headers,
          query: Object.fromEntries(requestUrl.searchParams),
          body: parsed.body,
        })
        sendFunctionResponse(response, result)
      })().catch(() => sendFunctionResponse(response, serviceCoordinationService.jsonResponse(503, { error: 'The Service Coordination service is temporarily unavailable.' })))
    })
  }
  return {
    name: 'service-coordination-api-proxy',
    configureServer(server) { installMiddleware(server.middlewares) },
    configurePreviewServer(server) { installMiddleware(server.middlewares) },
  }
}

function workshopAssistantProxy(env: Record<string, string | undefined>): Plugin {
  for (const name of [
    'WORKSHOP_ASSISTANT_BACKEND_ENABLED',
    'AZURE_OPENAI_ENDPOINT',
    'AZURE_OPENAI_API_KEY',
    'AZURE_OPENAI_REALTIME_DEPLOYMENT',
    'AZURE_OPENAI_REALTIME_VOICE',
    'AZURE_OPENAI_TRANSCRIPTION_DEPLOYMENT',
  ]) {
    if (env[name]) process.env[name] ||= env[name]
  }
  process.env.DATAVERSE_URL ||= env.DATAVERSE_URL || env.VITE_DATAVERSE_URL
  const installMiddleware = (middlewares: { use: (handler: (request: IncomingMessage, response: ServerResponse, next: () => void) => void) => void }) => {
    middlewares.use((request, response, next) => {
      if (!request.url) return next()
      const requestUrl = new URL(request.url, 'http://localhost')
      if (requestUrl.pathname !== '/api/workshopassistant') return next()
      void (async () => {
        const parsed = await readLimitedJsonBody(request, 4096)
        if (parsed.tooLarge) return sendFunctionResponse(response, workshopAssistantService.jsonResponse(413, { error: 'The request is too large.' }))
        if (parsed.body === null) return sendFunctionResponse(response, workshopAssistantService.jsonResponse(400, { error: 'The request body is invalid.' }))
        const result = await workshopAssistantService.handleWorkshopAssistant({
          method: request.method,
          headers: request.headers,
          query: Object.fromEntries(requestUrl.searchParams),
          body: parsed.body,
        })
        sendFunctionResponse(response, result)
      })().catch(() => sendFunctionResponse(response, workshopAssistantService.jsonResponse(503, { error: 'The Workshop Assistant is temporarily unavailable.' })))
    })
  }
  return {
    name: 'workshop-assistant-api-proxy',
    configureServer(server) { installMiddleware(server.middlewares) },
    configurePreviewServer(server) { installMiddleware(server.middlewares) },
  }
}

function greenTreeEquipmentHistoryProxy(env: Record<string, string | undefined>): Plugin {
  for (const name of [
    'LIFTTRUCKS_API_ORIGIN',
    'LIFTTRUCKS_API_USERNAME',
    'LIFTTRUCKS_API_PASSWORD',
    'LIFTTRUCKS_API_KEY',
  ]) {
    if (env[name]) process.env[name] ||= env[name]
  }
  process.env.DATAVERSE_URL ||= env.DATAVERSE_URL || env.VITE_DATAVERSE_URL
  const installMiddleware = (middlewares: { use: (handler: (request: IncomingMessage, response: ServerResponse, next: () => void) => void) => void }) => {
    middlewares.use((request, response, next) => {
      if (!request.url) return next()
      const requestUrl = new URL(request.url, 'http://localhost')
      if (requestUrl.pathname !== '/api/greentreeequipmenthistory') return next()
      void greenTreeEquipmentHistoryService.handleGreenTreeEquipmentHistory({
        method: request.method,
        headers: request.headers,
        query: Object.fromEntries(requestUrl.searchParams),
        body: {},
      }).then((result) => sendFunctionResponse(response, result)).catch(() => {
        sendFunctionResponse(response, greenTreeEquipmentHistoryService.jsonResponse(503, { error: 'The GreenTree Equipment history is temporarily unavailable.' }))
      })
    })
  }
  return {
    name: 'greentree-equipment-history-api-proxy',
    configureServer(server) { installMiddleware(server.middlewares) },
    configurePreviewServer(server) { installMiddleware(server.middlewares) },
  }
}

function greenTreeJobChangesProxy(env: Record<string, string | undefined>): Plugin {
  for (const name of [
    'DATAVERSE_URL',
    'LIFTTRUCKS_API_ORIGIN',
    'LIFTTRUCKS_API_USERNAME',
    'LIFTTRUCKS_API_PASSWORD',
    'LIFTTRUCKS_API_KEY',
    'AZURE_STORAGE_CONNECTION_STRING',
    'GREENTREE_SYNC_TABLE_NAME',
  ]) {
    const value = env[name]
    if (value && value !== 'undefined') process.env[name] ||= value
    else if (process.env[name] === 'undefined') delete process.env[name]
  }
  const storageConnection = (env.AZURE_STORAGE_CONNECTION_STRING || '').trim()
  const validStorageConnection = storageConnection === 'UseDevelopmentStorage=true'
    || (storageConnection.includes('AccountName=') && storageConnection.includes('AccountKey='))
  process.env.AZURE_STORAGE_CONNECTION_STRING = validStorageConnection ? storageConnection : ''
  process.env.DATAVERSE_URL ||= env.VITE_DATAVERSE_URL
  const endpointPath = require.resolve('./api/greentreejobchanges/index')
  const localEndpointDependencies = [
    require.resolve('./api/services/greenTreeJobs'),
    require.resolve('./api/services/greenTreeJobReconciliation'),
    require.resolve('./api/services/greenTreeStatusPolling'),
    require.resolve('./api/services/greenTreeSyncCheckpoint'),
  ]
  const loadEndpoint = () => {
    localEndpointDependencies.forEach((dependencyPath) => delete require.cache[dependencyPath])
    delete require.cache[endpointPath]
    return require('./api/greentreejobchanges/index') as GreenTreeJobChangesModule
  }

  const installMiddleware = (middlewares: { use: (handler: (request: IncomingMessage, response: ServerResponse, next: () => void) => void) => void }) => {
    middlewares.use((request, response, next) => {
      if (!request.url) return next()
      const requestUrl = new URL(request.url, 'http://localhost')
      if (requestUrl.pathname !== '/api/greentreejobchanges') return next()

      void (async () => {
        const body = request.method === 'POST' ? await readJsonBody(request) : {}
        if (body === null) {
          sendJson(response, 400, { error: 'The request body is invalid.' })
          return
        }
        const context: { res?: LocalFunctionResponse } = {}
        await loadEndpoint().localDevelopment(context, {
          method: request.method,
          headers: request.headers,
          query: Object.fromEntries(requestUrl.searchParams),
          body,
        })
        if (!context.res) {
          sendJson(response, 503, { error: 'Automatic GreenTree reconciliation is temporarily unavailable.' })
          return
        }
        sendFunctionResponse(response, context.res)
      })().catch((error) => {
        console.error('Local GreenTree reconciliation request failed.', error)
        sendJson(response, 503, { error: 'Automatic GreenTree reconciliation is temporarily unavailable.' })
      })
    })
  }

  return {
    name: 'greentree-job-changes-api-proxy',
    configureServer(server) { installMiddleware(server.middlewares) },
    configurePreviewServer(server) { installMiddleware(server.middlewares) },
  }
}

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const env = { ...loadEnv(mode, import.meta.dirname, ''), ...process.env }

  return {
    root: import.meta.dirname,
    build: {
      rollupOptions: {
        input: {
          app: resolve(import.meta.dirname, 'index.html'),
          authCallback: resolve(import.meta.dirname, 'auth/silent.html'),
        },
      },
    },
    plugins: [
      react(),
      liftTrucksProxy(env),
      greenTreeEquipmentHistoryProxy(env),
      greenTreeJobChangesProxy(env),
      serviceCoordinationProxy(env),
      workshopAssistantProxy(env),
      jobSubmissionProxy(env),
      siteCheckAssignmentProxy(env),
      chargeableInvoicePreviewProxy(env),
      chargeableInvoiceApprovalProxy(env),
      equipmentGeocodingProxy(env),
      mapTileProxy(env),
      equipmentPhotoProxy(env),
    ],
  }
})
