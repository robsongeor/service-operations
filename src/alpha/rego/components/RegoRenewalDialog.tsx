import { useState } from 'react'
import EditDrawerFormDialog from '../../shared/drawer/EditDrawerFormDialog'
import type { Equipment } from '../../jobs/types/equipment.types'
import type { RegoRenewalInput } from '../types/rego.types'
import { formatRegoDateOnly, validateRegoRenewal } from '../utils/regoRules'

type Props = { equipment: Equipment; onSave: (input: RegoRenewalInput) => Promise<void>; onClose: () => void }

export default function RegoRenewalDialog({ equipment, onSave, onClose }: Props) {
    const [registrationNumber, setRegistrationNumber] = useState(equipment.gr_registrationnumber || '')
    const [regoExpiry, setRegoExpiry] = useState('')
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState('')
    const save = async () => {
        const input = { registrationNumber, regoExpiry }
        const validation = validateRegoRenewal(input, equipment.gr_regoexpiry)
        if (validation) { setError(validation); return }
        setBusy(true); setError('')
        try { await onSave(input); onClose() }
        catch (caught) { setError(caught instanceof Error ? caught.message : 'The REGO renewal could not be saved.') }
        finally { setBusy(false) }
    }
    return <EditDrawerFormDialog eyebrow="REGO register" title={`Record renewal — ${equipment.gr_fleet || equipment.gr_serial || equipment.gr_registrationnumber || 'Equipment'}`} error={error} isBusy={busy} submitLabel={busy ? 'Saving…' : 'Save renewal'} onCancel={onClose} onSubmit={() => void save()} fieldsClassName="rego-renewal-fields">
        <dl className="rego-renewal-summary"><div><dt>Customer</dt><dd>{equipment.gr_Site?.gr_Customer?.gr_name || 'Not recorded'}</dd></div><div><dt>Site</dt><dd>{equipment.gr_Site?.gr_name || 'Not recorded'}</dd></div><div><dt>Current expiry</dt><dd>{formatRegoDateOnly(equipment.gr_regoexpiry) || 'Not recorded'}</dd></div></dl>
        <label><span>Registration number</span><input value={registrationNumber} onChange={(event) => setRegistrationNumber(event.target.value)} autoComplete="off" /></label>
        <label><span>New REGO expiry</span><input type="date" value={regoExpiry} min={equipment.gr_regoexpiry?.slice(0, 10)} onChange={(event) => setRegoExpiry(event.target.value)} /></label>
    </EditDrawerFormDialog>
}
