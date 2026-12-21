const { createHash, randomBytes, randomUUID } = require('node:crypto')
const { getJobCardStore, resetJobCardStore } = require('./jobCardStorage')
const { sendReviewNotification } = require('./jobCardNotification')
const { isLocalDevelopment } = require('./jobCardEnvironment')
const { getGreenTreeDataverseApplicationToken, getJobCardMeterDataverseApplicationToken } = require('./dataverseApplicationToken')
const { applyOfficeTransition, officeProjection } = require('./jobCardOfficeReview')
const { enabled: meterApprovalEnabled, validReadingDate, meterProjection, syncApprovedMeter } = require('./jobCardMeterApproval')
const { listOpenJobs } = require('./jobCardOpenJobs')
const { reviewPage } = require('./jobCardReviewPaging')
const { readExpectedReturns } = require('./jobCardExpectedReturns')
const { coordinationSummary } = require('./jobCardCoordinationSummary')
const { enrichGreenTreeJobLabourSafely } = require('./greenTreeJobLabourRead')
const {
    allRequiredTechnicianSubmissionsReceived,
    allRequiredJobCardsProcessed,
    completeJobAfterAllRequiredCardsProcessed,
    moveJobToCompletionReviewAfterAllRequiredSubmissions,
    reconcilePendingCompletionReviews,
    returnJobToUnallocatedAfterFinalWithdrawal,
} = require('./jobOperationalStatusAutomation')

const SERVICE_JOB = 122830001
const DEFAULT_EXPIRY_HOURS = 14 * 24
const MAX_PHOTOS = 20
const MAX_PHOTO_BYTES = 10 * 1024 * 1024
const MAX_TIME_ENTRIES = 50
const MAX_PARTS = 100
const PHOTO_TYPES = new Set(['image/jpeg', 'image/png', 'image/heic', 'image/heif'])
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/
const GUID_PATTERN = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
const JOB_CARD_REVIEWER_DATAVERSE_ROLES = new Set([
    'system administrator',
    'service operations',
    'service operations - office admin',
])
const PILOT_RECIPIENTS = new Set([
    'mou@liftrucks.co.nz',
    'ricardo@liftrucks.co.nz',
    'lasak2013@yahoo.com',
    'shalvin2017prasad@gmail.com',
    'sabbi@liftrucks.co.nz',
    'nilanga@liftrucks.co.nz',
    'anura@liftrucks.co.nz',
    'asneel_kumar98@yahoo.co.nz',
    'nuwansampath911@gmail.com',
    'rocky@liftrucks.co.nz',
    'anthonyc@liftrucks.co.nz',
    'richardc@liftrucks.co.nz',
    'georger@liftrucks.co.nz',
])

function pilotRecipientEnabled(email) {
    return PILOT_RECIPIENTS.has(String(email || '').trim().toLowerCase())
}

function jsonResponse(status, body, headers = {}) {
    return { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers }, body: JSON.stringify(body) }
}

function requestHeader(request, name) {
    const target = name.toLowerCase()
    const entry = Object.entries(request.headers || {}).find(([key]) => key.toLowerCase() === target)
    return typeof entry?.[1] === 'string' ? entry[1].trim() : ''
}

function dataverseOrigin() {
    try {
        const url = new URL((process.env.DATAVERSE_URL || process.env.VITE_DATAVERSE_URL || '').trim())
        return url.protocol === 'https:' ? url.origin : ''
    } catch { return '' }
}

function hashToken(token) { return createHash('sha256').update(token, 'utf8').digest('hex') }
function generateToken() { return randomBytes(32).toString('base64url') }

function safeJson(value, fallback) {
    try { return JSON.parse(value || '') ?? fallback } catch { return fallback }
}

async function validateAuthenticatedUser(request) {
    const authorization = requestHeader(request, 'x-dataverse-authorization') || requestHeader(request, 'authorization')
    if (!/^Bearer\s+\S+$/i.test(authorization)) return null
    if (isLocalDevelopment()) return { authorization, userId: 'local-office-user', displayName: 'Local Office User', email: 'local.office@example.invalid' }
    const origin = dataverseOrigin()
    if (!origin) return null
    const response = await fetch(`${origin}/api/data/v9.2/WhoAmI`, { headers: { Authorization: authorization, Accept: 'application/json' } })
    if (!response.ok) return null
    const identity = await response.json()
    return typeof identity.UserId === 'string' && identity.UserId ? { authorization, userId: identity.UserId } : null
}

function tokenFailure(code) {
    const messages = { invalid: 'This job card link is invalid.', expired: 'This job card link has expired.', used: 'This job card has already been submitted.', unavailable: 'This job is unavailable.' }
    return jsonResponse(code === 'invalid' ? 404 : 410, { code, error: messages[code] })
}

function snapshotFromLocalBody(body) {
    const source = body?.snapshot
    if (!source || typeof source !== 'object') return null
    return {
        sourceJobId: body.jobId,
        assignmentId: typeof body.assignmentId === 'string' ? body.assignmentId : '',
        jobNumber: String(source.jobNumber || '').trim(),
        jobType: Number(source.jobType),
        workRequired: String(source.workRequired || '').trim(),
        equipmentId: String(source.equipmentId || '').trim(),
        equipmentDisplayName: String(source.equipmentDisplayName || '').trim(),
        equipmentMake: String(source.equipmentMake || '').trim(),
        equipmentModel: String(source.equipmentModel || '').trim(),
        equipmentSerial: String(source.equipmentSerial || '').trim(),
        orderNumber: String(source.orderNumber || '').trim(),
        siteAddress: String(source.siteAddress || '').trim(),
        fleetNumber: String(source.fleetNumber || '').trim(),
        currentHourMeter: Number.isSafeInteger(source.currentHourMeter) ? source.currentHourMeter : null,
        customerName: String(source.customerName || '').trim(),
        siteName: String(source.siteName || '').trim(),
        technicianId: String(source.technicianId || '').trim(),
        technicianName: String(source.technicianName || '').trim(),
        technicianEmail: String(source.technicianEmail || '').trim(),
    }
}

async function loadDataverseSnapshot(authorization, jobId, assignmentId, recipientEmail) {
    const select = 'gr_jobid,gr_jobnumber,gr_ordernumber,gr_description,gr_jobtype'
    const expand = [
        'gr_Equipment($select=gr_equipmentid,gr_fleet,gr_make,gr_model,gr_serial,gr_currenthourmeter)',
        'gr_Site($select=gr_name,gr_address;$expand=gr_Customer($select=gr_name))',
        'gr_Mechanic($select=gr_mechanicid,gr_name,gr_email)',
    ].join(',')
    const response = await fetch(`${dataverseOrigin()}/api/data/v9.2/gr_jobs(${jobId})?$select=${select}&$expand=${expand}`, { headers: { Authorization: authorization, Accept: 'application/json' } })
    if (!response.ok) return null
    const job = await response.json()
    let technician = job.gr_Mechanic
    let workRequired = job.gr_description || ''
    if (assignmentId) {
        const assignmentResponse = await fetch(
            `${dataverseOrigin()}/api/data/v9.2/gr_jobassignments(${assignmentId})?$select=gr_workinstructions,_gr_job_value&$expand=gr_Mechanic($select=gr_mechanicid,gr_name,gr_email)`,
            { headers: { Authorization: authorization, Accept: 'application/json' } },
        )
        if (!assignmentResponse.ok) return null
        const assignment = await assignmentResponse.json()
        if (String(assignment._gr_job_value || '').toLowerCase() !== jobId.toLowerCase()) return null
        technician = assignment.gr_Mechanic
        workRequired = assignment.gr_workinstructions || workRequired
    }
    return {
        sourceJobId: jobId,
        assignmentId: assignmentId || '',
        jobNumber: job.gr_jobnumber || 'Not recorded',
        orderNumber: job.gr_ordernumber || '',
        jobType: job.gr_jobtype,
        workRequired,
        equipmentId: job.gr_Equipment?.gr_equipmentid || '',
        equipmentDisplayName: [job.gr_Equipment?.gr_make, job.gr_Equipment?.gr_model].filter(Boolean).join(' '),
        equipmentMake: job.gr_Equipment?.gr_make || '',
        equipmentModel: job.gr_Equipment?.gr_model || '',
        equipmentSerial: job.gr_Equipment?.gr_serial || '',
        fleetNumber: job.gr_Equipment?.gr_fleet || '',
        currentHourMeter: job.gr_Equipment?.gr_currenthourmeter ?? null,
        customerName: job.gr_Site?.gr_Customer?.gr_name || '',
        siteName: job.gr_Site?.gr_name || '',
        siteAddress: job.gr_Site?.gr_address || '',
        technicianId: technician?.gr_mechanicid || '',
        technicianName: technician?.gr_name || '',
        technicianEmail: recipientEmail || technician?.gr_email || '',
    }
}

function validateSnapshot(snapshot) {
    return Boolean(snapshot && snapshot.jobNumber && GUID_PATTERN.test(snapshot.sourceJobId)
        && (snapshot.jobType == null || Number.isInteger(snapshot.jobType))
        && (!snapshot.assignmentId || GUID_PATTERN.test(snapshot.assignmentId))
        && GUID_PATTERN.test(snapshot.technicianId) && snapshot.technicianName
        && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(snapshot.technicianEmail)
        && snapshot.jobNumber.length <= 200 && snapshot.workRequired.length <= 10000
        && snapshot.equipmentDisplayName.length <= 500 && snapshot.fleetNumber.length <= 200
        && snapshot.customerName.length <= 500 && snapshot.siteName.length <= 500
        && snapshot.technicianName.length <= 500 && snapshot.technicianEmail.length <= 500)
}

function publicDetails(record) {
    return {
        jobNumber: record.jobNumber,
        orderNumber: record.orderNumber || undefined,
        equipmentMake: record.equipmentMake || undefined,
        equipmentModel: record.equipmentModel || undefined,
        equipmentSerial: record.equipmentSerial || undefined,
        siteAddress: record.siteAddress || undefined,
        equipmentDisplayName: record.equipmentDisplayName || undefined,
        fleetNumber: record.fleetNumber || undefined,
        customerName: record.customerName || undefined,
        siteName: record.siteName || undefined,
        technicianName: record.technicianName || undefined,
        workRequired: record.workRequired || undefined,
        requiresHourMeter: record.jobType === SERVICE_JOB && Boolean(record.equipmentId),
        meterRecordedDateAvailable: true,
        customerPoAvailable: true,
        currentHourMeter: record.currentHourMeter ?? undefined,
    }
}

async function findRequest(token) {
    if (typeof token !== 'string' || !TOKEN_PATTERN.test(token)) return { error: tokenFailure('invalid') }
    const record = await getJobCardStore().getByTokenHash(hashToken(token))
    if (!record || record.status === 'superseded') return { error: tokenFailure('invalid') }
    if (record.status === 'pendingReview' || record.status === 'reviewed') return { error: tokenFailure('used') }
    if (record.status !== 'active') return { error: tokenFailure('unavailable') }
    const expires = Date.parse(record.expiresOn)
    if (!Number.isFinite(expires) || expires <= Date.now()) return { error: tokenFailure('expired') }
    return { record }
}

function normalizeSubmission(body) {
    const customerPoProvided = Object.prototype.hasOwnProperty.call(body, 'customerPo')
    return {
        story: typeof body.story === 'string' ? body.story.trim() : '',
        customerPoProvided, customerPoValid: !customerPoProvided || typeof body.customerPo === 'string',
        customerPo: typeof body.customerPo === 'string' ? body.customerPo.trim() : '', hourMeter: body.hourMeter,
        hourMeterRecordedDate: body.hourMeterRecordedDate,
        lowerHourMeterConfirmed: body.lowerHourMeterConfirmed === true,
        timeEntries: body.timeEntries ?? [], parts: body.parts ?? [],
        furtherWorkRequired: body.furtherWorkRequired ?? false,
        furtherWorkDetails: typeof body.furtherWorkDetails === 'string' ? body.furtherWorkDetails.trim() : '',
        safetyIssueIdentified: body.safetyIssueIdentified ?? false,
        safetyIssueDetails: typeof body.safetyIssueDetails === 'string' ? body.safetyIssueDetails.trim() : '',
        photos: body.photos ?? [],
    }
}

function validateSubmission(record, body) {
    body = normalizeSubmission(body)
    if (!body.story) return 'Enter the work completed or job story.'
    if (body.story.length > 10000) return 'The job story is too long.'
    if (!body.customerPoValid) return 'Customer PO must be text.'
    if (body.customerPo.length > 100) return 'Customer PO must be 100 characters or fewer.'
    const required = record.jobType === SERVICE_JOB && Boolean(record.equipmentId)
    if (required && body.hourMeter == null) return 'Enter the current hour meter.'
    if (body.hourMeter != null && (!Number.isSafeInteger(body.hourMeter) || body.hourMeter < 0)) return 'Hour meter must be a non-negative whole number.'
    if (body.hourMeterRecordedDate != null && (body.hourMeter == null || !validReadingDate(body.hourMeterRecordedDate))) return 'Enter a valid meter-reading date that is not in the future.'
    if (body.hourMeter != null && record.currentHourMeter != null && body.hourMeter < record.currentHourMeter && !body.lowerHourMeterConfirmed) return 'Confirm the lower hour meter reading before submitting.'
    if (!Array.isArray(body.timeEntries) || body.timeEntries.length < 1 || body.timeEntries.length > MAX_TIME_ENTRIES) return 'Enter at least one valid Time & Travel entry.'
    for (const entry of body.timeEntries) {
        if (!entry || typeof entry.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(entry.date) || !Number.isFinite(Date.parse(`${entry.date}T00:00:00Z`))
            || new Date(`${entry.date}T00:00:00Z`).toISOString().slice(0, 10) !== entry.date
            || typeof entry.hours !== 'number' || !Number.isFinite(entry.hours) || entry.hours <= 0 || entry.hours > 24
            || !Number.isSafeInteger(entry.kilometres) || entry.kilometres < 0) return 'Check each time entry. Hours must be between 0 and 24 and kilometres must be a whole number.'
    }
    if (!Array.isArray(body.parts) || body.parts.length > MAX_PARTS || body.parts.some((part) => !part || typeof part.description !== 'string' || !part.description.trim() || part.description.trim().length > 500 || !Number.isFinite(part.quantity) || part.quantity <= 0 || part.quantity > 100000)) return 'Parts are invalid.'
    if (typeof body.furtherWorkRequired !== 'boolean') return 'Further work selection is invalid.'
    if (body.furtherWorkRequired && !body.furtherWorkDetails) return 'Enter the further work details.'
    if (body.furtherWorkDetails.length > 10000) return 'Further work details are too long.'
    if (typeof body.safetyIssueIdentified !== 'boolean') return 'Safety issue selection is invalid.'
    if (body.safetyIssueIdentified && !body.safetyIssueDetails) return 'Enter the safety issue details.'
    if (body.safetyIssueDetails.length > 10000) return 'Safety issue details are too long.'
    if (!Array.isArray(body.photos) || body.photos.length > MAX_PHOTOS || body.photos.some((photo) => !photo || typeof photo.uploadId !== 'string' || !GUID_PATTERN.test(photo.uploadId))) return 'One or more photos are invalid.'
    return ''
}

function validatePhotoUpload(photo) {
    if (!photo || typeof photo.fileName !== 'string' || !photo.fileName.trim() || photo.fileName.length > 255
        || typeof photo.mimeType !== 'string' || !PHOTO_TYPES.has(photo.mimeType.toLowerCase())
        || !Number.isSafeInteger(photo.size) || photo.size < 1 || photo.size > MAX_PHOTO_BYTES
        || typeof photo.data !== 'string' || photo.data.length > Math.ceil(MAX_PHOTO_BYTES / 3) * 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(photo.data)) return false
    const bytes = Buffer.from(photo.data, 'base64')
    if (bytes.length !== photo.size || bytes.length > MAX_PHOTO_BYTES) return false
    const mimeType = photo.mimeType.toLowerCase()
    if (mimeType === 'image/jpeg') return bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff
    if (mimeType === 'image/png') return bytes.length >= 8 && bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
    const brand = bytes.length >= 12 ? bytes.subarray(4, 12).toString('ascii').toLowerCase() : ''
    return brand.startsWith('ftyp') && ['heic', 'heix', 'hevc', 'hevx', 'mif1'].some((value) => brand.includes(value))
}

async function validateStoredPhotos(record, photos) {
    const results = []
    const seen = new Set()
    for (const photo of photos) {
        if (seen.has(photo.uploadId)) throw new Error('Duplicate photo upload.')
        seen.add(photo.uploadId)
        const blobName = `uploads/${record.tokenHash}/${photo.uploadId}`
        const stored = await getJobCardStore().inspectPhoto(blobName)
        if (!stored || stored.tokenHash !== record.tokenHash || !PHOTO_TYPES.has(String(stored.mimeType).toLowerCase())
            || !Number.isSafeInteger(stored.size) || stored.size < 1 || stored.size > MAX_PHOTO_BYTES) throw new Error('Photo validation failed.')
        results.push({ id: photo.uploadId, blobName, fileName: stored.fileName, mimeType: stored.mimeType, size: stored.size })
    }
    return results
}

async function generate(request) {
    const identity = await validateAuthenticatedUser(request)
    if (!identity) return jsonResponse(401, { error: 'Authentication is required.' }, { 'WWW-Authenticate': 'Bearer' })
    const jobId = typeof request.body?.jobId === 'string' ? request.body.jobId.trim() : ''
    const assignmentId = typeof request.body?.assignmentId === 'string' ? request.body.assignmentId.trim() : ''
    if (!GUID_PATTERN.test(jobId) || (assignmentId && !GUID_PATTERN.test(assignmentId))) return jsonResponse(400, { error: 'A valid Job is required.' })
    const recipientEmail = typeof request.body?.recipientEmail === 'string' ? request.body.recipientEmail.trim().toLowerCase() : ''
    if (!isLocalDevelopment() && !pilotRecipientEnabled(recipientEmail)) return jsonResponse(403, { error: 'Online Job Cards are restricted to the approved pilot recipients.' })
    const snapshot = isLocalDevelopment()
        ? snapshotFromLocalBody(request.body)
        : await loadDataverseSnapshot(identity.authorization, jobId, assignmentId, recipientEmail)
    if (!validateSnapshot(snapshot)) return jsonResponse(404, { error: 'The Job or technician could not be loaded.' })
    const now = new Date()
    const hours = Number.isInteger(request.body?.expiresInHours) ? Math.min(Math.max(request.body.expiresInHours, 1), 720) : DEFAULT_EXPIRY_HOURS
    const token = generateToken()
    const tokenHash = hashToken(token)
    let record
    try { record = await getJobCardStore().createActive({
        ...snapshot, tokenHash, reviewId: randomUUID(), status: 'active', schemaVersion: 1,
        createdOn: now.toISOString(), createdByUserId: identity.userId,
        expiresOn: new Date(now.getTime() + hours * 60 * 60 * 1000).toISOString(),
    }, request.body?.replaceActive === true) } catch (error) {
        if (error.code === 'active-link') return jsonResponse(409, { code: 'active-link', error: 'An active link for this technician already exists.' })
        if ([409, 412].includes(error.statusCode)) return jsonResponse(409, { code: 'temporary', error: 'The Job Card changed. Refresh and retry.' })
        throw error
    }
    return jsonResponse(201, { token, path: `/portal/job/${token}`, expiresOn: record.expiresOn })
}

async function handlePublicGet(request) {
    const found = await findRequest(request.query?.token)
    return found.error || jsonResponse(200, publicDetails(found.record))
}

async function uploadPhoto(request) {
    const found = await findRequest(request.body?.token)
    if (found.error) return found.error
    if (!validatePhotoUpload(request.body?.photo)) return jsonResponse(400, { code: 'invalid', error: 'The photo is invalid.' })
    const photo = { ...request.body.photo, fileName: request.body.photo.fileName.trim(), mimeType: request.body.photo.mimeType.toLowerCase() }
    const digest = createHash('sha256').update(JSON.stringify([photo.fileName, photo.mimeType])).update(Buffer.from(photo.data, 'base64')).digest('hex')
    const uploadId = `${digest.slice(0, 8)}-${digest.slice(8, 12)}-${digest.slice(12, 16)}-${digest.slice(16, 20)}-${digest.slice(20, 32)}`
    const uploads = safeJson(found.record.uploadIdsJson, [])
    if (!uploads.includes(uploadId)) {
        if (uploads.length >= MAX_PHOTOS) return jsonResponse(400, { code: 'invalid', error: 'A maximum of 20 distinct photos may be uploaded.' })
        try {
            await getJobCardStore().replace({ ...found.record, uploadIdsJson: JSON.stringify([...uploads, uploadId]) }, found.record.etag)
        } catch (error) {
            if (error?.statusCode === 412) return jsonResponse(409, { code: 'temporary', error: 'The photo upload conflicted with another request. Please retry.' })
            throw error
        }
    }
    const uploaded = await getJobCardStore().uploadPhoto(found.record.tokenHash, photo, uploadId)
    return jsonResponse(201, { uploadId: uploaded.uploadId })
}

async function notifyReview(record) {
    let fields
    try {
        const notification = await sendReviewNotification(record)
        fields = { notificationStatus: notification.status, notificationSentOn: notification.sentOn }
    } catch {
        fields = { notificationStatus: 'failed', notificationErrorOn: new Date().toISOString() }
        console.error('Job Card review notification failed; evidence remains in the review queue.')
    }
    for (let attempt = 0; attempt < 3; attempt++) {
        const current = await getJobCardStore().getByTokenHash(record.tokenHash)
        if (!current) return
        try { return await getJobCardStore().replace({ ...current, ...fields }, current.etag) }
        catch (error) { if (error.statusCode !== 412) throw error }
    }
}

async function reconcileCompletionReview(record) {
    if (isLocalDevelopment()) return false
    const origin = dataverseOrigin()
    if (!origin) throw new Error('Dataverse is unavailable for Job status automation.')
    const records = await getJobCardStore().listByJobId(record.sourceJobId, 501)
    if (!allRequiredTechnicianSubmissionsReceived(records)) return false
    const token = await getGreenTreeDataverseApplicationToken()
    return moveJobToCompletionReviewAfterAllRequiredSubmissions({
        jobId: record.sourceJobId,
        records,
        dataverseOrigin: origin,
        authorization: `Bearer ${token}`,
    })
}

async function handlePublicPost(request) {
    if (request.body?.action === 'uploadPhoto') return uploadPhoto(request)
    const found = await findRequest(request.body?.token)
    if (found.error) return found.error
    const validation = validateSubmission(found.record, request.body || {})
    const body = normalizeSubmission(request.body || {})
    if (validation) return jsonResponse(400, { code: 'invalid', error: validation })
    let photos
    try { photos = await validateStoredPhotos(found.record, body.photos) }
    catch { return jsonResponse(400, { code: 'invalid', error: 'One or more uploaded photos are unavailable or invalid.' }) }
    const submitted = {
        ...found.record, status: 'pendingReview', submittedOn: new Date().toISOString(), story: body.story,
        customerPo: body.customerPoProvided ? body.customerPo : found.record.orderNumber || '',
        hourMeter: body.hourMeter ?? null, lowerHourMeterConfirmed: body.lowerHourMeterConfirmed,
        hourMeterRecordedDate: body.hourMeterRecordedDate || '',
        timeEntriesJson: JSON.stringify(body.timeEntries.map(({ date, hours, kilometres }) => ({ date, hours, kilometres }))),
        partsJson: JSON.stringify(body.parts.map((part) => ({ description: part.description.trim(), quantity: part.quantity }))),
        furtherWorkRequired: body.furtherWorkRequired, furtherWorkDetails: body.furtherWorkRequired ? body.furtherWorkDetails : '',
        safetyIssueIdentified: body.safetyIssueIdentified, safetyIssueDetails: body.safetyIssueIdentified ? body.safetyIssueDetails : '',
        photosJson: JSON.stringify(photos), photoCount: photos.length, notificationStatus: 'pending',
        officeStatus: 'pending', officeActivitiesJson: '[]',
    }
    let saved
    try { saved = await getJobCardStore().replace(submitted, found.record.etag) }
    catch (error) {
        if (error?.statusCode === 412 || error?.code === 'UpdateConditionNotSatisfied') return tokenFailure('used')
        throw error
    }
    try { await notifyReview(saved) } catch { /* Saved evidence is authoritative even if email status cannot be saved. */ }
    try { await reconcileCompletionReview(saved) }
    catch { console.error('Job Card evidence was saved, but operational status automation failed.') }
    return jsonResponse(200, { submitted: true })
}

function reviewSummary(record) {
    return {
        reviewId: record.reviewId, jobNumber: record.jobNumber, customerName: record.customerName || undefined,
        siteName: record.siteName || undefined, technicianName: record.technicianName || undefined,
        technicianId: record.technicianId || undefined, submittedOn: record.submittedOn,
        safetyIssueIdentified: Boolean(record.safetyIssueIdentified), furtherWorkRequired: Boolean(record.furtherWorkRequired),
        photoCount: record.photoCount || 0, notificationStatus: record.notificationStatus,
        jobType: Number.isInteger(record.jobType) ? record.jobType : undefined,
        workRequired: record.workRequired || undefined, equipmentDisplayName: record.equipmentDisplayName || undefined,
        fleetNumber: record.fleetNumber || undefined, equipmentSerial: record.equipmentSerial || undefined,
        ...officeProjection(record),
    }
}

function reviewDetails(record) {
    return {
        officeRecoveryAvailable: true,
        ...meterProjection(record),
        ...reviewSummary(record), etag: record.etag, status: record.status, sourceJobId: record.sourceJobId, assignmentId: record.assignmentId || undefined,
        workRequired: record.workRequired || undefined, equipmentDisplayName: record.equipmentDisplayName || undefined,
        equipmentMake: record.equipmentMake || undefined, equipmentModel: record.equipmentModel || undefined,
        equipmentSerial: record.equipmentSerial || undefined, orderNumber: record.orderNumber || undefined,
        customerPo: typeof record.customerPo === 'string' ? record.customerPo : record.orderNumber || undefined,
        siteAddress: record.siteAddress || undefined,
        fleetNumber: record.fleetNumber || undefined, currentHourMeter: record.currentHourMeter ?? undefined, hourMeter: record.hourMeter ?? undefined,
        story: record.story, timeEntries: safeJson(record.timeEntriesJson, []), parts: safeJson(record.partsJson, []),
        furtherWorkDetails: record.furtherWorkDetails || undefined, safetyIssueDetails: record.safetyIssueDetails || undefined,
        photos: safeJson(record.photosJson, []).map((photo) => ({ id: photo.id, fileName: photo.fileName, mimeType: photo.mimeType, size: photo.size })),
        reviewedOn: record.reviewedOn || undefined, reviewedByUserId: record.reviewedByUserId || undefined,
        ...officeProjection(record),
    }
}

async function reviewDetailsWithLabour(record, authorization) {
    const [details] = await enrichGreenTreeJobLabourSafely({ items: [reviewDetails(record)], origin: dataverseOrigin(), authorization })
    return details
}

function historySummary(record) {
    return {
        reviewId: record.reviewId, assignmentId: record.assignmentId || undefined,
        technicianName: record.technicianName, createdOn: record.createdOn, expiresOn: record.expiresOn,
        submittedOn: record.submittedOn || undefined, reviewedOn: record.reviewedOn || undefined,
        status: record.status === 'active' && Date.parse(record.expiresOn) <= Date.now() ? 'expired' : record.status,
        photoCount: record.photoCount || 0, etag: record.etag,
        withdrawnOn: record.withdrawnOn || undefined, withdrawnReason: record.withdrawnReason || undefined,
        withdrawnByDisplayName: record.withdrawnByDisplayName || undefined,
    }
}

async function authorizeReviewer(identity) {
    if (isLocalDevelopment()) return identity
    if (!GUID_PATTERN.test(identity.userId)) return null
    const select = '$select=fullname,internalemailaddress,domainname,isdisabled'
    const expand = '$expand=systemuserroles_association($select=name),teammembership_association($select=teamid;$expand=teamroles_association($select=name))'
    const userResponse = await fetch(`${dataverseOrigin()}/api/data/v9.2/systemusers(${identity.userId})?${select}&${expand}`, { headers: { Authorization: identity.authorization, Accept: 'application/json' } })
    if (!userResponse.ok) return null
    const user = await userResponse.json()
    const directRoles = Array.isArray(user.systemuserroles_association) ? user.systemuserroles_association : []
    const teamRoles = (Array.isArray(user.teammembership_association) ? user.teammembership_association : [])
        .flatMap((team) => Array.isArray(team?.teamroles_association) ? team.teamroles_association : [])
    const admitted = [...directRoles, ...teamRoles].some((role) => JOB_CARD_REVIEWER_DATAVERSE_ROLES.has(String(role?.name || '').trim().toLowerCase()))
    if (user.isdisabled === true || !admitted) return null
    const email = [user.internalemailaddress, user.domainname].find((value) => typeof value === 'string' && value.trim())?.trim().toLowerCase() || ''
    return { ...identity, displayName: String(user.fullname || email || identity.userId).trim(), email }
}

async function handleReviewRequest(request) {
    if (!['GET', 'POST'].includes(request.method)) return jsonResponse(405, { error: 'Method not allowed.' }, { Allow: 'GET, POST' })
    const identity = await validateAuthenticatedUser(request)
    if (!identity) return jsonResponse(401, { error: 'Authentication is required.' }, { 'WWW-Authenticate': 'Bearer' })
    if (request.method === 'POST' && request.body?.action === 'coordinationSummary') {
        if (process.env.JOB_CARD_COORDINATION_SUMMARY_ENABLED !== 'true') return jsonResponse(503, { error: 'Job Card coordination summaries are not enabled.' })
        try {
            return jsonResponse(200, await coordinationSummary({
                body: request.body,
                origin: dataverseOrigin(),
                authorization: identity.authorization,
                store: getJobCardStore(),
            }))
        } catch (error) {
            if (error.statusCode === 400) return jsonResponse(400, { error: 'The Job Card coordination summary request is invalid.' })
            if (error.statusCode === 403) return jsonResponse(403, { error: 'Job read access is required.' })
            return jsonResponse(503, { error: 'Job Card coordination summaries could not be verified.' })
        }
    }
    const reviewer = await authorizeReviewer(identity)
    if (!reviewer) return jsonResponse(403, { error: 'Job Card reviewer access is required.' })
    if (request.method === 'POST' && request.body?.action === 'reconcileOperationalStatuses') {
        const hasReviewTarget = Object.values(request.query || {}).some((value) => value != null && String(value).trim())
        const bodyKeys = Object.keys(request.body || {})
        const jobNumber = typeof request.body.jobNumber === 'string' ? request.body.jobNumber.trim().toUpperCase() : ''
        const validJobNumber = !request.body.jobNumber || /^([A-Z]{1,2})?[0-9]{1,20}$/.test(jobNumber)
        if (hasReviewTarget || bodyKeys.some((key) => !['action', 'jobNumber'].includes(key)) || !validJobNumber) {
            return jsonResponse(400, { error: 'Operational reconciliation does not accept a review item or additional fields.' })
        }
        try {
            const store = getJobCardStore()
            const result = await reconcilePendingCompletionReviews({
                store,
                dataverseOrigin: dataverseOrigin(),
                authorization: identity.authorization,
                candidateRecords: jobNumber ? await store.listByJobNumber(jobNumber, 501) : undefined,
            })
            return jsonResponse(200, result)
        } catch {
            return jsonResponse(503, { error: 'Operational Job status reconciliation is unavailable. No Job Card evidence was changed.' })
        }
    }
    const reviewId = typeof request.query?.reviewId === 'string' ? request.query.reviewId.trim() : ''
    const photoId = typeof request.query?.photoId === 'string' ? request.query.photoId.trim() : ''
    const jobId = typeof request.query?.jobId === 'string' ? request.query.jobId.trim() : ''
    const queryKeys = Object.keys(request.query || {})
    const allowedQueryKeys = new Set(['reviewId', 'photoId', 'jobId', 'view', 'offset', 'limit', 'paging', 'cursor', 'jobNumber', 'returns'])
    if (queryKeys.some((key) => !allowedQueryKeys.has(key))) return jsonResponse(400, { error: 'The review query contains unsupported fields.' })
    if (request.query?.jobId !== undefined) {
        if (request.method !== 'GET' || reviewId || photoId || !GUID_PATTERN.test(jobId)) return jsonResponse(400, { error: 'A valid Job history request is required.' })
        const records = await getJobCardStore().listByJobId(jobId, 501)
        if (request.query.returns === '1') {
            try { const expected = await readExpectedReturns({ jobId, records, origin: dataverseOrigin(), authorization: identity.authorization }); return jsonResponse(200, { items: expected.items }) }
            catch { return jsonResponse(503, { error: 'The expected technician returns could not be verified. Check Job Assignment access and retry.' }) }
        }
        const items = records.slice(0, 500).map(historySummary).sort((left, right) => right.createdOn.localeCompare(left.createdOn))
        return jsonResponse(200, { items, truncated: records.length > 500 })
    }
    if (!reviewId) {
        if (request.method !== 'GET') return jsonResponse(400, { error: 'A review item is required.' })
        if (photoId) return jsonResponse(400, { error: 'A review item is required for photo retrieval.' })
        const view = request.query?.view || 'active'
        const offsetText = request.query?.offset ?? '0'
        const limitText = request.query?.limit ?? '100'
        if (!['open', 'submitted', 'review', 'completed', 'active', 'history'].includes(view) || !/^\d+$/.test(String(offsetText)) || !/^\d+$/.test(String(limitText))) return jsonResponse(400, { error: 'The review query is invalid.' })
        const offset = Number(offsetText)
        const requestedLimit = Number(limitText)
        if (request.query?.paging === 'cursor') {
            const jobNumber = typeof request.query.jobNumber === 'string' ? request.query.jobNumber.trim().toUpperCase() : ''
            if (view === 'open' || requestedLimit < 1 || requestedLimit > 100 || offset !== 0 || (jobNumber && !/^(?:[A-Z]{1,2})?\d{1,20}$/.test(jobNumber))) return jsonResponse(400, { error: 'The cursor queue query is invalid.' })
            try {
                const page = await reviewPage(getJobCardStore(), { view, limit: requestedLimit, cursor: request.query.cursor, jobNumber })
                const items = await enrichGreenTreeJobLabourSafely({ items: page.records.map(reviewSummary), origin: dataverseOrigin(), authorization: identity.authorization })
                return jsonResponse(200, { items, view, hasMore: Boolean(page.nextCursor), nextCursor: page.nextCursor, truncated: Boolean(page.nextCursor) })
            } catch (error) { return jsonResponse(error.statusCode === 400 ? 400 : 503, { error: error.statusCode === 400 ? error.message : 'The review page could not be loaded. Retry this page.' }) }
        }
        if (request.query?.paging || request.query?.cursor || request.query?.jobNumber) return jsonResponse(400, { error: 'Cursor paging is required for this query.' })
        if (!Number.isSafeInteger(offset) || offset > Number.MAX_SAFE_INTEGER - 101 || requestedLimit < 1 || requestedLimit > 100) return jsonResponse(400, { error: 'The review query is outside the supported range.' })
        if (view === 'open') {
            try {
                const page = await listOpenJobs({ origin: dataverseOrigin(), authorization: identity.authorization, store: getJobCardStore(), offset, limit: requestedLimit })
                page.items = await enrichGreenTreeJobLabourSafely({ items: page.items, origin: dataverseOrigin(), authorization: identity.authorization })
                return jsonResponse(200, page)
            }
            catch { return jsonResponse(503, { error: 'Open jobs could not be verified. Check access to Email Dispatch, Jobs and submission history, then retry.' }) }
        }
        if (offset >= 500) return jsonResponse(400, { error: 'The review query is outside the supported range.' })
        const limit = Math.min(requestedLimit, 500 - offset)
        const records = ['history', 'completed'].includes(view)
            ? await getJobCardStore().listHistory(offset + limit + 1)
            : await getJobCardStore().listActive(offset + limit + 1)
        const items = records.slice(offset, offset + limit).map(reviewSummary).filter((item) =>
            view === 'submitted' ? item.officeStatus === 'pending' : view === 'review' ? ['inReview', 'needsClarification', 'onHold'].includes(item.officeStatus) : true)
        const truncated = records.length > offset + limit
        const hasMore = truncated && offset + limit < 500
        const enrichedItems = await enrichGreenTreeJobLabourSafely({ items, origin: dataverseOrigin(), authorization: identity.authorization })
        return jsonResponse(200, { items: enrichedItems, view, hasMore, nextOffset: hasMore ? offset + limit : undefined, truncated, scanLimitReached: truncated && !hasMore })
    }
    if (!GUID_PATTERN.test(reviewId)) return jsonResponse(404, { error: 'The review item was not found.' })
    const record = await getJobCardStore().getByReviewId(reviewId)
    const withdraw = request.method === 'POST' && request.body?.action === 'withdraw'
    if (!record || (!withdraw && !['pendingReview', 'reviewed'].includes(record.status))) return jsonResponse(404, { error: 'The review item was not found.' })
    if (withdraw) {
        if (photoId) return jsonResponse(400, { error: 'A Job Card link withdrawal cannot target a photo.' })
        const reason = typeof request.body?.reason === 'string' ? request.body.reason.trim() : ''
        if (!reason || reason.length > 500) return jsonResponse(400, { code: 'invalid', error: 'Enter a withdrawal reason of no more than 500 characters.' })
        if (typeof request.body?.etag !== 'string' || request.body.etag !== record.etag) return jsonResponse(409, { code: 'conflict', error: 'This Job Card changed. Refresh it before retrying.' })
        const expiresOn = Date.parse(record.expiresOn)
        if (record.status !== 'active' || !Number.isFinite(expiresOn) || expiresOn <= Date.now()) return jsonResponse(409, { code: 'conflict', error: 'Only a current active Job Card link can be withdrawn.' })
        try {
            const updated = await getJobCardStore().replace({
                ...record, status: 'withdrawn', withdrawnOn: new Date().toISOString(), withdrawnReason: reason,
                withdrawnByUserId: reviewer.userId, withdrawnByDisplayName: reviewer.displayName,
                withdrawnByEmail: reviewer.email || '',
            }, record.etag)
            let operationalStatusWarning
            try {
                const records = await getJobCardStore().listByJobId(record.sourceJobId, 501)
                const transition = {
                    jobId: record.sourceJobId,
                    records,
                    dataverseOrigin: dataverseOrigin(),
                    authorization: identity.authorization,
                }
                const movedToReview = await moveJobToCompletionReviewAfterAllRequiredSubmissions(transition)
                if (!movedToReview) await returnJobToUnallocatedAfterFinalWithdrawal(transition)
            } catch {
                operationalStatusWarning = 'The technician was withdrawn, but the Job status could not be updated automatically. Check whether it should be Unallocated or in Completion Review.'
            }
            return jsonResponse(200, { ...historySummary(updated), operationalStatusWarning })
        } catch (error) {
            if (error?.statusCode === 412) return jsonResponse(409, { code: 'conflict', error: 'This Job Card changed. Refresh it before retrying.' })
            throw error
        }
    }
    if (photoId) {
        if (request.method !== 'GET') return jsonResponse(405, { error: 'Method not allowed.' }, { Allow: 'GET' })
        const photo = safeJson(record.photosJson, []).find((item) => item.id === photoId)
        if (!photo) return jsonResponse(404, { error: 'The photo was not found.' })
        const downloaded = await getJobCardStore().downloadPhoto(photo.blobName)
        if (!downloaded) return jsonResponse(404, { error: 'The photo was not found.' })
        return { status: 200, isRaw: true, headers: { 'Content-Type': downloaded.mimeType, 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff', 'Content-Disposition': `attachment; filename="photo"; filename*=UTF-8''${encodeURIComponent(photo.fileName).replace(/'/g, '%27')}` }, body: downloaded.data }
    }
    if (request.method === 'POST' && request.body?.action === 'retryNotification') {
        if (record.notificationStatus === 'sent') return jsonResponse(200, await reviewDetailsWithLabour(record, identity.authorization))
        return jsonResponse(200, await reviewDetailsWithLabour(await notifyReview(record) || record, identity.authorization))
    }
    if (request.method === 'POST' && request.body?.action === 'markReviewed') {
        return jsonResponse(400, { error: 'Mark reviewed has been replaced by an explicit office outcome.' })
    }
    if (request.method === 'POST' && request.body?.action === 'retryMeterSync') {
        if (!meterApprovalEnabled()) return jsonResponse(503, { error: 'Automatic Job Card meter processing has not been enabled on this backend.' })
        if (Object.keys(request.body).some((key) => !['action', 'etag'].includes(key)) || request.body.etag !== record.etag) return jsonResponse(409, { error: 'Refresh this card before retrying the meter update.' })
        if (!record.meterApprovalJson || !['pending', 'failed'].includes(record.meterSyncStatus)) return jsonResponse(400, { error: 'No pending processed meter update is available.' })
        return jsonResponse(200, await reviewDetailsWithLabour(await synchronizeMeter(record), identity.authorization))
    }
    if (request.method === 'POST') {
        if (typeof request.body?.etag !== 'string' || request.body.etag !== record.etag) return jsonResponse(409, { code: 'conflict', error: 'Another administrator changed this review. Refresh it before retrying.' })
        let updated
        try {
            const replacement = applyOfficeTransition(record, request.body, reviewer)
            updated = await getJobCardStore().replace(replacement, record.etag)
            if (updated.meterSyncStatus === 'pending') updated = await synchronizeMeter(updated)
        } catch (error) {
            if (error?.statusCode === 412) return jsonResponse(409, { code: 'conflict', error: 'Another administrator changed this review. Refresh it before retrying.' })
            if (error?.statusCode) return jsonResponse(error.statusCode, { code: error.code, error: error.message })
            throw error
        }
        let operationalStatusWarning
        if (request.body?.action === 'completeGreenTreeProcessing') {
            try {
                const records = await getJobCardStore().listByJobId(record.sourceJobId, 501)
                const allProcessed = allRequiredJobCardsProcessed(records)
                if (allProcessed) {
                    await completeJobAfterAllRequiredCardsProcessed({
                        jobId: record.sourceJobId,
                        records,
                        dataverseOrigin: dataverseOrigin(),
                        authorization: identity.authorization,
                        completedOn: updated.outcomeOn || new Date().toISOString(),
                    })
                }
            } catch (error) {
                operationalStatusWarning = error instanceof Error
                    ? `The Job Card outcome was saved, but operational completion needs attention: ${error.message}`
                    : 'The Job Card outcome was saved, but the Job could not be changed to Complete automatically. Refresh the Job and reconcile its operational status.'
            }
        }
        return jsonResponse(200, { ...await reviewDetailsWithLabour(updated, identity.authorization), operationalStatusWarning })
    }
    return jsonResponse(200, await reviewDetailsWithLabour(record, identity.authorization))
}

async function synchronizeMeter(record) {
    if (!meterApprovalEnabled()) return record
    let fields
    try {
        const token = await getJobCardMeterDataverseApplicationToken()
        const status = await syncApprovedMeter({ record, origin: dataverseOrigin(), authorization: `Bearer ${token}` })
        fields = { meterSyncStatus: status, meterSyncError: '', meterSyncedOn: new Date().toISOString() }
    } catch (error) {
        fields = { meterSyncStatus: 'failed', meterSyncError: error?.statusCode ? error.message : 'Meter update unavailable. Check the server configuration and retry.' }
    }
    // Approval is already durable. A failed status write must not undo it or invite double approval.
    try { return await getJobCardStore().replace({ ...record, ...fields }, record.etag) }
    catch { return { ...record, meterSyncStatus: 'pending', meterSyncError: 'Approval saved. Refresh and retry to confirm the Job meter update.' } }
}

module.exports = {
    generate, handlePublicGet, handlePublicPost, handleReviewRequest, jsonResponse,
    test: { generateToken, hashToken, publicDetails, validateSubmission, validatePhotoUpload, pilotRecipientEnabled, authorizeReviewer, reset: resetJobCardStore },
}
