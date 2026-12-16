import { computed, ref, type Ref } from 'vue'
import type { AnalysisTab, SatelliteMode } from '@/place-analysis'
import { satelliteLayerLabel } from '@/utils/satellite'
import type { useAnalysisMapData } from './useAnalysisMapData'
import type { useComparisonGeometry } from './useComparisonGeometry'
import type { usePlaceComparison } from './usePlaceComparison'
import type { usePlaceComparisonView } from './usePlaceComparisonView'
import type { SatelliteOverlay } from './useMapSatellite'

export function useSatelliteDisplay(
    data: Pick<ReturnType<typeof useAnalysisMapData>, 'satelliteData' | 'satelliteLayers' | 'satelliteLegend'>,
    geometry: Pick<ReturnType<typeof useComparisonGeometry>, 'secondSatelliteLayers' | 'comparisonRasters' | 'availableComparisonRasters'>,
    comparison: Pick<ReturnType<typeof usePlaceComparison>, 'open' | 'satellite'>,
    view: Pick<ReturnType<typeof usePlaceComparisonView>, 'showingSecond' | 'comparisonNdviLayer'>,
    activeTab: Ref<AnalysisTab>, replacingSelection: Ref<boolean>, vegetationEnabled: Ref<boolean>,
) {
    const { satelliteData, satelliteLayers, satelliteLegend } = data
    const { secondSatelliteLayers, comparisonRasters, availableComparisonRasters } = geometry
    const { open: comparing, satellite: secondSatellite } = comparison
    const { showingSecond, comparisonNdviLayer } = view
    const showSatellite = ref(false)
    const satelliteMode = ref<SatelliteMode>('ndvi')
    const satelliteOpacityOverride = ref<number | null>(null)
    const satelliteOpacity = computed({
        get: () => satelliteOpacityOverride.value ?? (comparing.value || activeTab.value === 'satellite' ? 0.7 : 0.4),
        set: value => { satelliteOpacityOverride.value = value },
    })
    const satelliteScope = ref<'territory' | 'circle'>('circle')
    const mapSatelliteScope = computed(() => activeTab.value === 'satellite' && !replacingSelection.value
        ? satelliteScope.value : 'circle')
    const activeSatelliteData = computed(() => showingSecond.value ? secondSatellite.value : satelliteData.value)
    const activeSatelliteLegend = computed(() => showingSecond.value ? secondSatellite.value?.legend ?? null : satelliteLegend.value)
    const activeSatelliteLayers = computed(() => showingSecond.value ? secondSatelliteLayers.value : satelliteLayers.value)
    const previewAvailable = computed(() => !!activeSatelliteLayers.value?.[satelliteMode.value === 'ndvi' ? 'ndvi' : 'true-color'])
    const mapSatelliteMode = computed<SatelliteMode>(() => comparing.value ? 'ndvi' : satelliteMode.value)
    const satelliteLabel = computed(() => comparing.value
        ? 'NDVI в зонах анализа' : satelliteLayerLabel(mapSatelliteMode.value, activeSatelliteData.value))
    const ndviLegendVisible = computed(() => showSatellite.value && satelliteOpacity.value > 0
        && satelliteMode.value === 'ndvi' && !!activeSatelliteLayers.value?.ndvi && !!activeSatelliteLegend.value)
    const satelliteOverlay = computed<SatelliteOverlay>(() => ({
        comparisonRasters: comparisonRasters.value,
        visible: vegetationEnabled.value && (comparing.value ? comparisonNdviLayer.value : showSatellite.value),
        mode: mapSatelliteMode.value,
        scope: mapSatelliteScope.value,
        opacity: satelliteOpacity.value,
        layers: comparing.value || !showSatellite.value ? null : activeSatelliteLayers.value,
    }))
    const satelliteAvailable = computed(() => vegetationEnabled.value && (comparing.value
        ? availableComparisonRasters.value.length > 0
        : previewAvailable.value))

    function resetSatelliteDisplay() {
        showSatellite.value = false
        satelliteScope.value = 'circle'
    }

    function togglePreview() {
        if (showSatellite.value && satelliteOpacity.value > 0) {
            showSatellite.value = false
            return false
        }
        showSatellite.value = true
        if (satelliteOpacity.value === 0) satelliteOpacityOverride.value = null
        return true
    }

    return {
        satelliteOverlay, satelliteAvailable, satelliteLabel, previewAvailable, activeSatelliteLegend,
        ndviLegendVisible, showSatellite, satelliteMode, satelliteScope, satelliteOpacity, togglePreview, resetSatelliteDisplay,
    }
}
