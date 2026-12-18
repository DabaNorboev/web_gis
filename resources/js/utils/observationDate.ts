const dayMonth = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long', timeZone: 'UTC' })

// Read the calendar date literally, even when the source's time zone is unknown.
export function observationDate(value: string | null | undefined) {
    if (!value) return '—'
    const date = value.slice(0, 10)
    return `${dayMonth.format(new Date(date + 'T00:00:00Z'))} ${date.slice(0, 4)}`
}

export function observationHour(value: string) {
    return `${observationDate(value)} · ${value.slice(11, 16)}`
}
