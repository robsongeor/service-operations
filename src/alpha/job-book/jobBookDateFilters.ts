export function aucklandStartOfDay(value: string) {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
    if (!match) return null
    const target = [Number(match[1]), Number(match[2]), Number(match[3])]
    let instant = Date.UTC(target[0], target[1] - 1, target[2])
    const formatter = new Intl.DateTimeFormat('en-NZ', {
        timeZone: 'Pacific/Auckland', year: 'numeric', month: '2-digit', day: '2-digit',
        hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
    })
    for (let iteration = 0; iteration < 3; iteration++) {
        const parts = Object.fromEntries(formatter.formatToParts(new Date(instant)).map((part) => [part.type, part.value]))
        const represented = Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day), Number(parts.hour), Number(parts.minute), Number(parts.second))
        const wanted = Date.UTC(target[0], target[1] - 1, target[2])
        instant += wanted - represented
    }
    return new Date(instant)
}

export function nextDateOnly(value: string) {
    const date = new Date(`${value}T12:00:00Z`)
    if (Number.isNaN(date.getTime())) return ''
    date.setUTCDate(date.getUTCDate() + 1)
    return date.toISOString().slice(0, 10)
}

export function createdOnDayFilter(value: string) {
    const start = aucklandStartOfDay(value)
    const end = aucklandStartOfDay(nextDateOnly(value))
    return start && end ? `(createdon ge ${start.toISOString()} and createdon lt ${end.toISOString()})` : ''
}

export function createdOnRangeFilter(startDate: string, endDate: string) {
    const start = aucklandStartOfDay(startDate)
    const end = aucklandStartOfDay(nextDateOnly(endDate))
    if (!start || !end || start >= end) throw new Error('Choose a valid Job Book date range.')
    return `(createdon ge ${start.toISOString()} and createdon lt ${end.toISOString()})`
}
