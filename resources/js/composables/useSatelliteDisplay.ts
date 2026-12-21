import { computed, ref, type Ref } from 'vue'
import type { AnalysisTab, SatelliteMode } from '@/place-analysis'
import { satelliteLayerLabel } from '@/utils/satellite'
import type { useAnalysisMapData } from './useAnalysisMapData'
import type { SatelliteOverlay } from './useMapSatellite'

export function useSatelliteDisplay(
    data: Pick<ReturnType<typeof useAnalysisMapData>, 'satelliteData' | 'satelliteLayers' | 'satelliteLegend'>,
    activeTab: Ref<AnalysisTab>, replacingSelection: Ref<boolean>, vegetationEnabled: Ref<boolean>, showSatellite: Ref<boolean>,
) {
    const { satelliteData, satelliteLayers, satelliteLegend } = data
    const satelliteMode = ref<SatelliteMode>('snapshot')
    const satelliteOpacityOverride = ref<number | null>(null)
    const satelliteOpacity = computed({
        get: () => satelliteOpacityOverride.value ?? (activeTab.value === 'satellite' ? 0.7 : 0.4),
        set: value => { satelliteOpacityOverride.value = value },
    })
    const satelliteScope = ref<'territory' | 'circle'>('circle')
    const mapSatelliteScope = computed(() => activeTab.value === 'satellite' && !replacingSelection.value
        ? satelliteScope.value : 'circle')
    const previewAvailable = computed(() => !!satelliteLayers.value?.[satelliteMode.value === 'ndvi' ? 'ndvi' : 'true-color'])
    const satelliteLabel = computed(() => satelliteLayerLabel(satelliteMode.value, satelliteData.value))
    const ndviLegendVisible = computed(() => showSatellite.value && satelliteOpacity.value > 0
        && satelliteMode.value === 'ndvi' && !!satelliteLayers.value?.ndvi && !!satelliteLegend.value)
    const satelliteOverlay = computed<SatelliteOverlay>(() => ({
        visible: vegetationEnabled.value && showSatellite.value,
        mode: satelliteMode.value,
        scope: mapSatelliteScope.value,
        opacity: satelliteOpacity.value,
        layers: !showSatellite.value ? null : satelliteLayers.value,
    }))
    const satelliteAvailable = computed(() => vegetationEnabled.value && previewAvailable.value)

    function resetSatelliteDisplay() {
        satelliteMode.value = 'snapshot'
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
        satelliteOverlay, satelliteAvailable, satelliteLabel, previewAvailable, activeSatelliteLegend: satelliteLegend,
        ndviLegendVisible, satelliteMode, satelliteScope, satelliteOpacity, togglePreview, resetSatelliteDisplay,
    }
}
