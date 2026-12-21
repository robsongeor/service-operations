export function calculateTyreSellingPrice(costPrice: number | null | undefined, marginPercent: number | null | undefined) {
    if (costPrice === null || costPrice === undefined || marginPercent === null || marginPercent === undefined) return 0
    if (!Number.isFinite(costPrice) || !Number.isFinite(marginPercent) || costPrice < 0 || marginPercent < 0) return 0
    return Math.round(costPrice * (1 + marginPercent / 100) * 100) / 100
}
