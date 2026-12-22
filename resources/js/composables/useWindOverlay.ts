import { computed, useTemplateRef, watch, type Ref } from 'vue'
import type { StationLink } from '@/api/weather'
import type { AnalysisPoint } from '@/place-analysis'
import { windReading } from '@/utils/wind'
import { useMapWind } from './useMapWind'

export function useWindOverlay(windEnabled: Ref<boolean>, windMapVisible: Ref<boolean>, center: Ref<AnalysisPoint>,
    selectedStation: () => AnalysisPoint | null, keepStationClear: () => void, currentEnabled: Ref<boolean>) {
    const windStationLine = computed<StationLink | null>(previous => {
        const station = selectedStation()
        if (!windMapVisible.value || !station) return null
        const { lon, lat } = center.value
        if (previous && previous.place.lon === lon && previous.place.lat === lat
            && previous.station.lon === station.lon && previous.station.lat === station.lat) return previous
        return { place: { lon, lat }, station: { lon: station.lon, lat: station.lat } }
    })
    const { roseOpen, current, rose, stationSide } = useMapWind(windEnabled, windStationLine, currentEnabled)
    const { state: currentWind, retry: retryCurrentWind } = current
    const { state: windRose, retry: retryWindRose } = rose
    const windArrow = computed(() => {
        if (!windMapVisible.value || currentWind.value.phase !== 'ready') return null
        const { reference, wind_direction_deg: direction } = currentWind.value.data
        return direction === null ? null : { reference, direction, label: windReading(currentWind.value.data) }
    })
    const mobileWindLabel = computed(() => currentWind.value.phase === 'ready' && currentWind.value.data.wind_speed_m_s !== null
        ? `Ветер · ${windReading(currentWind.value.data)}` : 'Ветер')

    const mapWindCard = useTemplateRef<{ $el: HTMLElement }>('mapWindCard')
    watch(mapWindCard, (card, _previous, cleanup) => {
        if (!card) return
        const observer = new ResizeObserver(keepStationClear)
        observer.observe(card.$el)
        cleanup(() => observer.disconnect())
    }, { flush: 'post' })

    return {
        windStationLine, windArrow, mobileWindLabel, roseOpen, stationSide,
        currentWind, retryCurrentWind, windRose, retryWindRose,
    }
}
