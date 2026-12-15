export function categoryRingBackground(rows: readonly { color: string; count: number }[]): string {
    const total = rows.reduce((sum, row) => sum + row.count, 0)
    if (!total) return 'var(--pa-border)'

    let start = 0
    const segments = rows.filter(row => row.count > 0).map(row => {
        const from = 100 * start / total
        start += row.count
        return `${row.color} ${from}% ${100 * start / total}%`
    })
    return `conic-gradient(${segments.join(', ')})`
}
