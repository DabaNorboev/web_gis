<script setup lang="ts">
import { defineAsyncComponent, ref, watch } from 'vue'
import type { AnalysisTab } from '@/place-analysis'
import type { useAnalysisLayers } from '@/composables/useAnalysisLayers'
import type { useAnalysisAirHistory } from '@/composables/useAnalysisAirHistory'
import type { usePlaceAnalysis } from '@/composables/usePlaceAnalysis'
import type { usePrimarySelection } from '@/composables/usePrimarySelection'
import type { AnalysisBlockKey } from '@/types/placeAnalysis'
import { panelOptions } from '@/components/place-analysis/asyncPanel'
import PlaceNdviLegend from '@/components/place-analysis/PlaceNdviLegend.vue'

const PoiResults = defineAsyncComponent({ ...panelOptions, loader: () => import('@/components/place-analysis/PoiResults.vue') })
const AirHourPanel = defineAsyncComponent({ ...panelOptions, loader: () => import('@/components/place-analysis/AirHourPanel.vue') })
const AirStationList = defineAsyncComponent({ ...panelOptions, loader: () => import('@/components/place-analysis/AirStationList.vue') })
const PlaceAnalysisGuide = defineAsyncComponent({ ...panelOptions, loader: () => import('@/components/place-analysis/PlaceAnalysisGuide.vue') })
const SatelliteControls = defineAsyncComponent({ ...panelOptions, loader: () => import('@/components/place-analysis/SatelliteControls.vue') })
const PlaceAnalysisResults = defineAsyncComponent({ ...panelOptions, loader: () => import('@/components/place-analysis/PlaceAnalysisResults.vue') })

const props = defineProps<{
    activeTab: AnalysisTab
    primary: ReturnType<typeof usePrimarySelection>
    analysis: ReturnType<typeof usePlaceAnalysis>
    history: ReturnType<typeof useAnalysisAirHistory>
    layers: ReturnType<typeof useAnalysisLayers>
    desktopChartDocked: boolean
    visiblePoiIds: readonly string[] | null
}>()
const emit = defineEmits<{ open: [AnalysisBlockKey]; poi: [string]; station: [string] }>()
const { requests, place, replacingSelection } = props.primary
const { canRepeat, repeatAnalysis } = requests
const { cancelledBlocks } = props.analysis
const {
    stationRadius, pinnedStations, changeStations, appliedRadius, realDate, satelliteNeedsRadius, airData,
    geocodingAuthorizationExpired, authorizationBlocked, loadBlock, chooseSatelliteDate,
} = requests
const { satelliteCatalog, satelliteStaleRadius, satelliteLayers } = requests.mapData
const { selectedStationId, historyStation, pickedHour, chartOnly, explicitHour, defaultHour, selectedHour,
    hourState, loadHour, hourRows } = props.history
const {
    highlightedStation, highlightStation, currentObservation, selectedBands, satelliteMode, satelliteOpacity,
    previewAvailable, activeSatelliteLegend, ndviLegendVisible, showSatellite, changeSatelliteMode, toggleSatellitePreview,
} = props.layers
const {
    activeCategory, failedPoiCategories, shownPoiCategories, selectedPoiId, highlightedPoi,
    observations, listedPois, mapPois, selectCategory, highlightPoi,
} = props.layers.pois

const invalidStationRadius = ref(false)
watch([() => props.activeTab, place], () => { invalidStationRadius.value = false })

function applyStationRadius(event: Event) {
    const field = event.target as HTMLInputElement
    invalidStationRadius.value = !field.validity.valid
    if (invalidStationRadius.value) return
    if (field.valueAsNumber !== stationRadius.value) changeStations(field.valueAsNumber, pinnedStations.value)
    field.value = String(stationRadius.value)
}

function toggleStation(id: string) {
    const ids = pinnedStations.value
    changeStations(stationRadius.value, ids.includes(id) ? ids.filter(value => value !== id) : [...ids, id])
}
</script>

<template>
    <button v-if="activeTab === 'overview' && !replacingSelection" class="pa-outline"
        type="button" :disabled="!canRepeat" @click="repeatAnalysis">Повторить анализ</button>
    <PlaceAnalysisGuide v-if="activeTab !== 'overview'" :key="activeTab" :topic="activeTab" :coverage="currentObservation?.coverage" />
    <PlaceAnalysisResults :tab="activeTab" :blocks="analysis.blocks" :cancelled-blocks="cancelledBlocks"
        :categories="{ failed: failedPoiCategories, enabled: shownPoiCategories }"
        :applied-radius="appliedRadius" :can-load="!!analysis.input.value"
        :satellite-stale-radius="satelliteStaleRadius"
        :satellite-needs-radius="satelliteNeedsRadius" :can-load-satellite="!geocodingAuthorizationExpired" :satellite-catalog="satelliteCatalog"
        @load="loadBlock" @open="emit('open', $event)">
        <template #objects="{ poi, refreshing }">
            <PoiResults :poi="poi" :refreshing="refreshing"
                :category="activeCategory" :enabled-categories="shownPoiCategories"
                :poi-list="{ items: listedPois, observations, selectedPoi: selectedPoiId, highlightedPoi, mappedPois: mapPois,
                    inViewPoiIds: visiblePoiIds }"
                @poi="emit('poi', $event)" @highlight-poi="highlightPoi" @category="selectCategory" />
        </template>
        <template #station-search>
            <label class="pa-air-heading">Радиус поиска станций, м
                <input class="pa-outline" type="number" min="1000" max="20000" step="1" required
                    :aria-invalid="invalidStationRadius" :aria-describedby="invalidStationRadius ? 'pa-station-radius-error' : undefined"
                    :defaultValue="stationRadius" :disabled="authorizationBlocked || analysis.blocks.air.phase === 'stale'"
                    @change="applyStationRadius" @keydown.enter.prevent="applyStationRadius">
            </label>
            <p v-if="invalidStationRadius" id="pa-station-radius-error" class="pa-note" role="alert">Введите целое число от 1000 до 20 000 м.</p>
            <p v-if="airData?.missing_selected_ids.length" class="pa-note">Часть выбранных станций отсутствует в выпуске.</p>
            <button v-if="pinnedStations.length" type="button" class="pa-outline" @click="changeStations(stationRadius, [])">
                Снять выбор станций ({{ pinnedStations.length }})
            </button>
        </template>
        <template #air-history="{ stations, nearestStation, expanded, setExpanded }">
            <AirHourPanel :air-hour="selectedHour"
                :chart-only="chartOnly" :explicit-hour="explicitHour" :default-air-hour="defaultHour" :hour-phase="hourState.phase"
                @clear-air-hour="pickedHour = null" @retry-hour="loadHour" />
            <AirStationList :stations="stations" :nearest-station="nearestStation"
                :expanded="expanded" @update:expanded="setExpanded"
                :highlighted-station="highlightedStation" @highlight="highlightStation"
                :selected-station="selectedStationId" :air-hour-rows="hourRows"
                @pin="toggleStation" @station="emit('station', $event)" />
            <p v-if="expanded && historyStation && !desktopChartDocked" class="pa-note" data-history-station>
                График станции «{{ historyStation.name }}»
            </p>
            <slot name="inline-history" />
        </template>
        <template #satellite-controls="{ catalog, disabled }">
            <SatelliteControls :catalog="catalog" :disabled="disabled" v-model:opacity="satelliteOpacity"
                :date="realDate" :satellite-mode="satelliteMode" :ndvi-available="!!satelliteLayers?.ndvi" :preview-available="previewAvailable"
                :preview-visible="showSatellite && satelliteOpacity > 0" @preview="toggleSatellitePreview"
                @date="chooseSatelliteDate" @satellite-mode="changeSatelliteMode" />
        </template>
        <template #satellite-legend>
            <section v-if="ndviLegendVisible && activeSatelliteLegend" class="pa-legend" aria-label="Цвета NDVI на карте">
                <h3 class="pa-legend__title">Цвета NDVI на карте</h3>
                <PlaceNdviLegend v-model:bands="selectedBands" :observation="currentObservation" :legend="activeSatelliteLegend" class="pa-ndvi-legend--compact" />
            </section>
        </template>
    </PlaceAnalysisResults>
</template>
