import { lazy, Suspense, useMemo, useState, type ReactNode } from 'react'
import { applicationAccessFromEnvironment } from '../../auth/applicationAccess'
import { useActiveMsalAccount } from '../../auth/useActiveMsalAccount'
import { QuoteEditorOverlayContext, type QuoteEditorOverlayContextValue, type QuoteEditorRequest } from './QuoteEditorOverlayContext'

const QuoteEditorOverlay = lazy(() => import('./components/QuoteEditorOverlay'))

export function QuoteEditorOverlayProvider({ children }: { children: ReactNode }) {
    const [request, setRequest] = useState<QuoteEditorRequest | null>(null)
    const account = useActiveMsalAccount()
    const canEditQuotes = applicationAccessFromEnvironment(account).canEditQuotes
    const value = useMemo<QuoteEditorOverlayContextValue>(() => ({
        openQuote: (quoteId) => { if (canEditQuotes) setRequest({ kind: 'existing', quoteId }) },
        createQuote: (jobId) => { if (canEditQuotes) setRequest({ kind: 'new', jobId }) },
    }), [canEditQuotes])

    return <QuoteEditorOverlayContext.Provider value={value}>
        {children}
        {canEditQuotes && request && <Suspense fallback={<div className="quotes-opening" role="status">Loading quote editor…</div>}>
            <QuoteEditorOverlay request={request} onClose={() => setRequest(null)} />
        </Suspense>}
    </QuoteEditorOverlayContext.Provider>
}
