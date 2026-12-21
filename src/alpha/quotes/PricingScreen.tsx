import { useMemo, useState } from 'react'
import PricingItemDialog from './components/PricingItemDialog'
import TyreGroupDialog from './components/TyreGroupDialog'
import { usePricingItems } from './hooks/usePricingItems'
import {
    PRICING_CATEGORIES,
    PRICING_CATEGORY_LABELS,
    TYRE_TYPE_LABELS,
    type PricingCategory,
    type PricingItem,
    type PricingItemInput,
    type TyreType,
} from './types/pricing.types'
import './PricingScreen.css'
import EditDrawerConfirmation from '../shared/drawer/EditDrawerConfirmation'
import '../shared/drawer/EditDrawer.css'

const currencyFormatter = new Intl.NumberFormat('en-NZ', {
    style: 'currency',
    currency: 'NZD',
})
const dateFormatter = new Intl.DateTimeFormat('en-NZ', { day: 'numeric', month: 'short', year: 'numeric' })

function formatDateOnly(value?: string | null) {
    return value ? dateFormatter.format(new Date(`${value.slice(0, 10)}T00:00:00`)) : 'Not recorded'
}

type TyreGroup = { key: string; size: string; items: PricingItem[] }
const tyreTypes = Object.keys(TYRE_TYPE_LABELS).map(Number) as TyreType[]

function tyreGroupKey(item: PricingItem) {
    return (item.gr_tyresize || item.gr_name).trim().toLocaleUpperCase()
}

export default function PricingScreen() {
    const {
        items,
        isLoading,
        isSaving,
        loadError,
        saveError,
        reload,
        clearSaveError,
        createItem,
        updateItem,
        saveTyreGroup,
        setTyreGroupActive,
        deleteTyreGroup,
        setItemActive,
        deleteItem,
    } = usePricingItems()
    const [editingItem, setEditingItem] = useState<PricingItem | null | undefined>(undefined)
    const [editingTyreGroup, setEditingTyreGroup] = useState<PricingItem[] | null | undefined>(undefined)
    const [search, setSearch] = useState('')
    const [showInactive, setShowInactive] = useState(false)
    const [categoryFilter, setCategoryFilter] = useState<'all' | PricingCategory>('all')
    const [deletingItem, setDeletingItem] = useState<PricingItem | null>(null)
    const [deletingTyreGroup, setDeletingTyreGroup] = useState<TyreGroup | null>(null)
    const tyreView = categoryFilter === PRICING_CATEGORIES.TYRES

    const tyreGroups = useMemo(() => {
        const groups = new Map<string, TyreGroup>()
        for (const item of items) {
            if (item.gr_category !== PRICING_CATEGORIES.TYRES) continue
            const key = tyreGroupKey(item)
            const existing = groups.get(key)
            if (existing) existing.items.push(item)
            else groups.set(key, { key, size: item.gr_tyresize || item.gr_name, items: [item] })
        }
        return [...groups.values()].sort((left, right) => left.size.localeCompare(right.size, undefined, { numeric: true }))
    }, [items])

    const tyreGroupByRepresentativeId = useMemo(() => new Map(
        tyreGroups.map((group) => [group.items[0].gr_pricingitemid, group]),
    ), [tyreGroups])

    const categoryCounts = useMemo(() => {
        const availableItems = showInactive ? items : items.filter((item) => item.statecode === 0)
        const availableTyreGroups = tyreGroups.filter((group) => showInactive || group.items.some((item) => item.statecode === 0))
        const nonTyreItems = availableItems.filter((item) => item.gr_category !== PRICING_CATEGORIES.TYRES)
        return {
            all: nonTyreItems.length + availableTyreGroups.length,
            categories: new Map<PricingCategory, number>(Object.keys(PRICING_CATEGORY_LABELS).map((value) => {
                const category = Number(value) as PricingCategory
                return [category, category === PRICING_CATEGORIES.TYRES
                    ? availableTyreGroups.length
                    : availableItems.filter((item) => item.gr_category === category).length]
            })),
        }
    }, [items, showInactive, tyreGroups])

    const visibleItems = useMemo(() => {
        const query = search.trim().toLowerCase()
        const displayItems = [
            ...items.filter((item) => item.gr_category !== PRICING_CATEGORIES.TYRES),
            ...tyreGroups.map((group) => ({ ...group.items[0], gr_name: group.size })),
        ]
        return displayItems.filter((item) => {
            const tyreGroup = item.gr_category === PRICING_CATEGORIES.TYRES
                ? tyreGroupByRepresentativeId.get(item.gr_pricingitemid)
                : undefined
            if (!showInactive) {
                const inactive = tyreGroup
                    ? !tyreGroup.items.some((variant) => variant.statecode === 0)
                    : item.statecode !== 0
                if (inactive) return false
            }
            if (categoryFilter !== 'all' && item.gr_category !== categoryFilter) return false
            if (!query) return true
            return [
                item.gr_name, item.gr_code, item.gr_description, item.gr_unitlabel, item.gr_tyresize,
                ...(tyreGroup?.items.map((variant) => variant.gr_tyretype === null || variant.gr_tyretype === undefined
                    ? ''
                    : TYRE_TYPE_LABELS[variant.gr_tyretype]) ?? []),
            ]
                .some((value) => value?.toLowerCase().includes(query))
        })
    }, [categoryFilter, items, search, showInactive, tyreGroupByRepresentativeId, tyreGroups])

    const closeDialog = () => {
        clearSaveError()
        setEditingItem(undefined)
        setEditingTyreGroup(undefined)
    }

    const saveTyres = async (inputs: PricingItemInput[]) => {
        try {
            await saveTyreGroup(editingTyreGroup ?? [], inputs)
            closeDialog()
        } catch {
            // The hook exposes the Dataverse message inside the open dialog.
        }
    }

    const saveItem = async (input: PricingItemInput) => {
        try {
            if (editingItem) {
                await updateItem(editingItem.gr_pricingitemid, input)
            } else {
                await createItem(input)
            }
            closeDialog()
        } catch {
            // The hook exposes the Dataverse message inside the open dialog.
        }
    }

    const toggleItem = async (item: PricingItem) => {
        try {
            await setItemActive(item.gr_pricingitemid, item.statecode !== 0)
        } catch {
            // The hook exposes the Dataverse message in the page-level alert.
        }
    }

    const removeItem = async () => {
        if (!deletingItem) return
        try {
            await deleteItem(deletingItem.gr_pricingitemid)
            setDeletingItem(null)
        } catch {
            // The confirmation displays the Dataverse dependency or permission error.
        }
    }

    const removeTyres = async () => {
        if (!deletingTyreGroup) return
        try {
            await deleteTyreGroup(deletingTyreGroup.items)
            setDeletingTyreGroup(null)
        } catch {
            // The confirmation displays the Dataverse dependency or permission error.
        }
    }

    return (
        <div className="pricing-page">
            <header className="pricing-page-header">
                <div>
                    <span>Quotes</span>
                    <h1>Pricing catalogue</h1>
                </div>
                <button
                    className="pricing-primary-button"
                    type="button"
                    onClick={() => tyreView ? setEditingTyreGroup(null) : setEditingItem(null)}
                >
                    {tyreView ? '+ Add tyre size' : '+ Add pricing item'}
                </button>
            </header>

            <section className="pricing-intro">
                <div>
                    <h2>Standard rates and reusable items</h2>
                    <p>These values are copied into new quote lines. Changing a rate will not alter an existing quote.</p>
                </div>
                <span>{categoryCounts.all} active catalogue entries</span>
            </section>

            <nav className="pricing-category-tabs" role="tablist" aria-label="Pricing categories">
                <button
                    type="button"
                    role="tab"
                    aria-selected={categoryFilter === 'all'}
                    className={categoryFilter === 'all' ? 'active' : ''}
                    onClick={() => setCategoryFilter('all')}
                >
                    <span>All items</span><small>{categoryCounts.all}</small>
                </button>
                {Object.entries(PRICING_CATEGORY_LABELS).map(([value, label]) => {
                    const category = Number(value) as PricingCategory
                    return <button
                        type="button"
                        role="tab"
                        aria-selected={categoryFilter === category}
                        className={categoryFilter === category ? 'active' : ''}
                        key={value}
                        onClick={() => setCategoryFilter(category)}
                    >
                        <span>{label}</span><small>{categoryCounts.categories.get(category) ?? 0}</small>
                    </button>
                })}
            </nav>

            <div className="pricing-toolbar">
                <label className="pricing-search">
                    <span className="sr-only">Search pricing items</span>
                    <input
                        type="search"
                        value={search}
                        onChange={(event) => setSearch(event.target.value)}
                        placeholder="Search name, code or description"
                    />
                </label>
                <div className="pricing-toolbar-filters">
                    <label className="pricing-show-inactive">
                        <input
                            type="checkbox"
                            checked={showInactive}
                            onChange={(event) => setShowInactive(event.target.checked)}
                        />
                        Show inactive
                    </label>
                </div>
            </div>

            {saveError && editingItem === undefined && editingTyreGroup === undefined && (
                <p className="pricing-page-error" role="alert">{saveError}</p>
            )}

            {isLoading ? (
                <section className="pricing-data-state" aria-live="polite">
                    <h2>Loading pricing catalogue</h2>
                    <p>Connecting to Dataverse.</p>
                </section>
            ) : loadError ? (
                <section className="pricing-data-state pricing-data-state-error" role="alert">
                    <div>
                        <h2>Pricing items could not be loaded</h2>
                        <p>{loadError}</p>
                    </div>
                    <button type="button" onClick={() => void reload()}>Try again</button>
                </section>
            ) : (
                <div className="pricing-table-shell">
                    <table className="pricing-table">
                        <thead>
                            {tyreView ? <tr>
                                <th>Tyre size</th>
                                {tyreTypes.map((tyreType) => <th key={tyreType}>{TYRE_TYPE_LABELS[tyreType]}</th>)}
                                <th>Status</th>
                                <th><span className="sr-only">Actions</span></th>
                            </tr> : <tr>
                                <th>Item</th>
                                    <th>Category</th>
                                    <th>Unit</th>
                                <th className="pricing-money">Price ex GST</th>
                                <th>GST</th>
                                <th>Status</th>
                                <th><span className="sr-only">Actions</span></th>
                            </tr>}
                        </thead>
                        <tbody>
                            {visibleItems.map((item) => {
                                const tyreGroup = item.gr_category === PRICING_CATEGORIES.TYRES
                                    ? tyreGroupByRepresentativeId.get(item.gr_pricingitemid)
                                    : undefined
                                const groupIsActive = tyreGroup?.items.some((variant) => variant.statecode === 0) ?? false
                                if (tyreView && tyreGroup) return (
                                    <tr key={tyreGroup.key} className={groupIsActive ? '' : 'inactive'}>
                                        <td>
                                            <button className="pricing-item-link" type="button" onClick={() => setEditingTyreGroup(tyreGroup.items)}>
                                                {tyreGroup.size}
                                            </button>
                                            <small>{tyreGroup.items.length} of {tyreTypes.length} variants set up</small>
                                        </td>
                                        {tyreTypes.map((tyreType) => {
                                            const variant = tyreGroup.items.find((candidate) => candidate.gr_tyretype === tyreType)
                                            return <td className="tyre-variant-summary" key={tyreType}>
                                                {variant ? <>
                                                    <strong>{currencyFormatter.format(variant.gr_unitprice)}</strong>
                                                    <span>Cost {variant.gr_costprice === null || variant.gr_costprice === undefined ? 'not recorded' : currencyFormatter.format(variant.gr_costprice)}</span>
                                                    <span>{variant.gr_marginpercent ?? 0}% · {formatDateOnly(variant.gr_costrecordedon)}</span>
                                                </> : <span className="tyre-variant-missing">Not set up</span>}
                                            </td>
                                        })}
                                        <td>
                                            <span className={groupIsActive ? 'pricing-status active' : 'pricing-status'}>
                                                {groupIsActive ? 'Active' : 'Inactive'}
                                            </span>
                                        </td>
                                        <td className="pricing-row-actions">
                                            <button type="button" onClick={() => setEditingTyreGroup(tyreGroup.items)}>Edit</button>
                                            <button
                                                type="button"
                                                disabled={isSaving}
                                                onClick={() => void setTyreGroupActive(tyreGroup.items, !groupIsActive)}
                                            >
                                                {groupIsActive ? 'Deactivate' : 'Activate'}
                                            </button>
                                            <button
                                                type="button"
                                                className="pricing-delete-action"
                                                disabled={isSaving}
                                                onClick={() => { clearSaveError(); setDeletingTyreGroup(tyreGroup) }}
                                            >
                                                Delete
                                            </button>
                                        </td>
                                    </tr>
                                )

                                return <tr key={item.gr_pricingitemid} className={item.statecode === 0 || groupIsActive ? '' : 'inactive'}>
                                    <td>
                                        <button className="pricing-item-link" type="button" onClick={() => tyreGroup ? setEditingTyreGroup(tyreGroup.items) : setEditingItem(item)}>
                                            {tyreGroup?.size ?? item.gr_name}
                                        </button>
                                        <small>{tyreGroup ? `${tyreGroup.items.length} tyre variants` : item.gr_code || item.gr_description || 'No description'}</small>
                                    </td>
                                    <td>{PRICING_CATEGORY_LABELS[item.gr_category] ?? 'Other'}</td>
                                    <td>{tyreGroup ? `${tyreGroup.items.length} variants` : item.gr_unitlabel}</td>
                                    <td className="pricing-money">{tyreGroup
                                        ? `${currencyFormatter.format(Math.min(...tyreGroup.items.map((variant) => variant.gr_unitprice)))}–${currencyFormatter.format(Math.max(...tyreGroup.items.map((variant) => variant.gr_unitprice)))}`
                                        : currencyFormatter.format(item.gr_unitprice)}</td>
                                    <td>{item.gr_taxable ? '15%' : 'No GST'}</td>
                                    <td>
                                        <span className={item.statecode === 0 || groupIsActive ? 'pricing-status active' : 'pricing-status'}>
                                            {item.statecode === 0 || groupIsActive ? 'Active' : 'Inactive'}
                                        </span>
                                    </td>
                                    <td className="pricing-row-actions">
                                        <button type="button" onClick={() => tyreGroup ? setEditingTyreGroup(tyreGroup.items) : setEditingItem(item)}>Edit</button>
                                        <button
                                            type="button"
                                            disabled={isSaving}
                                            onClick={() => tyreGroup
                                                ? void setTyreGroupActive(tyreGroup.items, !groupIsActive)
                                                : void toggleItem(item)}
                                        >
                                            {item.statecode === 0 || groupIsActive ? 'Deactivate' : 'Activate'}
                                        </button>
                                        <button
                                            type="button"
                                            className="pricing-delete-action"
                                            disabled={isSaving}
                                            onClick={() => {
                                                clearSaveError()
                                                if (tyreGroup) setDeletingTyreGroup(tyreGroup)
                                                else setDeletingItem(item)
                                            }}
                                        >
                                            Delete
                                        </button>
                                    </td>
                                </tr>
                            })}
                        </tbody>
                    </table>

                    {visibleItems.length === 0 && (
                        <div className="pricing-empty">
                            <h2>{items.length === 0 ? 'No pricing items yet' : 'No matching pricing items'}</h2>
                            <p>{items.length === 0
                                ? 'Add standard labour, travel, consumables, services or common parts.'
                                : 'Try changing the search or showing inactive items.'}</p>
                        </div>
                    )}
                </div>
            )}

            {editingItem !== undefined && (
                <PricingItemDialog
                    item={editingItem}
                    initialCategory={categoryFilter === 'all' ? undefined : categoryFilter}
                    isSaving={isSaving}
                    error={saveError}
                    onClose={closeDialog}
                    onSave={saveItem}
                />
            )}
            {editingTyreGroup !== undefined && (
                <TyreGroupDialog
                    items={editingTyreGroup}
                    isSaving={isSaving}
                    error={saveError}
                    onClose={closeDialog}
                    onSave={saveTyres}
                />
            )}
            {deletingItem && <EditDrawerConfirmation
                eyebrow="Pricing catalogue"
                title={`Delete ${deletingItem.gr_name}?`}
                message="This permanently removes the catalogue item. Existing Quote lines keep their copied description and price, but Dataverse may prevent deletion when a relationship still depends on this item."
                error={saveError}
                isBusy={isSaving}
                confirmLabel={isSaving ? 'Deleting…' : 'Delete item'}
                onCancel={() => { clearSaveError(); setDeletingItem(null) }}
                onConfirm={() => void removeItem()}
            />}
            {deletingTyreGroup && <EditDrawerConfirmation
                eyebrow="Tyre catalogue"
                title={`Delete ${deletingTyreGroup.size}?`}
                message="This permanently removes all four tyre variants for this size. Existing Quote lines keep their copied descriptions and prices."
                error={saveError}
                isBusy={isSaving}
                confirmLabel={isSaving ? 'Deleting…' : 'Delete tyre size'}
                onCancel={() => { clearSaveError(); setDeletingTyreGroup(null) }}
                onConfirm={() => void removeTyres()}
            />}
        </div>
    )
}
