export type RegoTableClipboardRow = {
    status: 'Due Soon' | 'Expired' | 'Expiry Not Recorded'
    expiry: string
    equipment: string
    rego: string
    customer: string
    site: string
}

export type RegoTableClipboardContent = { html: string; plainText: string }

const escapeHtml = (value: string) => value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;')
const plainCell = (value: string) => value.replace(/[\t\r\n]+/g, ' ').replace(/\s+/g, ' ').trim()

export function buildRegoTableClipboard(rows: RegoTableClipboardRow[]): RegoTableClipboardContent {
    const headers = ['Status', 'REGO Expiry', 'Equipment', 'REGO', 'Customer', 'Site']
    const headerStyle = 'border:1px solid #777;padding:6px 8px;background:#eeeeee;color:#222;font-weight:bold;text-align:left;'
    const cellStyle = 'border:1px solid #777;padding:6px 8px;text-align:left;vertical-align:top;'
    const values = rows.map((row) => [row.status, row.expiry, row.equipment, row.rego, row.customer, row.site])
    const htmlRows = values.map((cells) => `<tr>${cells.map((value) => `<td style="${cellStyle}">${escapeHtml(value)}</td>`).join('')}</tr>`).join('')
    return {
        html: `<table style="border-collapse:collapse;font-family:Arial,sans-serif;font-size:14px;color:#222;"><thead><tr>${headers.map((header) => `<th style="${headerStyle}">${header}</th>`).join('')}</tr></thead><tbody>${htmlRows}</tbody></table>`,
        plainText: [headers.join('\t'), ...values.map((row) => row.map(plainCell).join('\t'))].join('\n'),
    }
}

export async function copyRegoTable(content: RegoTableClipboardContent) {
    if (typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write) {
        try {
            await navigator.clipboard.write([new ClipboardItem({
                'text/html': new Blob([content.html], { type: 'text/html' }),
                'text/plain': new Blob([content.plainText], { type: 'text/plain' }),
            })])
            return
        } catch {
            // Fall through when rich clipboard access is unavailable.
        }
    }
    if (!navigator.clipboard?.writeText) throw new Error('Clipboard access is unavailable.')
    await navigator.clipboard.writeText(content.plainText)
}
