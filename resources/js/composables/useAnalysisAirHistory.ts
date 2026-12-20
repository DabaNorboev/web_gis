import { computed, ref, shallowRef, watch, type Ref } from 'vue'
import { fetchAirDailyHistory, fetchAirSnapshotHour, fetchAirStationHistory } from '@/api/placeAnalysis'
import type { AirData, AirRange, AnalysisPoint } from '@/types/placeAnalysis'
import { useAirSnapshotRequest, type AirSnapshotState } from '@/composables/useAirSnapshotRequest'
import { airStationMarkers, nearestAirStation } from '@/utils/airObservation'

export function useAnalysisAirHistory(
    airData: Ref<AirData | null>, summaryLoading: () => boolean, refreshSummary: () => void,
) {
    const selectedStationId = ref<string | null>(null)
    const stationContext = shallowRef<AnalysisPoint | null>(null)
    const nearestMappedStation = computed(() => nearestAirStation(airData.value?.stations))
    const mapStations = computed(() => airStationMarkers(airData.value?.stations))
    const historyStation = computed(() => airData.value?.stations.find(station => station.group !== 'outside' && station.id === selectedStationId.value) ?? null)
    const airSnapshotVersion = computed(() => airData.value?.snapshot_version ?? null)
    const { state: historyState, load: loadHistory } = useAirSnapshotRequest(
        airSnapshotVersion,
        computed(() => historyStation.value?.id ?? null),
        (snapshot_version, station_id, signal) => fetchAirStationHistory({ snapshot_version, station_id }, signal),
    )
    const airRange = ref<AirRange>('recent')
    const monthly = computed(() => airRange.value === 'month')
    const { state: monthState, load: loadMonth } = useAirSnapshotRequest(
        airSnapshotVersion,
        computed(() => monthly.value ? historyStation.value?.id ?? null : null),
        (snapshot_version, station_id, signal) => fetchAirStationHistory({
            snapshot_version, station_id, archiveEnd: airData.value!.window_raw.end_exclusive.slice(0, 10) + ' 00:00:00',
        }, signal),
    )
    const activeHistory = computed(() => monthly.value ? monthState.value : historyState.value)
    const pickedHour = ref<string | null>(null)
    const explicitHour = computed(() => {
        const window = airData.value?.window_raw
        const hour = pickedHour.value
        return window && hour && hour >= window.begin_inclusive && hour < window.end_exclusive ? hour : null
    })
    const defaultHour = computed(() => airData.value?.last_numeric_observed_at_raw)
    const chartOnly = computed(() => {
        if (!monthly.value || !pickedHour.value || explicitHour.value || monthState.value.phase !== 'ready') return false
        const archive = monthState.value.data
        return archive.snapshot_version === airSnapshotVersion.value && archive.station_id === historyStation.value?.id
            && pickedHour.value >= archive.window_raw.begin_inclusive && pickedHour.value < archive.window_raw.end_exclusive
    })
    const selectedHour = computed(() => chartOnly.value ? pickedHour.value : explicitHour.value ?? defaultHour.value ?? null)
    const mapHour = computed(() => chartOnly.value ? null : selectedHour.value)
    watch([monthly, historyStation, airSnapshotVersion], () => {
        if (!explicitHour.value && !chartOnly.value) pickedHour.value = null
    })
    const { state: hourState, load: loadHour } = useAirSnapshotRequest(
        airSnapshotVersion,
        mapHour,
        (snapshot_version, observed_at_raw, signal) => fetchAirSnapshotHour({
            snapshot_version, observed_at_raw, station_ids: airData.value?.stations.map(station => station.id) ?? [],
        }, signal),
    )
    const hourRows = computed(() => {
        const state = hourState.value
        return state.phase === 'ready' && state.data.snapshot_version === airSnapshotVersion.value
            && state.data.observed_at_raw === mapHour.value
            ? new Map(state.data.rows.map(row => [row.station_id, row]))
            : null
    })

    const { state: dailyAirState, load: loadDailyAir } = useAirSnapshotRequest(
        airSnapshotVersion,
        computed(() => airRange.value === 'daily' ? historyStation.value?.id ?? null : null),
        (snapshot_version, station_id, signal) => fetchAirDailyHistory({ snapshot_version, station_id }, signal),
    )

    // A version change restarts all active GETs. Keep one retry budget until they settle.
    let recovering = false
    watch([historyState, monthState, dailyAirState, hourState], states => {
        if (states.some(state => state.phase === 'snapshot-changed')) {
            if (recovering) return
            recovering = true
            if (!summaryLoading()) refreshSummary()
        } else if (states.every(state => state.phase !== 'loading')) {
            recovering = false
        }
    }, { flush: 'post' })

    watch(airData, data => {
        if (!data) {
            recovering = false
            return
        }
        if (!explicitHour.value && !chartOnly.value) pickedHour.value = null
        const station = historyStation.value
        if (!station) selectedStationId.value = null
        const point = stationContext.value
        if (station?.crs !== 'EPSG:4326') stationContext.value = null
        else if (point && (point.lon !== station.lon || point.lat !== station.lat)) {
            stationContext.value = { lon: station.lon, lat: station.lat }
        }
    }, { flush: 'sync' })

    function displayState<T>(state: Ref<AirSnapshotState<T>>) {
        return computed<AirSnapshotState<T>>(() => state.value.phase === 'snapshot-changed' && summaryLoading()
            ? { phase: 'loading' } : state.value)
    }

    return {
        selectedStationId, stationContext, nearestMappedStation, mapStations, historyStation,
        pickedHour, explicitHour, defaultHour, selectedHour, hourRows, airRange,
        chartOnly, historyState: displayState(activeHistory), hourState: displayState(hourState), dailyAirState: displayState(dailyAirState),
        loadHistory: () => monthly.value ? loadMonth() : loadHistory(), loadHour, loadDailyAir,
    }
}
