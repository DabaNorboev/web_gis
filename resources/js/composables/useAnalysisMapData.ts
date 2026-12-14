import { computed, shallowRef, watch, type Ref } from 'vue'
import type { PlaceAnalysisResponse, SatelliteData, SatelliteRasterSource } from '@/types/placeAnalysis'
import type { usePlaceAnalysis } from './usePlaceAnalysis'

// Keep the last contour and catalog while the same place is being refreshed.
export function useAnalysisMapData(
    analysis: Pick<ReturnType<typeof usePlaceAnalysis>, 'map' | 'blocks'>,
    appliedRadius: Ref<number>, vegetationEnabled: Ref<boolean>, satelliteNeedsRadius: Ref<boolean>,
) {
    const displayedGeometry = shallowRef<PlaceAnalysisResponse | null>(null)
    const geometryStale = computed(() => !!displayedGeometry.value && (displayedGeometry.value.radius_m !== appliedRadius.value || !analysis.map.value))
    const lastSatelliteCatalog = shallowRef<{ data: SatelliteData; radius: number } | null>(null)
    const satelliteCatalog = computed(() => lastSatelliteCatalog.value?.data ?? null)
    const satelliteData = computed<SatelliteData | null>(() => {
        const block = analysis.blocks.satellite.response?.blocks.satellite
        return block?.status === 'READY' ? block.data : null
    })
    const satelliteSelected = computed(() => satelliteData.value?.selected ?? null)
    const satelliteStaleRadius = computed(() => {
        const response = analysis.blocks.satellite.response
        return response && response.radius_m !== appliedRadius.value ? response.radius_m : null
    })
    const satelliteLayers = computed<Partial<Record<'true-color' | 'ndvi', SatelliteRasterSource>> | null>(() =>
        vegetationEnabled.value && satelliteStaleRadius.value === null && !satelliteNeedsRadius.value
            && displayedGeometry.value?.radius_m === appliedRadius.value ? satelliteSelected.value?.layers ?? null : null)
    const satelliteCatalogData = computed(() => satelliteData.value ?? satelliteCatalog.value)
    const comparisonSatelliteCatalog = computed(() => !satelliteNeedsRadius.value && satelliteStaleRadius.value === null
        && lastSatelliteCatalog.value?.radius === appliedRadius.value ? lastSatelliteCatalog.value.data : null)
    const satelliteLegend = computed(() => satelliteCatalogData.value?.legend ?? null)
    watch(analysis.map, value => { if (value) displayedGeometry.value = value }, { flush: 'sync' })
    watch(satelliteData, value => {
        const response = analysis.blocks.satellite.response
        if (value && response) lastSatelliteCatalog.value = { data: value, radius: response.radius_m }
    }, { flush: 'sync' })
    watch(() => Object.values(analysis.blocks).some(block => block.error?.code === 'ADDRESS_POINT_CHANGED'), changed => {
        if (changed) clearPlace()
    }, { flush: 'sync' })

    function clearCatalog() {
        lastSatelliteCatalog.value = null
    }
    function clearPlace() {
        displayedGeometry.value = null
        clearCatalog()
    }

    return {
        displayedGeometry, geometryStale, satelliteCatalog, satelliteData, satelliteStaleRadius,
        satelliteLayers, comparisonSatelliteCatalog, satelliteLegend, clearPlace, clearCatalog,
    }
}
