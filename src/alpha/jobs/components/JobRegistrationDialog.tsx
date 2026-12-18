import { useState } from 'react'
import type { Job } from '../types/job.types'
import { JOB_BOOKS, JOB_BOOK_KEYS, jobBookForOperatingBranch, type JobBookKey } from '../../job-book/jobBookConfig'
import EditDrawerFormDialog from '../../shared/drawer/EditDrawerFormDialog'
import './JobRegistrationDialog.css'
import { useJobRegistration } from '../hooks/useJobRegistration'
import { fetchJobForCorrection } from '../services/jobCorrectionsApi'
import { walkthroughJobAction } from '../services/unifiedJobWalkthroughApi'
import { runJobWorkflow } from '../services/jobWorkflowApi'
import { UNIFIED_JOB_WALKTHROUGH } from '../domain/unifiedJobWorkflow'
import { useActiveMsalAccount } from '../../../auth/useActiveMsalAccount'
import { syncJobBookJobToTimecloud } from '../../job-book/timecloudJobApi'

export default function JobRegistrationDialog({ job: initial, mode, getAccessToken, onClose, onSaved }: {
    job: Job; mode: 'allocate' | 'manage'; getAccessToken: () => Promise<string>; onClose: () => void; onSaved: () => void | Promise<void>
}) {
    const account = useActiveMsalAccount()
    const registration = useJobRegistration(`${account?.homeAccountId}.allocation`, getAccessToken, mode === 'allocate')
    const [job, setJob] = useState(initial)
    const [book, setBook] = useState<JobBookKey | ''>(registration.pending?.book ?? jobBookForOperatingBranch(initial.gr_operatingbranch) ?? '')
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState('')
    const [reloaded, setReloaded] = useState(false)
    const reload = async () => {
        setBusy(true)
        try { setJob(await fetchJobForCorrection(await getAccessToken(), job.gr_jobid)); setReloaded(true); setError('') }
        catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not reload this Job.') }
        finally { setBusy(false) }
    }
    const save = async (selectedBook?: JobBookKey) => {
        if (busy || registration.busy) return
        setBusy(true); setError('')
        try {
            if (mode === 'manage') {
                const token = await getAccessToken()
                // The Job Book refreshes external status in the background. Take the exact Job
                // version at confirmation time so that a status check completed while this dialog
                // was open does not make an otherwise valid membership change stale.
                const latestJob = await fetchJobForCorrection(token, job.gr_jobid)
                setJob(latestJob)
                if (UNIFIED_JOB_WALKTHROUGH) await walkthroughJobAction(token, 'manage', { jobId: latestJob.gr_jobid, etag: latestJob['@odata.etag'] })
                else await runJobWorkflow(token, { kind: 'manage', jobId: latestJob.gr_jobid, jobEtag: latestJob['@odata.etag'] ?? '' })
            }
            else {
                const allocationBook = selectedBook ?? book
                if (!allocationBook) { setError('Select the regional Job Book before allocating a number.'); return }
                const result = await registration.submit({ kind: 'allocate', requestId: crypto.randomUUID(), book: allocationBook, jobId: job.gr_jobid, etag: job['@odata.etag'] ?? '' })
                if (!result) return
                try {
                    await runJobWorkflow(await getAccessToken(), {
                        kind: 'manage',
                        jobId: result.jobId,
                        jobEtag: result.etag,
                    })
                } catch (cause) {
                    await onSaved()
                    setError(`Job ${result.jobNumber} was allocated, but could not be retained in Service Coordination. ${cause instanceof Error ? cause.message : 'Retry this same allocation request to reconcile it.'}`)
                    return
                }
                try {
                    await syncJobBookJobToTimecloud(await getAccessToken(), {
                        book: result.book,
                        jobId: result.jobId,
                        ledgerId: result.ledgerId,
                        trigger: 'automatic',
                    })
                } catch (cause) {
                    await onSaved()
                    setError(`Job ${result.jobNumber} was allocated, but TimeCloud could not confirm it. ${cause instanceof Error ? cause.message : 'Retry this same allocation request to reconcile it.'}`)
                    return
                }
            }
            await onSaved()
            if (mode === 'allocate') registration.complete()
            onClose()
        } catch (cause) { setError(cause instanceof Error ? cause.message : 'The change could not be confirmed. Reload or retry the same request.') }
        finally { setBusy(false) }
    }
    const allocationUnavailable = Boolean(job.gr_registrationvoid
        || (job.gr_jobnumber && !registration.pending)
        || (registration.pending?.kind === 'allocate' && registration.pending.jobId !== job.gr_jobid))
    return <EditDrawerFormDialog eyebrow="Job workflow" title={mode === 'allocate' ? 'Confirm Job Number allocation' : 'Add to Service Coordination'}
        isBusy={busy || registration.busy} error={error || registration.error} onCancel={onClose} onSubmit={() => void save()}
        submitLabel={mode === 'manage' ? 'Add to Service Coordination' : registration.pending ? 'Retry same request' : 'Allocate number'}
        hideSubmit={mode === 'allocate' && !registration.pending}
        submitDisabled={Boolean(job.gr_registrationvoid || (mode === 'allocate' && (!book || (job.gr_jobnumber && !registration.pending))) || (registration.pending?.kind === 'allocate' && registration.pending.jobId !== job.gr_jobid))}>
        <p>{job.gr_description}</p>
        {mode === 'allocate' ? <>
            <p>You are about to allocate one permanent regional Job Number to this Job. Choose the Job Book below to allocate the number. The Job remains in Service Coordination. This does not send an email, enter GreenTree or change its operational status. It also creates or reconciles the TimeCloud entry when that integration is enabled.</p>
            <fieldset className="job-registration-region-fieldset">
                <legend>Job Book</legend>
                <div className="job-registration-region-buttons" role="group" aria-label="Select regional Job Book">
                    {JOB_BOOK_KEYS.map((key) => <button
                        key={key}
                        type="button"
                        className={book === key ? 'selected' : ''}
                        aria-pressed={book === key}
                        aria-label={`Allocate number from ${JOB_BOOKS[key].label} Job Book`}
                        disabled={busy || registration.busy || Boolean(registration.pending) || allocationUnavailable}
                        onClick={() => { setBook(key); void save(key) }}
                    >{JOB_BOOKS[key].label}</button>)}
                </div>
            </fieldset>
            {job.gr_jobnumber && <p>Current number: <strong>{job.gr_jobnumber}</strong>. It cannot be replaced.</p>}
            {registration.pending && <p>The original request is retained across closing or reloading this tab.</p>}
            {registration.conflict && reloaded && <button type="button" disabled={busy} onClick={() => { registration.complete(); setReloaded(false) }}>Accept refreshed Job and discard rejected request</button>}
        </> : <p>Add this existing Job Book job to Service Coordination. No new Job or number is created. Coordinators can then track its status, technician and scheduling, or stop managing it later.</p>}
        <button type="button" disabled={busy || registration.busy} onClick={() => void reload()}>Reload latest Job</button>
    </EditDrawerFormDialog>
}
