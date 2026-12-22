import { categoryOrder, financeSummary, foodSource, type PoiCategory } from '@/place-analysis'
import { airHourLabel, airReadingLabel, nearestAirStation } from '@/utils/airObservation'
import { formatCircleFraction, formatMeanNdvi, formatObservationDate, satelliteReasonLabel } from '@/utils/satellite'
import type { AnalysisBlockState } from '@/composables/usePlaceAnalysis'
import type { AnalysisBlockKey, DiningResult } from '@/types/placeAnalysis'

const distanceFormat = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 1 })
export function comparisonDistanceLabel(metres: number) {
    return metres < 1 && metres > 0 ? '< 1\u00a0м' : metres < 1000 ? `${Math.round(metres)}\u00a0м` : `${distanceFormat.format(metres / 1000)}\u00a0км`
}

export interface PlaceComparisonSummary {
    poi: { foodSource: ReturnType<typeof foodSource>; dining?: DiningResult; finance: string | null; hasErrors: boolean; reasons: Partial<Record<PoiCategory, string>>; loading: boolean; text: string; counts: Partial<Record<PoiCategory, number | null>>; condition: string | null; version: string | null }
    satellite: { loading: boolean; text: string; value: number | null; date: string | null; dateMissing: boolean; coverage: string | null; version: string | null }
    air: { loading: boolean; text: string; value: number | null; stationId: string | null; station: string | null; distance: number | null; hour: string | null; version: string | null }
}
function phaseText(state: AnalysisBlockState, cancelled: boolean): string | null {
    if (cancelled) return 'Загрузка отменена'
    if (state.phase === 'loading') return 'Загрузка…'
    if (state.phase === 'error') {
        if (state.error?.code === 'ADDRESS_POINT_CHANGED') return state.error.message
        return ['SELECTION_EXPIRED', 'SNAPSHOT_EXPIRED'].includes(state.error?.code ?? '')
            ? 'Подтверждение устарело. Выберите место заново.' : 'Ошибка загрузки'
    }
    if (state.phase === 'unavailable') return 'Данные недоступны'
    return state.phase === 'idle' ? 'Данные ещё не загружены' : null
}
export function placeComparisonSummary(
    blocks: Record<AnalysisBlockKey, AnalysisBlockState>, radius: number, cancelled: readonly AnalysisBlockKey[] = [],
): PlaceComparisonSummary {
    const poi = blocks.poi.response?.blocks.poi
    const poiData = blocks.poi.response?.radius_m === radius && poi?.status === 'READY' ? poi.data : null
    const reasons: Partial<Record<PoiCategory, string>> = {}
    const source = foodSource(poi)
    let hasErrors = poi?.dining?.status === 'ERROR'
    for (const key of categoryOrder) {
        if (key === 'food' && source === 'Cafe_QGIS') continue
        if (poiData?.counts_by_category[key] !== null) continue
        const status = poi?.availability_by_category?.[key]?.status
        if (status === 'ERROR') {
            hasErrors = true
            reasons[key] = 'Ошибка расчёта'
        } else if (status === 'UNAVAILABLE') reasons[key] = 'Набор недоступен'
        else if (poi?.completeness?.by_category?.[key]?.status === 'PARTIAL') reasons[key] = 'Неполные данные'
        else reasons[key] = 'Нет полного покрытия'
    }
    const sat = blocks.satellite.response?.blocks.satellite
    const satData = blocks.satellite.phase === 'ready' && blocks.satellite.response?.radius_m === radius && sat?.status === 'READY' ? sat.data : null
    const selected = satData?.selected
    const air = blocks.air.response?.blocks.air
    const airData = blocks.air.phase === 'ready' && air?.status === 'READY' ? air.data : null
    const station = nearestAirStation(airData?.stations)
    const coverage = poi?.coverage?.status
    const versions = poiData?.dataset_by_category
    const ndvi = selected?.status === 'READY' ? selected.mean_ndvi : null
    return {
        poi: {
            foodSource: blocks.poi.response?.radius_m === radius ? source : null,
            dining: blocks.poi.response?.radius_m === radius ? poi?.dining : undefined,
            loading: blocks.poi.phase === 'loading',
            hasErrors, reasons,
            text: phaseText(blocks.poi, cancelled.includes('poi')) ?? (hasErrors ? 'Сбой части категорий' : ''),
            finance: financeSummary(poiData),
            counts: poiData && poi?.dining?.data ? { ...poiData.counts_by_category,
                food: poi.dining.data.coverage === 'COVERED' ? poi.dining.data.places.length : null,
            } : poiData?.counts_by_category ?? {},
            condition: !poiData ? null : coverage === 'PARTIAL' ? 'Частичное покрытие'
                : coverage !== 'COVERED' ? 'Покрытие не подтверждено' : null,
            version: versions ? JSON.stringify(categoryOrder.map(key => versions[key] ?? null)) : null,
        },
        satellite: {
            loading: blocks.satellite.phase === 'loading',
            value: ndvi,
            text: phaseText(blocks.satellite, cancelled.includes('satellite')) ?? (!selected ? 'Пересчитайте для текущего радиуса'
                : selected.status === 'READY' && selected.mean_ndvi !== null ? formatMeanNdvi(selected.mean_ndvi)
                : satelliteReasonLabel(selected.reason ?? selected.mean_ndvi_reason)),
            date: selected?.date ? formatObservationDate(selected.date) : null,
            dateMissing: selected?.reason === 'DATE_NOT_SELECTED',
            coverage: selected?.coverage ? formatCircleFraction(selected.coverage.usable_fraction) + ' пригодно' : null,
            version: satData && selected?.release_id && selected.manifest_sha256
                ? JSON.stringify([selected.release_id, selected.manifest_sha256, satData.method_version, satData.mask_version]) : null,
        },
        air: {
            loading: blocks.air.phase === 'loading',
            value: airData ? station?.latest?.value ?? null : null,
            text: phaseText(blocks.air, !airData && cancelled.includes('air')) ?? (!station ? airData?.stations.length ? 'Расстояния до станций неизвестны' : 'Станции не найдены в справочнике'
                : !station.latest ? 'Нет наблюдения' : airReadingLabel(station.latest)),
            stationId: station?.id ?? null,
            station: airData ? station?.name ?? null : null,
            distance: airData ? station?.distance_m ?? null : null,
            hour: airData && station?.latest ? airHourLabel(station.latest.observed_at_raw) : null,
            version: airData?.snapshot_version ?? null,
        },
    }
}
