import { categoryMeta, categoryOrder } from '@/place-analysis'
import { airHourLabel, airReadingLabel } from '@/utils/airObservation'
import { formatCircleFraction, formatMeanNdvi, formatObservationDate, satelliteReasonLabel } from '@/utils/satellite'
import type { AnalysisBlockState } from '@/composables/usePlaceAnalysis'
import type { AnalysisBlockKey, AnalysisStation } from '@/types/placeAnalysis'

export interface PlaceComparisonSummary {
    poi: { text: string; categories: { label: string; value: string }[]; condition: string | null; version: string | null }
    satellite: { text: string; date: string | null; coverage: string | null; version: string | null }
    air: { text: string; station: string | null; hour: string | null; version: string | null }
}
function phaseText(state: AnalysisBlockState): string | null {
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
    blocks: Record<AnalysisBlockKey, AnalysisBlockState>, radius: number, station: AnalysisStation | null,
): PlaceComparisonSummary {
    const poi = blocks.poi.response?.blocks.poi
    const poiData = blocks.poi.phase === 'ready' && blocks.poi.response?.radius_m === radius && poi?.status === 'READY' ? poi.data : null
    const sat = blocks.satellite.response?.blocks.satellite
    const satData = blocks.satellite.phase === 'ready' && blocks.satellite.response?.radius_m === radius && sat?.status === 'READY' ? sat.data : null
    const selected = satData?.selected
    const air = blocks.air.response?.blocks.air
    const airData = blocks.air.phase === 'ready' && air?.status === 'READY' ? air.data : null
    const coverage = poi?.coverage?.status
    const completeness = poi?.completeness?.status
    const versions = poiData?.dataset_by_category
    return {
        poi: {
            text: phaseText(blocks.poi) ?? (poiData?.count == null ? 'Общее число неизвестно' : `Всего: ${poiData.count}`),
            categories: poiData ? categoryOrder.filter(key => key in poiData.counts_by_category).map(key => ({
                label: categoryMeta[key].label,
                value: poiData.counts_by_category[key]?.toString() ?? 'Нет данных',
            })) : [],
            condition: !poiData ? null : coverage === 'PARTIAL' ? 'Частичное покрытие'
                : coverage !== 'COVERED' ? 'Покрытие не подтверждено'
                : completeness !== 'COMPLETE' ? 'Полнота объектов не подтверждена' : 'Покрытие подтверждено',
            version: versions ? JSON.stringify(categoryOrder.map(key => versions[key] ?? null)) : null,
        },
        satellite: {
            text: phaseText(blocks.satellite) ?? (!selected ? 'Пересчитайте для текущего радиуса'
                : selected.status === 'READY' && selected.mean_ndvi !== null ? formatMeanNdvi(selected.mean_ndvi)
                : satelliteReasonLabel(selected.reason ?? selected.mean_ndvi_reason)),
            date: selected?.date ? formatObservationDate(selected.date) : null,
            coverage: selected?.coverage ? formatCircleFraction(selected.coverage.usable_fraction) + ' пригодно' : null,
            version: satData && selected?.release_id ? `${selected.release_id}:${satData.method_version}:${satData.mask_version}` : null,
        },
        air: {
            text: phaseText(blocks.air) ?? (!station ? 'Нет выбранной станции'
                : !station.latest ? 'Нет наблюдения' : station.latest.value === null ? airReadingLabel(station.latest)
                : `${airReadingLabel(station.latest)} мкг/м³`),
            station: airData ? station?.name ?? null : null,
            hour: airData && station?.latest ? airHourLabel(station.latest.observed_at_raw) : null,
            version: airData?.snapshot_version ?? null,
        },
    }
}
export function placeComparisonDifferences(a: PlaceComparisonSummary, b: PlaceComparisonSummary, radiusA: number, radiusB: number) {
    return [
        radiusA !== radiusB && 'Радиусы различаются.',
        a.poi.version && b.poi.version && a.poi.version !== b.poi.version && 'Выпуски объектов различаются.',
        a.satellite.date && b.satellite.date && a.satellite.date !== b.satellite.date && 'Даты снимков различаются.',
        a.satellite.version && b.satellite.version && a.satellite.version !== b.satellite.version && 'Выпуски или методы NDVI различаются.',
        a.air.version && b.air.version && a.air.version !== b.air.version && 'Архивы станций различаются.',
        a.air.hour && b.air.hour && a.air.hour !== b.air.hour && 'Часы наблюдения различаются.',
    ].filter((line): line is string => typeof line === 'string' && line.length > 0)
}
