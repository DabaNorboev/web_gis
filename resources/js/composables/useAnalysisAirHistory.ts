import { computed, ref, shallowRef, watch, type Ref } from 'vue'
import { fetchAirDailyHistory, fetchAirSnapshotHour, fetchAirStationHistory } from '@/api/placeAnalysis'
import type { AirData, AnalysisPoint } from '@/types/placeAnalysis'
import { useAirSnapshotRequest } from '@/composables/useAirSnapshotRequest'

export function useAnalysisAirHistory(airData: Ref<AirData | null>) {
    const selectedStationId = ref<string | null>(null)
    const stationContext = shallowRef<AnalysisPoint | null>(null)
    const nearestMappedStation = computed(() => airData.value?.stations
        .filter(station => station.crs === 'EPSG:4326' && station.distance_m !== null)
        .sort((a, b) => (a.distance_m ?? Infinity) - (b.distance_m ?? Infinity))[0])
    const mapStations = computed(() => airData.value?.stations.flatMap(station =>
        station.crs === 'EPSG:4326' ? [{ id: station.id, name: station.name, lon: station.lon, lat: station.lat }] : [],
    ) ?? [])
    const historyStation = computed(() => airData.value?.stations.find(station => station.id === selectedStationId.value) ?? null)
    const airSnapshotVersion = computed(() => airData.value?.snapshot_version ?? null)
    const { state: historyState, load: loadHistory } = useAirSnapshotRequest(
        airSnapshotVersion,
        computed(() => historyStation.value?.id ?? null),
        (snapshot_version, station_id, signal) => fetchAirStationHistory({ snapshot_version, station_id }, signal),
    )
    const pickedHour = ref<string | null>(null)
    const explicitHour = computed(() => {
        const window = airData.value?.window_raw
        const hour = pickedHour.value
        return window && hour && hour >= window.begin_inclusive && hour < window.end_exclusive ? hour : null
    })
    const defaultHour = computed(() => airData.value?.last_numeric_observed_at_raw ?? null)
    const selectedHour = computed(() => explicitHour.value ?? defaultHour.value)
    const { state: hourState, load: loadHour } = useAirSnapshotRequest(
        airSnapshotVersion,
        selectedHour,
        (snapshot_version, observed_at_raw, signal) => fetchAirSnapshotHour({
            snapshot_version, observed_at_raw, station_ids: airData.value?.stations.map(station => station.id) ?? [],
        }, signal),
    )
    const hourRows = computed(() => {
        const state = hourState.value
        return state.phase === 'ready' && state.data.snapshot_version === airSnapshotVersion.value
            && state.data.observed_at_raw === selectedHour.value
            ? new Map(state.data.rows.map(row => [row.station_id, row]))
            : null
    })

    const airRange = ref<'recent' | 'archive' | 'daily'>('recent')
    const { state: dailyAirState, load: loadDailyAir } = useAirSnapshotRequest(
        airSnapshotVersion,
        computed(() => airRange.value === 'daily' ? historyStation.value?.id ?? null : null),
        (snapshot_version, station_id, signal) => fetchAirDailyHistory({ snapshot_version, station_id }, signal),
    )

    watch(airData, data => {
        if (data && !explicitHour.value) pickedHour.value = null
        if (data && !historyStation.value) {
            selectedStationId.value = null
            stationContext.value = null
        }
    }, { flush: 'sync' })

    return {
        selectedStationId, stationContext, nearestMappedStation, mapStations, historyStation, historyState, loadHistory,
        pickedHour, explicitHour, defaultHour, selectedHour, hourState, loadHour, hourRows, airRange, dailyAirState, loadDailyAir,
    }
}
