// EEA hourly PM2.5 bands, not the combined air quality index.
export const pmBands = [
    [5, 'good', 'низкая'], [15, 'fair', 'умеренно низкая'],
    [50, 'moderate', 'умеренная'], [90, 'poor', 'высокая'],
    [140, 'very-poor', 'очень высокая'], [Infinity, 'extreme', 'крайне высокая'],
] as const

const pmColors = ['#33bc69', '#a6d947', '#ffc83f', '#ff873c', '#f44849', '#a61344']

export const gradient = `linear-gradient(to right, ${pmColors.join(',')})`
export const scaleLabels = [0, ...pmBands.slice(0, -1).map(([max]) => max)]

export function stationColor(value: number | null | undefined) {
    if (value == null || value < 0) return undefined
    const index = pmBands.findIndex(([max]) => value <= max)
    const next = pmColors[index + 1]
    if (!next) return pmColors[index]!
    const start = pmBands[index - 1]?.[0] ?? 0
    const weight = 100 * (value - start) / (pmBands[index]![0] - start)
    return `color-mix(in srgb, ${pmColors[index]}, ${next} ${weight}%)`
}
