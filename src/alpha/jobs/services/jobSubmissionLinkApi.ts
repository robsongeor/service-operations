import type { Job } from '../types/job.types'
import { usesAzureJobCards } from '../types/jobCardWorkflow.ts'

type SubmissionLinkResponse = {
    path: string
    expiresOn: string
}

export const JOB_CARD_LINK_EXPIRY_HOURS = 14 * 24

export function jobHasActiveSubmissionLink(job: Job, now = Date.now()) {
    // Retained only for the separate Site Check UI. Azure checks active links on the server.
    if (usesAzureJobCards(job)) return false
    const expiresOn = Date.parse(job.gr_techniciansubmissiontokenexpireson ?? '')
    return Boolean(
        job.gr_techniciansubmissiontokenhash
        && job.gr_techniciansubmissiontokenused === false
        && Number.isFinite(expiresOn)
        && expiresOn > now,
    )
}

export function buildJobSubmissionPublicUrl(
    path: string,
    currentOrigin: string,
    configuredPublicOrigin = '',
) {
    if (!path.startsWith('/portal/job/')) {
        throw new Error('The secure Job Card link path is invalid.')
    }
    const configured = configuredPublicOrigin.trim()
    if (!configured) return new URL(path, currentOrigin).toString()

    const publicUrl = new URL(configured)
    if (publicUrl.protocol !== 'https:' || publicUrl.username || publicUrl.password) {
        throw new Error('The public app URL must be a secure HTTPS origin.')
    }
    return new URL(path, publicUrl.origin).toString()
}

export type JobSubmissionRecipient = {
    jobId: string
    mechanicId?: string
    assignmentId?: string
    recipientName: string
    recipientEmail: string
}

const sharedBackendHeaders: Record<string, string> = import.meta.env?.VITE_JOB_CARD_SHARED_BACKEND === 'v1-production'
    ? { 'X-Job-Card-Shared-Backend': 'v1-production' }
    : {}

export async function generateJobSubmissionLink(accessToken: string, recipient: JobSubmissionRecipient, replaceActive = false): Promise<{ url: string; expiresOn: string }> {
    const response = await fetch('/api/jobsubmission', {
        method: 'POST',
        cache: 'no-store',
        headers: {
            'X-Dataverse-Authorization': `Bearer ${accessToken}`,
            ...sharedBackendHeaders,
            Accept: 'application/json',
            'Content-Type': 'application/json',
        },
        body: JSON.stringify({ action: 'generate', ...recipient, replaceActive, expiresInHours: JOB_CARD_LINK_EXPIRY_HOURS }),
    })
    if (response.status === 409 && !replaceActive) {
        const problem = await response.json().catch(() => ({})) as { code?: string }
        if (problem.code !== 'active-link') throw new Error('The Job Card changed. Please try again. No email was sent.')
        if (window.confirm('This technician already has an unused Job Card link. Replace it? The previous link will stop working.')) {
            return generateJobSubmissionLink(accessToken, recipient, true)
        }
        throw new Error('The existing Job Card link was not replaced. No email was sent.')
    }
    if (!response.ok) {
        throw new Error('The secure Job Card link could not be created. Please try again.')
    }
    const body = await response.json() as SubmissionLinkResponse
    if (!body.path?.startsWith('/portal/job/')) {
        throw new Error('The secure Job Card link could not be created. Please try again.')
    }
    return {
        url: buildJobSubmissionPublicUrl(
            body.path,
            window.location.origin,
            import.meta.env.VITE_PUBLIC_APP_URL,
        ),
        expiresOn: body.expiresOn,
    }
}
