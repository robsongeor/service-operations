import { useState, type FormEvent } from 'react'
import {
    PRICING_CATEGORIES,
    TYRE_TYPE_LABELS,
    type PricingItem,
    type PricingItemInput,
    type TyreType,
} from '../types/pricing.types'
import { calculateTyreSellingPrice } from '../utils/tyrePricing'

const money = new Intl.NumberFormat('en-NZ', { style: 'currency', currency: 'NZD' })
const tyreTypes = Object.keys(TYRE_TYPE_LABELS).map(Number) as TyreType[]

type TyreVariantDraft = {
    tyreType: TyreType
    costPrice: number | null
    costRecordedOn: string
    marginPercent: number | null
}

type TyreGroupDialogProps = {
    items: PricingItem[] | null
    isSaving: boolean
    error: string
    onClose: () => void
    onSave: (items: PricingItemInput[]) => Promise<void>
}

function localDateOnly() {
    const now = new Date()
    const offset = now.getTimezoneOffset() * 60_000
    return new Date(now.getTime() - offset).toISOString().slice(0, 10)
}

export default function TyreGroupDialog({ items, isSaving, error, onClose, onSave }: TyreGroupDialogProps) {
    const firstItem = items?.[0]
    const [size, setSize] = useState(firstItem?.gr_tyresize ?? '')
    const [taxable, setTaxable] = useState(firstItem?.gr_taxable ?? true)
    const [variants, setVariants] = useState<TyreVariantDraft[]>(() => tyreTypes.map((tyreType) => {
        const item = items?.find((candidate) => candidate.gr_tyretype === tyreType)
        return {
            tyreType,
            costPrice: item?.gr_costprice ?? null,
            costRecordedOn: item?.gr_costrecordedon?.slice(0, 10) ?? localDateOnly(),
            marginPercent: item?.gr_marginpercent ?? null,
        }
    }))

    const updateVariant = (tyreType: TyreType, patch: Partial<TyreVariantDraft>) => {
        setVariants((current) => current.map((variant) => variant.tyreType === tyreType
            ? { ...variant, ...patch }
            : variant))
    }

    const submit = async (event: FormEvent) => {
        event.preventDefault()
        const cleanSize = size.trim()
        await onSave(variants.map((variant) => {
            const existing = items?.find((item) => item.gr_tyretype === variant.tyreType)
            const typeLabel = TYRE_TYPE_LABELS[variant.tyreType]
            return {
                name: `${cleanSize} - ${typeLabel}`,
                code: existing?.gr_code ?? '',
                category: PRICING_CATEGORIES.TYRES,
                description: `${cleanSize} ${typeLabel} tyre`,
                unitLabel: 'each',
                unitPrice: calculateTyreSellingPrice(variant.costPrice, variant.marginPercent),
                tyreSize: cleanSize,
                tyreType: variant.tyreType,
                costPrice: variant.costPrice,
                costRecordedOn: variant.costRecordedOn,
                marginPercent: variant.marginPercent,
                taxable,
                sortOrder: existing?.gr_sortorder ?? null,
            }
        }))
    }

    return (
        <div className="pricing-dialog-backdrop" role="presentation" onMouseDown={onClose}>
            <section
                className="pricing-dialog tyre-group-dialog"
                role="dialog"
                aria-modal="true"
                aria-labelledby="tyre-group-dialog-title"
                onMouseDown={(event) => event.stopPropagation()}
            >
                <header>
                    <div>
                        <span>Tyre catalogue</span>
                        <h2 id="tyre-group-dialog-title">{items ? `Edit ${firstItem?.gr_tyresize ?? 'tyre size'}` : 'Add tyre size'}</h2>
                    </div>
                    <button type="button" aria-label="Close" onClick={onClose}>×</button>
                </header>

                <form onSubmit={(event) => void submit(event)}>
                    <div className="tyre-group-heading-fields">
                        <label className="pricing-field">
                            <span>Tyre size *</span>
                            <input
                                required
                                autoFocus
                                value={size}
                                onChange={(event) => setSize(event.target.value)}
                                placeholder="7.00-12"
                            />
                        </label>
                        <label className="pricing-checkbox">
                            <input
                                type="checkbox"
                                checked={taxable}
                                onChange={(event) => setTaxable(event.target.checked)}
                            />
                            <span>Charge GST</span>
                        </label>
                    </div>

                    <div className="tyre-variant-editor">
                        <div className="tyre-variant-editor-header" aria-hidden="true">
                            <span>Tyre type</span><span>Cost ex GST</span><span>Cost recorded</span><span>Margin</span><span>Selling price</span>
                        </div>
                        {variants.map((variant) => (
                            <div className="tyre-variant-editor-row" key={variant.tyreType}>
                                <strong>{TYRE_TYPE_LABELS[variant.tyreType]}</strong>
                                <label className="pricing-field">
                                    <span className="sr-only">{TYRE_TYPE_LABELS[variant.tyreType]} cost excluding GST</span>
                                    <input
                                        required
                                        type="number"
                                        min="0"
                                        step="0.01"
                                        value={variant.costPrice ?? ''}
                                        onChange={(event) => updateVariant(variant.tyreType, {
                                            costPrice: event.target.value === '' ? null : Number(event.target.value),
                                        })}
                                        placeholder="0.00"
                                    />
                                </label>
                                <label className="pricing-field">
                                    <span className="sr-only">{TYRE_TYPE_LABELS[variant.tyreType]} cost recorded date</span>
                                    <input
                                        required
                                        type="date"
                                        value={variant.costRecordedOn}
                                        onChange={(event) => updateVariant(variant.tyreType, { costRecordedOn: event.target.value })}
                                    />
                                </label>
                                <label className="pricing-field tyre-margin-input">
                                    <span className="sr-only">{TYRE_TYPE_LABELS[variant.tyreType]} margin percentage</span>
                                    <input
                                        required
                                        type="number"
                                        min="0"
                                        max="1000"
                                        step="0.1"
                                        value={variant.marginPercent ?? ''}
                                        onChange={(event) => updateVariant(variant.tyreType, {
                                            marginPercent: event.target.value === '' ? null : Number(event.target.value),
                                        })}
                                        placeholder="0"
                                    />
                                    <span>%</span>
                                </label>
                                <div className="tyre-variant-selling-price">
                                    <strong>{money.format(calculateTyreSellingPrice(variant.costPrice, variant.marginPercent))}</strong>
                                    <small>ex GST</small>
                                </div>
                            </div>
                        ))}
                    </div>

                    <p className="tyre-pricing-note">Selling price is cost plus the margin percentage. All four variants stay together under this tyre size.</p>
                    {error && <p className="pricing-form-error" role="alert">{error}</p>}

                    <footer>
                        <button type="button" className="pricing-secondary-button" onClick={onClose}>Cancel</button>
                        <button type="submit" className="pricing-primary-button" disabled={isSaving}>
                            {isSaving ? 'Saving…' : items ? 'Save tyre size' : 'Create tyre size'}
                        </button>
                    </footer>
                </form>
            </section>
        </div>
    )
}
