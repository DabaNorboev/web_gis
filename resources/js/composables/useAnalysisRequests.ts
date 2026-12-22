import { computed, onScopeDispose, ref, shallowRef, watch, type Ref } from 'vue'
import { normalizeAnalysisRadius, type PlaceSelection } from '@/place-analysis'
import type { GeocodingSelection } from '@/types/geocoding'
import type { AnalysisBlockKey } from '@/types/placeAnalysis'
import { useAnalysisMapData } from './useAnalysisMapData'
import type { usePlaceAnalysis } from './usePlaceAnalysis'

// Request policy for the primary place. Each block's transport and epoch belong to usePlaceAnalysis.
export function useAnalysisRequests(analysis: ReturnType<typeof usePlaceAnalysis>, place: Ref<PlaceSelection>,
    hasSelection: Ref<boolean>, vegetationEnabled: Ref<boolean>) {
    const stationRadius = ref(5000)
    const pinnedStations = ref<string[]>([])
    function changeStations(radiusM: number, ids: string[]) {
        if (authorizationBlocked.value || radiusTimer.value !== undefined || !hasSelection.value) return
        if (!Number.isInteger(radiusM) || radiusM < 1000 || radiusM > 20000 || ids.length > 20) return
        stationRadius.value = radiusM
        pinnedStations.value = [...new Set(ids)]
        loadBlock('air')
    }
    const appliedRadius = ref(500)
    const radiusTimer = shallowRef<ReturnType<typeof setTimeout>>()
    function cancelRadiusChange() {
        clearTimeout(radiusTimer.value)
        radiusTimer.value = undefined
    }
    onScopeDispose(cancelRadiusChange)
    const radius = ref<number | string>(500)
    const nextRadius = computed(() => {
        if (radius.value === '') return appliedRadius.value
        return normalizeAnalysisRadius(Number(radius.value)) ?? appliedRadius.value
    })
    const realDate = ref('')
    let satelliteAwaitingConfirmation = false
    const satelliteNeedsRadius = ref(false)
    const geocodingSelection = shallowRef<GeocodingSelection | null>(null)
    const geocodingAuthorizationExpired = ref(false)
    const selectionError = computed(() => Object.values(analysis.blocks).find(b => ['SELECTION_EXPIRED', 'SNAPSHOT_EXPIRED'].includes(b.error?.code ?? ''))?.error?.code ?? null)
    const analysisLoading = computed(() => Object.values(analysis.blocks).some(block => block.phase === 'loading'))
    const airData = computed(() => {
        const block = analysis.blocks.air.response?.blocks.air
        return block?.status === 'READY' ? block.data : null
    })
    const authorizationBlocked = computed(() => geocodingAuthorizationExpired.value
        || !!geocodingSelection.value && !geocodingSelection.value.selection_token)
    const mapData = useAnalysisMapData(analysis, appliedRadius, vegetationEnabled, satelliteNeedsRadius)
    const canRepeat = computed(() => !!analysis.input.value && !authorizationBlocked.value && !selectionError.value
        && radiusTimer.value === undefined && !analysisLoading.value && !Object.values(analysis.blocks).some(block => block.retryBlocked || block.phase === 'stale'))

    function repeatAnalysis() {
        if (canRepeat.value) void analysis.loadAll()
    }

    function retireGeocodingSelection() {
        cancelRadiusChange()
        if (geocodingSelection.value) geocodingSelection.value = { ...geocodingSelection.value, selection_token: '' }
        analysis.retireSelection()
    }

    function clearGeocodingSelection() {
        geocodingSelection.value = null
        geocodingAuthorizationExpired.value = false
    }

    function syncInput() {
        const selection = geocodingSelection.value
        if (selection && !selection.selection_token) return
        if (!hasSelection.value) {
            analysis.setInput(null)
            return
        }
        const { id, lon, lat } = place.value
        const options = { stations: { radius_m: stationRadius.value, selected_ids: [...pinnedStations.value] },
            radius_m: appliedRadius.value, ...(realDate.value ? { date: realDate.value } : {}) }
        analysis.setInput(selection ? {
            ...options, analysis_version: 2, expected_place: selection.place,
            place: { kind: 'address', selection_token: selection.selection_token },
        } : {
            ...options, place: id ? { kind: 'address', address_id: id } : { kind: 'point', lon, lat },
        })
    }

    function start() {
        if (authorizationBlocked.value) return false
        cancelRadiusChange()
        radius.value = nextRadius.value
        appliedRadius.value = nextRadius.value
        satelliteNeedsRadius.value = false
        syncInput()
        void analysis.loadAll()
        return true
    }

    function applyRadius() {
        if (!hasSelection.value || nextRadius.value === appliedRadius.value || authorizationBlocked.value) return false
        appliedRadius.value = nextRadius.value
        cancelRadiusChange()
        realDate.value = ''
        syncInput()
        satelliteNeedsRadius.value = vegetationEnabled.value
        radiusTimer.value = setTimeout(() => {
            radiusTimer.value = undefined
            if (!hasSelection.value || authorizationBlocked.value) return
            loadBlock('poi')
            loadBlock('air')
            if (vegetationEnabled.value) loadBlock('satellite')
        }, 350)
        return true
    }

    // Renewal keeps completed blocks for the same selection. A draft belongs to the preview only.
    function acceptAuthorization(value: GeocodingSelection, hasDraft: boolean) {
        const renewed = geocodingSelection.value?.selection_id === value.selection_id
        geocodingAuthorizationExpired.value = false
        geocodingSelection.value = value
        if (!renewed) return { renewed, radiusChanged: false }

        const retry = (['poi', 'satellite', 'air'] as const).filter(key =>
            analysis.blocks[key].phase === 'loading' || analysis.blocks[key].error?.code === 'SELECTION_EXPIRED'
            || key === 'satellite' && satelliteAwaitingConfirmation)
        satelliteAwaitingConfirmation = false
        const radiusChanged = !hasDraft && applyRadius()
        if (!radiusChanged) syncInput()
        for (const key of retry) {
            if (radiusChanged || key === 'satellite' && satelliteNeedsRadius.value) continue
            loadBlock(key)
        }
        return { renewed, radiusChanged }
    }

    function resetPlace(keepSharedDate = false) {
        cancelRadiusChange()
        satelliteAwaitingConfirmation = false
        mapData.clearPlace()
        if (!keepSharedDate) realDate.value = ''
    }

    function setSatelliteEnabled(enabled: boolean) {
        vegetationEnabled.value = enabled
        analysis.setSatelliteEnabled(enabled)
        satelliteNeedsRadius.value = false
        satelliteAwaitingConfirmation = enabled && authorizationBlocked.value
        if (enabled) loadBlock('satellite')
        else {
            mapData.clearCatalog()
            realDate.value = ''
            syncInput()
        }
    }

    function loadBlock(key: AnalysisBlockKey) {
        if (authorizationBlocked.value || radiusTimer.value !== undefined) return
        syncInput()
        const preserveResponse = key === 'air' ? !!airData.value
            : key === 'satellite' && mapData.satelliteStaleRadius.value !== null
        void analysis.load(key, { preserveResponse })
    }
    function resumeAnalysis() {
        for (const key of analysis.cancelledBlocks.value) loadBlock(key)
    }
    function chooseSatelliteDate(value: string) {
        if (value !== '' && !/^\d{4}-\d{2}-\d{2}$/.test(value)) return
        if (satelliteNeedsRadius.value || mapData.satelliteStaleRadius.value !== null) return
        if (!vegetationEnabled.value || authorizationBlocked.value) return
        if (realDate.value === value) return
        realDate.value = value
        syncInput()
        if (analysis.input.value) void analysis.load('satellite')
    }

    watch(() => analysis.blocks.satellite.phase, phase => {
        if (phase === 'ready' || phase === 'error' || phase === 'unavailable') {
            satelliteNeedsRadius.value = false
        }
    })

    return {
        stationRadius, pinnedStations, changeStations, radius, nextRadius, appliedRadius, realDate, satelliteNeedsRadius, mapData, airData, analysisLoading,
        geocodingSelection, geocodingAuthorizationExpired, selectionError, authorizationBlocked,
        acceptAuthorization, retireGeocodingSelection, clearGeocodingSelection, start, resetPlace, applyRadius,
        setSatelliteEnabled, loadBlock, resumeAnalysis, chooseSatelliteDate, canRepeat, repeatAnalysis,
    }
}
