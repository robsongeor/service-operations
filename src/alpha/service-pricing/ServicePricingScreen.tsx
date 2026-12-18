import { useEffect, useMemo, useState, type KeyboardEvent } from 'react'
import EditDrawerConfirmation from '../shared/drawer/EditDrawerConfirmation'
import '../shared/drawer/EditDrawer.css'
import { usePricingItems } from '../quotes/hooks/usePricingItems'
import { PRICING_CATEGORY_LABELS, type PricingItem } from '../quotes/types/pricing.types'
import { useServicePricing } from './hooks/useServicePricing'
import {
    calculateServiceLevelPrice,
    createsInheritanceCycle,
    emptyServiceFamily,
    emptyServiceLevel,
    isCustomPartPricingItem,
    resolveServiceLines,
    serviceFamilyDraftFingerprint,
    serviceFamilyToInput,
    validateServiceFamily,
} from './servicePricingRules'
import {
    SERVICE_PRICE_METHODS,
    type ServiceFamily,
    type ServiceFamilyInput,
    type ServiceLevelInput,
} from './types/servicePricing.types'
import './ServicePricingScreen.css'

const money = new Intl.NumberFormat('en-NZ', { style: 'currency', currency: 'NZD' })

function lineFromItem(item: PricingItem, sortOrder: number) {
    return {
        key: crypto.randomUUID(),
        pricingItemId: item.gr_pricingitemid,
        description: isCustomPartPricingItem(item) ? '' : item.gr_description ?? item.gr_name,
        quantity: 1,
        unitPriceOverride: null,
        sortOrder,
    }
}

function serviceLineUnitLabel(item: PricingItem | undefined) {
    return isCustomPartPricingItem(item) ? 'each' : item?.gr_unitlabel ?? '—'
}

function modelsSummary(family: ServiceFamily) {
    const names = family.models.map((model) => model.gr_name)
    if (names.length <= 2) return names.join(' · ')
    return `${names.slice(0, 2).join(' · ')} +${names.length - 2}`
}

export default function ServicePricingScreen() {
    const servicePricing = useServicePricing()
    const pricing = usePricingItems()
    const [selectedFamilyId, setSelectedFamilyId] = useState<string | null>(null)
    const [form, setForm] = useState<ServiceFamilyInput | null>(null)
    const [activeLevelKey, setActiveLevelKey] = useState<string | null>(null)
    const [familySearch, setFamilySearch] = useState('')
    const [modelEntry, setModelEntry] = useState('')
    const [formError, setFormError] = useState('')
    const [deletingFamily, setDeletingFamily] = useState<ServiceFamily | null>(null)
    const [savedDraftFingerprint, setSavedDraftFingerprint] = useState<string | null>(null)
    const [pendingDraftAction, setPendingDraftAction] = useState<{ run: () => void } | null>(null)

    const selectedFamily = servicePricing.families.find((family) => family.gr_servicefamilyid === selectedFamilyId)
    const activeLevel = form?.levels.find((level) => level.key === activeLevelKey) ?? null
    const draftFingerprint = form ? serviceFamilyDraftFingerprint(form) : null
    const hasUnsavedChanges = draftFingerprint !== null
        && savedDraftFingerprint !== null
        && (draftFingerprint !== savedDraftFingerprint || Boolean(modelEntry.trim()))
    const pricingById = useMemo(
        () => new Map(pricing.items.map((item) => [item.gr_pricingitemid, item])),
        [pricing.items],
    )
    const customPartItem = useMemo(
        () => pricing.items.find((item) => item.statecode === 0 && isCustomPartPricingItem(item)),
        [pricing.items],
    )
    const visibleFamilies = useMemo(() => {
        const query = familySearch.trim().toLowerCase()
        if (!query) return servicePricing.families
        return servicePricing.families.filter((family) => [
            family.gr_name,
            ...family.models.map((model) => model.gr_name),
        ].some((value) => value.toLowerCase().includes(query)))
    }, [familySearch, servicePricing.families])

    useEffect(() => {
        if (!hasUnsavedChanges) return
        const warnBeforeUnload = (event: BeforeUnloadEvent) => {
            event.preventDefault()
            event.returnValue = ''
        }
        const guardInternalNavigation = (event: MouseEvent) => {
            if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
            const target = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>('a[href]') : null
            if (!target || (target.target && target.target !== '_self')) return
            const destination = new URL(target.href, globalThis.location.href)
            if (destination.origin !== globalThis.location.origin || destination.href === globalThis.location.href) return
            if (globalThis.confirm('Discard your unsaved Service Pricing changes?')) return
            event.preventDefault()
            event.stopPropagation()
        }
        globalThis.addEventListener('beforeunload', warnBeforeUnload)
        document.addEventListener('click', guardInternalNavigation, true)
        return () => {
            globalThis.removeEventListener('beforeunload', warnBeforeUnload)
            document.removeEventListener('click', guardInternalNavigation, true)
        }
    }, [hasUnsavedChanges])

    const replaceDraft = (action: () => void) => {
        if (hasUnsavedChanges) {
            setPendingDraftAction({ run: action })
            return
        }
        action()
    }

    const selectFamily = (family: ServiceFamily) => replaceDraft(() => {
        servicePricing.clearSaveError()
        setFormError('')
        setSelectedFamilyId(family.gr_servicefamilyid)
        const next = serviceFamilyToInput(family)
        setForm(next)
        setModelEntry('')
        setSavedDraftFingerprint(serviceFamilyDraftFingerprint(next))
        setActiveLevelKey(next.levels[0]?.key ?? null)
    })

    const startFamily = () => replaceDraft(() => {
        servicePricing.clearSaveError()
        setFormError('')
        setSelectedFamilyId(null)
        const next = emptyServiceFamily()
        setForm(next)
        setModelEntry('')
        setSavedDraftFingerprint(serviceFamilyDraftFingerprint(next))
        setActiveLevelKey(null)
    })

    const updateLevel = (levelKey: string, update: (level: ServiceLevelInput) => ServiceLevelInput) => {
        setForm((current) => current ? {
            ...current,
            levels: current.levels.map((level) => level.key === levelKey ? update(level) : level),
        } : current)
    }

    const addModel = () => {
        const model = modelEntry.trim()
        if (!model || !form) return
        if (form.applicableModels.some((current) => current.toLowerCase() === model.toLowerCase())) {
            setModelEntry('')
            return
        }
        setForm({ ...form, applicableModels: [...form.applicableModels, model] })
        setModelEntry('')
    }

    const handleModelKey = (event: KeyboardEvent<HTMLInputElement>) => {
        if (event.key !== 'Enter' && event.key !== ',') return
        event.preventDefault()
        addModel()
    }

    const addLevel = () => {
        if (!form) return
        const level = emptyServiceLevel(form.levels.length)
        setForm({ ...form, levels: [...form.levels, level] })
        setActiveLevelKey(level.key)
    }

    const removeLevel = (levelKey: string) => {
        if (!form) return
        const levels = form.levels
            .filter((level) => level.key !== levelKey)
            .map((level, index) => ({
                ...level,
                sortOrder: index,
                inheritedLevelKeys: level.inheritedLevelKeys.filter((key) => key !== levelKey),
            }))
        setForm({ ...form, levels })
        setActiveLevelKey(levels[0]?.key ?? null)
    }

    const addLine = () => {
        if (!activeLevel || pricing.items.length === 0) return
        const firstActive = pricing.items.find((item) => item.statecode === 0) ?? pricing.items[0]
        updateLevel(activeLevel.key, (level) => ({
            ...level,
            lines: [...level.lines, lineFromItem(firstActive, level.lines.length)],
        }))
    }

    const addCustomPart = () => {
        if (!activeLevel || !customPartItem) return
        updateLevel(activeLevel.key, (level) => ({
            ...level,
            lines: [...level.lines, lineFromItem(customPartItem, level.lines.length)],
        }))
    }

    const save = async () => {
        if (!form) return
        if (pricing.loadError || pricing.isLoading || pricing.items.length === 0) {
            setFormError('The pricing catalogue must be available before this family can be saved.')
            return
        }
        const draftToSave = form
        const validation = validateServiceFamily(draftToSave, pricing.items)
        setFormError(validation)
        if (validation) return
        try {
            const id = await servicePricing.saveFamily(draftToSave, selectedFamily)
            setSelectedFamilyId(id)
            setSavedDraftFingerprint(serviceFamilyDraftFingerprint(draftToSave))
            setFormError('')
        } catch {
            // The hook keeps the Dataverse error visible on the page.
        }
    }

    const removeFamily = async () => {
        if (!deletingFamily) return
        try {
            await servicePricing.deleteFamily(deletingFamily)
            setDeletingFamily(null)
            setSelectedFamilyId(null)
            setForm(null)
            setSavedDraftFingerprint(null)
            setActiveLevelKey(null)
        } catch {
            // The confirmation shows the Dataverse error.
        }
    }

    const resolvedLines = form && activeLevel ? resolveServiceLines(form.levels, activeLevel.key) : []
    const inheritedLines = resolvedLines.filter((line) => line.inherited)
    const ownLines = resolvedLines.filter((line) => !line.inherited)
    const levelPrice = form && activeLevel
        ? calculateServiceLevelPrice(form, activeLevel.key, pricing.items)
        : { calculated: 0, packagePrice: 0 }

    return <main className="service-pricing-page">
        <header className="service-pricing-header">
            <div><span>Pricing</span><h1>Servicing pricing</h1><p>Build packaged service prices from the live pricing catalogue.</p></div>
            <div className="service-pricing-header-actions">
                {selectedFamily && <button className="service-pricing-danger" type="button" onClick={() => setDeletingFamily(selectedFamily)}>Delete family</button>}
                <button className="service-pricing-primary" type="button" disabled={!form || servicePricing.isSaving} onClick={() => void save()}>
                    {servicePricing.isSaving ? 'Saving…' : 'Save family'}
                </button>
            </div>
        </header>

        <div className="service-pricing-workspace">
            <aside className="service-family-rail">
                <div className="service-family-rail-heading">
                    <div><span>Service families</span><strong>{servicePricing.families.length}</strong></div>
                    <button type="button" onClick={startFamily}>+ New family</button>
                </div>
                <label className="service-family-search">
                    <span className="sr-only">Search service families</span>
                    <input type="search" value={familySearch} onChange={(event) => setFamilySearch(event.target.value)} placeholder="Search families or models" />
                </label>
                <div className="service-family-list">
                    {visibleFamilies.map((family) => <button
                        type="button"
                        className={family.gr_servicefamilyid === selectedFamilyId ? 'active' : ''}
                        key={family.gr_servicefamilyid}
                        onClick={() => selectFamily(family)}
                    >
                        <strong>{family.gr_name}</strong>
                        <span>{modelsSummary(family) || 'No models listed'}</span>
                        <small>{family.levels.length} {family.levels.length === 1 ? 'level' : 'levels'}</small>
                    </button>)}
                    {!servicePricing.isLoading && visibleFamilies.length === 0 && <div className="service-family-empty">
                        <strong>{servicePricing.families.length === 0 ? 'No service families yet' : 'No matching families'}</strong>
                        <span>{servicePricing.families.length === 0 ? 'Create the first family to begin pricing your equipment.' : 'Try another search.'}</span>
                    </div>}
                </div>
            </aside>

            <section className="service-family-editor">
                {servicePricing.isLoading ? <div className="service-pricing-state"><h2>Loading service pricing</h2><p>Connecting to Dataverse.</p></div>
                    : servicePricing.loadError ? <div className="service-pricing-state error"><h2>Service pricing could not be loaded</h2><p>{servicePricing.loadError}</p><button type="button" onClick={() => void servicePricing.reload()}>Try again</button></div>
                    : !form ? <div className="service-pricing-state"><h2>Select or create a service family</h2><p>A family groups equipment that shares the same service parts, labour and package pricing.</p><button type="button" onClick={startFamily}>Create first family</button></div>
                    : <>
                        <section className="service-family-details">
                            <label><span>Family name</span><input value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} placeholder="Komatsu FG18–30" /></label>
                            <div className="service-models-field">
                                <span>Applicable models or equipment groups</span>
                                <div className="service-model-tags">
                                    {form.applicableModels.map((model) => <span key={model}>{model}<button type="button" aria-label={`Remove ${model}`} onClick={() => setForm({ ...form, applicableModels: form.applicableModels.filter((current) => current !== model) })}>×</button></span>)}
                                    <input value={modelEntry} onChange={(event) => setModelEntry(event.target.value)} onKeyDown={handleModelKey} onBlur={addModel} placeholder={form.applicableModels.length ? 'Add another' : 'Add model, then press Enter'} />
                                </div>
                            </div>
                        </section>

                        <div className="service-level-navigation">
                            <div className="service-level-tabs" role="tablist" aria-label="Service levels">
                                {form.levels.map((level) => <button type="button" role="tab" aria-selected={level.key === activeLevelKey} className={level.key === activeLevelKey ? 'active' : ''} key={level.key} onClick={() => setActiveLevelKey(level.key)}>{level.name || 'New level'}</button>)}
                            </div>
                            <button type="button" onClick={addLevel}>+ Add level</button>
                        </div>

                        {!activeLevel ? <div className="service-level-empty"><h2>Add the first service level</h2><p>Levels are flexible: use A, B and C, 500h and 2000h, Checkover, or any other service your team sells.</p><button type="button" onClick={addLevel}>+ Add service level</button></div>
                            : <div className="service-level-editor">
                                <section className="service-level-settings">
                                    <label><span>Level name</span><input value={activeLevel.name} onChange={(event) => updateLevel(activeLevel.key, (level) => ({ ...level, name: event.target.value }))} placeholder="C Service or 2000h" /></label>
                                    <fieldset>
                                        <legend>Includes other levels</legend>
                                        <div className="service-inheritance-options">
                                            {form.levels.filter((level) => level.key !== activeLevel.key).map((candidate) => {
                                                const checked = activeLevel.inheritedLevelKeys.includes(candidate.key)
                                                const blocked = !checked && createsInheritanceCycle(form.levels, activeLevel.key, candidate.key)
                                                return <label key={candidate.key} title={blocked ? 'This selection would create a circular inheritance.' : undefined}>
                                                    <input type="checkbox" checked={checked} disabled={blocked} onChange={(event) => updateLevel(activeLevel.key, (level) => ({
                                                        ...level,
                                                        inheritedLevelKeys: event.target.checked
                                                            ? [...level.inheritedLevelKeys, candidate.key]
                                                            : level.inheritedLevelKeys.filter((key) => key !== candidate.key),
                                                    }))} />
                                                    {candidate.name || 'Unnamed level'}
                                                </label>
                                            })}
                                            {form.levels.length === 1 && <span>Add another level to make inheritance available.</span>}
                                        </div>
                                    </fieldset>
                                    <button type="button" className="service-level-remove" onClick={() => removeLevel(activeLevel.key)}>Remove level</button>
                                </section>

                                <section className="service-items-section">
                                    <div className="service-section-heading"><div><span>Internal build-up</span><h2>Parts, fluids, consumables and labour</h2><p>Catalogue items keep their standard price. For an unlisted part, add a custom part, enter its name, quantity and unit price ex GST.</p></div><div className="service-section-actions"><button type="button" disabled={pricing.items.length === 0} onClick={addLine}>+ Add catalogue item</button><button type="button" disabled={!customPartItem} onClick={addCustomPart}>+ Add custom part</button></div></div>
                                    {!pricing.isLoading && !pricing.loadError && !customPartItem && <p className="service-pricing-error">The generic Parts catalogue item is unavailable. Add an active Pricing item with code CUSTOMPART to enable custom parts.</p>}
                                    {pricing.loadError && <p className="service-pricing-error">Pricing catalogue: {pricing.loadError}</p>}
                                    <div className="service-line-table-wrap">
                                        <div className="service-line-grid service-line-header" aria-hidden="true"><span>#</span><span>Catalogue item</span><span>Description</span><span>Category</span><span>Qty</span><span>Unit</span><span>Unit price</span><span>Extended</span><span>GST</span><span></span></div>
                                        {inheritedLines.length > 0 && <div className="service-inherited-label">Inherited items — visible and locked</div>}
                                        {inheritedLines.map((line, index) => {
                                            const item = pricingById.get(line.pricingItemId)
                                            const source = form.levels.find((level) => level.key === line.sourceLevelKey)
                                            return <div className="service-line-grid inherited" key={`${line.sourceLevelKey}:${line.key}`}>
                                                <span>{index + 1}</span><strong>{item?.gr_name ?? 'Missing catalogue item'}<small>From {source?.name || 'inherited level'}</small></strong><span>{line.description}</span><span>{item ? PRICING_CATEGORY_LABELS[item.gr_category] : 'Unknown'}</span><span>{line.quantity}</span><span>{serviceLineUnitLabel(item)}</span><span>{money.format(isCustomPartPricingItem(item) ? line.unitPriceOverride ?? 0 : item?.gr_unitprice ?? 0)}</span><strong>{money.format(line.quantity * (isCustomPartPricingItem(item) ? line.unitPriceOverride ?? 0 : item?.gr_unitprice ?? 0))}</strong><span>{item?.gr_taxable ? '15%' : 'No'}</span><span className="service-lock" title="Inherited item">🔒</span>
                                            </div>
                                        })}
                                        {ownLines.map((line, index) => {
                                            const item = pricingById.get(line.pricingItemId)
                                            return <div className="service-line-grid" key={line.key}>
                                                <span>{inheritedLines.length + index + 1}</span>
                                                <select value={line.pricingItemId} onChange={(event) => {
                                                    const nextItem = pricingById.get(event.target.value)
                                                    updateLevel(activeLevel.key, (level) => ({ ...level, lines: level.lines.map((candidate) => candidate.key === line.key ? {
                                                        ...candidate,
                                                        pricingItemId: event.target.value,
                                                        description: isCustomPartPricingItem(nextItem) ? '' : nextItem?.gr_description ?? nextItem?.gr_name ?? candidate.description,
                                                        unitPriceOverride: null,
                                                    } : candidate) }))
                                                }}>
                                                    {Object.entries(PRICING_CATEGORY_LABELS).map(([category, label]) => {
                                                        const categoryItems = pricing.items.filter((candidate) => candidate.gr_category === Number(category))
                                                        return categoryItems.length > 0 && <optgroup key={category} label={label}>{categoryItems.map((candidate) => <option key={candidate.gr_pricingitemid} value={candidate.gr_pricingitemid}>{isCustomPartPricingItem(candidate) ? 'Parts — enter description' : candidate.gr_name}{candidate.statecode === 0 ? '' : ' (inactive)'}</option>)}</optgroup>
                                                    })}
                                                </select>
                                                <input aria-label={isCustomPartPricingItem(item) ? 'Part name' : 'Line description'} placeholder={isCustomPartPricingItem(item) ? 'Enter the part name' : undefined} value={line.description} onChange={(event) => updateLevel(activeLevel.key, (level) => ({ ...level, lines: level.lines.map((candidate) => candidate.key === line.key ? { ...candidate, description: event.target.value } : candidate) }))} />
                                                <span>{item ? PRICING_CATEGORY_LABELS[item.gr_category] : 'Unknown'}</span>
                                                <input aria-label={isCustomPartPricingItem(item) ? 'Total parts value ex GST' : 'Quantity'} title={isCustomPartPricingItem(item) ? 'Enter the total parts value excluding GST' : undefined} type="number" min="0.01" step="0.01" value={line.quantity} onChange={(event) => updateLevel(activeLevel.key, (level) => ({ ...level, lines: level.lines.map((candidate) => candidate.key === line.key ? { ...candidate, quantity: Number(event.target.value) } : candidate) }))} />
                                                <span>{serviceLineUnitLabel(item)}</span>{isCustomPartPricingItem(item) ? <input aria-label="Unit price ex GST" type="number" min="0" step="0.01" placeholder="0.00" value={line.unitPriceOverride ?? ''} onChange={(event) => updateLevel(activeLevel.key, (level) => ({ ...level, lines: level.lines.map((candidate) => candidate.key === line.key ? { ...candidate, unitPriceOverride: event.target.value === '' ? null : Number(event.target.value) } : candidate) }))} /> : <span>{money.format(item?.gr_unitprice ?? 0)}</span>}<strong>{money.format(line.quantity * (isCustomPartPricingItem(item) ? line.unitPriceOverride ?? 0 : item?.gr_unitprice ?? 0))}</strong><span>{item?.gr_taxable ? '15%' : 'No'}</span>
                                                <button type="button" aria-label="Remove service item" onClick={() => updateLevel(activeLevel.key, (level) => ({ ...level, lines: level.lines.filter((candidate) => candidate.key !== line.key).map((candidate, sortOrder) => ({ ...candidate, sortOrder })) }))}>×</button>
                                            </div>
                                        })}
                                        {resolvedLines.length === 0 && <div className="service-lines-empty">No catalogue items in this level yet.</div>}
                                    </div>
                                </section>

                                <div className="service-bottom-grid">
                                    <section className="service-wording-card">
                                        <div><span>Customer wording</span><h2>What the package covers</h2></div>
                                        <label><span>Service coverage</span><textarea rows={5} value={activeLevel.customerCoverage} onChange={(event) => updateLevel(activeLevel.key, (level) => ({ ...level, customerCoverage: event.target.value }))} placeholder="Describe the checks and servicing included in the package." /></label>
                                        <label><span>Exclusions</span><textarea rows={3} value={activeLevel.customerExclusions} onChange={(event) => updateLevel(activeLevel.key, (level) => ({ ...level, customerExclusions: event.target.value }))} placeholder="Repairs, travel or other work not included." /></label>
                                    </section>
                                    <section className="service-price-card">
                                        <div><span>Package price</span><h2>{money.format(levelPrice.packagePrice)} <small>ex GST</small></h2><p>Catalogue build-up: {money.format(levelPrice.calculated)}</p></div>
                                        <label><span>Pricing method</span><select value={activeLevel.priceMethod} onChange={(event) => updateLevel(activeLevel.key, (level) => ({ ...level, priceMethod: Number(event.target.value) as ServiceLevelInput['priceMethod'] }))}><option value={SERVICE_PRICE_METHODS.CALCULATED}>Calculated total</option><option value={SERVICE_PRICE_METHODS.FIXED}>Fixed package price</option><option value={SERVICE_PRICE_METHODS.DISCOUNT}>Percentage discount</option></select></label>
                                        {activeLevel.priceMethod === SERVICE_PRICE_METHODS.FIXED && <label><span>Fixed price ex GST</span><input type="number" min="0" step="0.01" value={activeLevel.fixedPrice ?? ''} onChange={(event) => updateLevel(activeLevel.key, (level) => ({ ...level, fixedPrice: event.target.value === '' ? null : Number(event.target.value) }))} /></label>}
                                        {activeLevel.priceMethod === SERVICE_PRICE_METHODS.DISCOUNT && <label><span>Discount from catalogue total</span><div className="service-percent-input"><input type="number" min="0" max="100" step="0.1" value={activeLevel.discountPercent ?? ''} onChange={(event) => updateLevel(activeLevel.key, (level) => ({ ...level, discountPercent: event.target.value === '' ? null : Number(event.target.value) }))} /><span>%</span></div></label>}
                                        <div className="service-quote-preview"><span>Quotation line preview</span><strong>{form.name || 'Service family'} — {activeLevel.name || 'Service level'}</strong><small>Qty 1 · Service · {money.format(levelPrice.packagePrice)} ex GST</small></div>
                                    </section>
                                </div>
                            </div>}

                        {(formError || servicePricing.saveError) && <p className="service-pricing-error" role="alert">{formError || servicePricing.saveError}</p>}
                    </>}
            </section>
        </div>

        {deletingFamily && <EditDrawerConfirmation
            eyebrow="Servicing pricing"
            title={`Delete ${deletingFamily.gr_name}?`}
            message="This permanently removes the family, its service levels and package definitions. Existing quote snapshots are not changed."
            error={servicePricing.saveError}
            isBusy={servicePricing.isSaving}
            confirmLabel={servicePricing.isSaving ? 'Deleting…' : 'Delete family'}
            onCancel={() => { servicePricing.clearSaveError(); setDeletingFamily(null) }}
            onConfirm={() => void removeFamily()}
        />}
        {pendingDraftAction && <EditDrawerConfirmation
            eyebrow="Unsaved changes"
            title="Discard this Service Pricing draft?"
            message="Your changes have not been saved. Discard them before opening another family or starting a new one?"
            confirmLabel="Discard changes"
            onCancel={() => setPendingDraftAction(null)}
            onConfirm={() => {
                const action = pendingDraftAction.run
                setPendingDraftAction(null)
                action()
            }}
        />}
    </main>
}
