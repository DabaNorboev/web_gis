import type {
    SatelliteCoverage, SatelliteData, SatelliteLegend, SatelliteReleaseRef, SatelliteSelected, SatelliteWarning,
} from '@/types/placeAnalysis'

const dateFormatter = new Intl.DateTimeFormat('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'UTC' })
const dateTimeFormatter = new Intl.DateTimeFormat('ru-RU', {
    day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'UTC',
})
const percentFormatter = new Intl.NumberFormat('ru-RU', { style: 'percent', maximumFractionDigits: 1 })
const ndviFormatter = new Intl.NumberFormat('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

export function formatObservationDate(value: string | null | undefined): string {
    if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return '—'
    return dateFormatter.format(new Date(`${value}T00:00:00Z`))
}
export function formatObtainedAt(value: string | null | undefined): string {
    if (!value || !Number.isFinite(Date.parse(value))) return '—'
    return `${dateTimeFormatter.format(new Date(value))} UTC`
}
export function formatCircleFraction(value: number): string {
    const fraction = Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 0
    if (fraction > 0 && fraction < .0005) return `< ${percentFormatter.format(.001)}`
    if (fraction >= .9995 && fraction < 1) return `> ${percentFormatter.format(.999)}`
    return percentFormatter.format(fraction)
}
export function formatMeanNdvi(value: number | null): string {
    return value === null ? '—' : ndviFormatter.format(value)
}

const reasonLabels: Record<string, string> = {
    DATE_NOT_SELECTED: 'Дата не выбрана',
    DATE_NOT_IN_CATALOG: 'Даты нет в каталоге этого круга',
    NO_PREPARED_DATA: 'Для круга нет подготовленных пикселей',
    NO_GEOGRAPHIC_DATA: 'В круге нет исходных данных',
    NO_USABLE_NDVI: 'Нет пригодных пикселей NDVI',
    SATELLITE_RELEASE_UNTRUSTED: 'Данные даты не прошли проверку',
    READ_BUDGET_EXCEEDED: 'Превышен бюджет чтения данных',
}
export function satelliteReasonLabel(value: string | null | undefined): string {
    return value ? reasonLabels[value] ?? 'Данные недоступны' : 'Данные недоступны'
}

const coverageReasonLabels: Record<string, string> = {
    nodata: 'нет данных',
    ambiguous_COG_DN1: 'неоднозначные DN',
    saturated: 'пересвет',
    cloud_shadow: 'тень облаков',
    cloud_or_cirrus: 'облака и перистые',
    unclassified: 'не классифицировано',
    SCL2_dark_or_shadow: 'Тёмная поверхность или тень',
    snow: 'снег',
    defective: 'дефект',
    numerical: 'числовая ошибка',
    unsupported_SCL: 'неподдержанный SCL',
    outside_target: 'вне подготовленной области',
    outside_source_footprints: 'вне футпринтов источника',
}
export interface CoverageReason { key: string; label: string; count: number }
export function coverageReasons(coverage: SatelliteCoverage | null): CoverageReason[] {
    if (!coverage) return []
    return Object.entries(coverage.reason_counts)
        .filter(([key, count]) => key !== 'valid' && count > 0)
        .map(([key, count]) => ({ key, label: coverageReasonLabels[key] ?? key, count }))
}

export function satelliteWarnings(value: SatelliteSelected | SatelliteReleaseRef | null | undefined): SatelliteWarning[] {
    return Array.isArray(value?.warnings) ? value.warnings : []
}
export function satelliteWarningMessages(value: SatelliteSelected | SatelliteReleaseRef | undefined) {
    return [...new Set(satelliteWarnings(value).map(item => item.message))]
}
export function satelliteLayerLabel(mode: 'snapshot' | 'ndvi', data: SatelliteData | null): string {
    const base = mode === 'ndvi' ? 'NDVI (Sentinel-2)' : 'Спутниковый снимок'
    const date = data?.selected.date
    return date ? `${base} · ${formatObservationDate(date)}` : base
}
export function satelliteCatalogLabel(data: SatelliteData | null): string {
    if (!data) return ''
    const count = data.available_dates.length
    return count === 0 ? 'Пригодных дат нет' : `Доступно дат: ${count}`
}

// Five display ranges keep the exact colors of the pinned seven-class PNGs.
export function ndviBands(legend: SatelliteLegend) {
    const edges = [-1, 0, 0.2, 0.4, 0.6, 1]
    const labels = ['Отрицательный', 'Низкий', 'Умеренный', 'Повышенный', 'Высокий']
    const groups = labels.map((label, index) => {
        const min = edges[index], max = edges[index + 1]
        const classes = legend.classes.filter(item => item.min >= min && item.max <= max)
        const colors = classes.map(item => item.color)
        return { min, max, label, colors,
            complete: classes[0]?.min === min && classes.at(-1)?.max === max,
            background: colors.length < 2 ? colors[0] : 'linear-gradient(90deg, ' + colors.map((color, i) =>
                color + ' ' + (100 * i / colors.length) + '% ' + (100 * (i + 1) / colors.length) + '%').join(', ') + ')' }
    })
    return groups.every(group => group.complete) ? groups : []
}

export function ndviMarker(value: number, bands: ReturnType<typeof ndviBands>) {
    const index = bands.findIndex(band => value >= band.min && (value < band.max || value === 1 && band.max === 1))
    if (index < 0) return null
    const { min, max } = bands[index]
    return (index + (value - min) / (max - min)) * 100 / bands.length
}
