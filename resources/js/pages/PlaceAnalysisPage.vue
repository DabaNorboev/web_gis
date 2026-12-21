<script setup lang="ts">
import { panelOptions } from '@/components/place-analysis/asyncPanel'
import PointConfirmationCard from '@/components/place-analysis/PointConfirmationCard.vue'
import { defineAsyncComponent, onMounted, ref, useTemplateRef } from 'vue'
import {
    ChevronDown, ChevronUp,
    Wind, PanelLeftClose, PanelLeftOpen, LocateFixed,
} from '@lucide/vue'
import UiIconButton from '@/components/ui/UiIconButton.vue'
import MapAlert from '@/components/place-analysis/MapAlert.vue'
import AnalysisTabs from '@/components/place-analysis/AnalysisTabs.vue'
import AnalysisStart from '@/components/place-analysis/AnalysisStart.vue'
import PlaceAnalysisMap from '@/components/place-analysis/PlaceAnalysisMap.vue'
import AnalysisProgress from '@/components/place-analysis/AnalysisProgress.vue'
import AnalysisHeader from '@/components/place-analysis/AnalysisHeader.vue'
import { useAirChartDock } from '@/composables/useAirChartDock'
import { useAirDockHeight } from '@/composables/useAirDockHeight'
import { useSidebarWidth } from '@/composables/useSidebarWidth'
import { useAnalysisSession } from '@/composables/useAnalysisSession'
import { useAnalysisLayers } from '@/composables/useAnalysisLayers'
import { useResultNavigation } from '@/composables/useResultNavigation'
import AnalysisDetails from '@/components/place-analysis/AnalysisDetails.vue'
import '../../css/place-analysis.css'
const MapLayersPanel = defineAsyncComponent({ ...panelOptions, loader: () => import('@/components/place-analysis/MapLayersPanel.vue') })
const PlaceAnalysisWind = defineAsyncComponent({ ...panelOptions, loader: () => import('@/components/place-analysis/PlaceAnalysisWind.vue') })
const PlaceAnalysisAir = defineAsyncComponent({ ...panelOptions, loader: () => import('@/components/place-analysis/PlaceAnalysisAir.vue') })

const { mapRef, analysis, primary, history, header, point, search, activeTab, sheet, sheetHidden, layout,
    vegetationEnabled, activatePlaceControl } = useAnalysisSession()
const { cancelledBlocks } = analysis
const { mobile, position: sheetPosition, dragHeight: sheetDragHeight } = sheet
const { hasSelection, requests, replacingSelection, hasFreePoint, analysisPlaceLabel, pointReference } = primary
const {
    checkingSelection, showSelectionProgress, selectionIssue,
    pickMode, moveMode, pendingPoint,
} = primary.draft
const { nextRadius, analysisLoading, authorizationBlocked, loadBlock, resumeAnalysis, airData, satelliteNeedsRadius } = requests
const { displayedGeometry, geometryStale } = requests.mapData
const { searchMode, localSearchRef } = search
const { mapDraft, enterPointMode, onMapPoint, onPointDrag, returnToCity, confirmPoint, cancelPoint } = point
const { placeMenuOpen, togglePlaceMenu, closeHeaderPopovers } = header
const {
    sidebarCollapsed, sidebarHidden, sidebarAction, skipToResults, openResults,
    sheetClosed, sheetLabels, sheetAction, sheetInset,
    mapBottomInset, collapseSheet,
} = layout

const layers = useAnalysisLayers(primary, analysis, history, activeTab, vegetationEnabled, {
    mobile, geocodingPreview: search.geocodingPreview, revealMobileMap: layout.revealMobileMap, showMapAndFocus: layout.showMapAndFocus,
    fitContext: () => mapRef.value?.camera.fitContext(),
    keepStationClearOfWind: () => mapRef.value?.camera.keepStationClearOfWind(),
})
const {
    mapFrame, objectOverlay, availableMapCategories, allMapCategoriesVisible, someMapCategoriesVisible, toggleMapCategory,
    wind, windEnabled, windMapVisible, showWind, highlightedStation, airOverlay, satelliteOverlay, satelliteOpacity,
    satelliteLabel, activeSatelliteLegend, ndviLegendVisible, showRadius, showServiceBoundary, layerOrder,
    availableLayerOrder, moveLayer, manual, checkedLayers, changeMapLayer,
} = layers
const { failedPoiCategories, hiddenMapCategories } = layers.pois
const {
    windStationLine, windArrow, mobileWindLabel, roseOpen, stationSide,
    currentWind, retryCurrentWind, windRose, retryWindRose,
} = wind
const { selectTab, openAnalysisTab, selectMarker, highlightMarker, selectPoi, selectStation, canReturnToArea,
    returnToArea, showStationOnMap, stationToShow, focusWindSummary } =
    useResultNavigation(primary, history, layers, search, sheet, activeTab, mapRef, openResults)

const { mapStations, historyStation, historyState, loadHistory, pickedHour, selectedHour, airRange, dailyAirState, loadDailyAir } = history
const { desktopChartDocked, chartTarget, toggleChartDock } = useAirChartDock(mobile, () => {
    sidebarCollapsed.value = false
    selectTab('air')
})
const workspace = ref<HTMLElement | null>(null)
const mapWorkspace = useTemplateRef<HTMLElement>('mapWorkspace')
const airDock = useAirDockHeight(mapWorkspace)
const { height: airDockHeight, min: airDockMin, max: airDockMax, dragging: airDockDragging } = airDock
const sidebar = useSidebarWidth(workspace, 'analysis')
const { enabled: sidebarResizable, width: sidebarWidth, bounds: sidebarBounds, style: sidebarStyle, dragging: sidebarDragging } = sidebar
onMounted(() => {
    document.title = 'Анализ места — PlaceLens'
})
</script>

<template>
    <div class="pa-page" @pointerdown="closeHeaderPopovers">
        <a class="pa-skip" href="#pa-panel" @click="skipToResults">К содержанию анализа</a>
        <AnalysisHeader :header="header" :search-in-panel="!mobile && !sidebarHidden" :draft="mapDraft"
            :selection="{ label: analysisPlaceLabel, selected: hasSelection, free: hasFreePoint, replacing: replacingSelection }"
            :primary="primary" :search="search" @point="onMapPoint" @activate="activatePlaceControl" @pick="enterPointMode" />

        <div ref="workspace" class="pa-body" :class="{ 'is-resizing': sidebarDragging, 'is-panel-collapsed': sidebarHidden }"
            :style="[sidebarStyle, { '--pa-map-inset': `${sheetInset}px` }]">
            <aside v-show="!sidebarHidden" id="pa-panel" ref="sheetPanel" class="pa-panel" aria-label="Панель анализа места" tabindex="-1"
                :data-position="sheetPosition" :class="{ 'is-picking': sheetHidden, 'is-dragging': sheetDragHeight !== null }" :inert="sheetHidden"
                :style="sheetDragHeight === null ? undefined : { '--pa-sheet-drag': `${sheetDragHeight}px` }"
                @keydown.esc="collapseSheet">
                <!-- The pointer handler can move the sheet before the browser synthesizes a click. -->
                <button ref="sheetHandle" class="pa-sheet-handle" type="button"
                    :aria-label="`${sheetAction}. Панель ${sheetLabels[sheetPosition]}`"
                    :aria-expanded="!sheetClosed" aria-controls="pa-sheet-content"
                    @pointerdown="sheet.pointerDown" @pointermove="sheet.pointerMove" @pointerup="sheet.pointerEnd" @pointercancel="sheet.pointerEnd"
                    @lostpointercapture="sheet.pointerEnd" @touchend.prevent
                    @click="$event.detail === 0 && sheet.cycle()" @keydown="sheet.keydown">
                    <span class="pa-sheet-handle__grip" aria-hidden="true" />
                    <span>
                        {{ sheetAction }}
                        <small v-if="sheetClosed && !hasSelection">Найдите адрес или коснитесь карты</small>
                    </span>
                    <component :is="sheetPosition === 'full' ? ChevronDown : ChevronUp" :size="15" aria-hidden="true" />
                </button>
                <div id="pa-sheet-content" class="pa-panel__content" :inert="sheetClosed">
                    <div id="pa-panel-search"></div>
                    <AnalysisTabs v-if="hasSelection" :active-tab="activeTab"
                        :blocks="analysis.blocks" :partial-poi="failedPoiCategories.length > 0" @select="selectTab" />

                    <AnalysisStart v-if="!hasSelection" :drafting="pickMode || !!pendingPoint"
                        @search="search.focusAddressSearch" @point="activatePlaceControl" />
                    <div v-else class="pa-panel__details">
                        <AnalysisProgress :replacing-selection="replacingSelection" :geometry-stale="geometryStale"
                            :map-radius="mapFrame.radius" :loading="analysisLoading" :cancelled="!!cancelledBlocks.length"
                            :can-resume="!authorizationBlocked && !!analysis.input.value"
                            @cancel="analysis.cancelLoading()" @resume="resumeAnalysis" />

                        <div ref="resultsPanel" :id="`pa-panel-${activeTab}`" class="pa-panel__scroll" role="tabpanel" :aria-labelledby="`pa-tab-${activeTab}`">
                            <div v-if="mobile" class="pa-sheet-place-actions">
                                <h1 class="pa-sheet-place" :aria-label="analysisPlaceLabel">
                                    <button ref="sheetPlaceButton" class="pa-outline" type="button" :aria-expanded="placeMenuOpen"
                                        :aria-label="`Действия для места: ${analysisPlaceLabel}`" aria-controls="pa-place-menu" @click="togglePlaceMenu(true)">
                                        <span>{{ analysisPlaceLabel }}</span><ChevronDown :size="15" aria-hidden="true" />
                                    </button>
                                </h1>
                            </div>
                            <PlaceAnalysisWind v-if="mobile && windEnabled" class="pa-wind--sheet"
                                :current="currentWind" :rose="windRose" :rose-open="roseOpen" :station-side="stationSide"
                                @toggle="roseOpen = !roseOpen" @retry-current="retryCurrentWind" @retry-rose="retryWindRose" />
                            <div v-if="!mobile" class="pa-result-heading">
                                <h1>{{ analysisPlaceLabel }}</h1>
                            </div>
                            <AnalysisDetails :active-tab="activeTab" :primary="primary" :analysis="analysis" :history="history"
                                :layers="layers" :desktop-chart-docked="desktopChartDocked"
                                :visible-poi-ids="mapRef?.mapReady ? mapRef.visiblePoiIds : null"
                                @open="openAnalysisTab" @poi="selectPoi" @station="selectStation">
                                <template #inline-history><div ref="inlineAirHistory"></div></template>
                            </AnalysisDetails>
                        </div>
                    </div>
                </div>
            </aside>

            <div v-if="sidebarResizable && !sidebarHidden" class="pa-divider" role="separator" tabindex="0"
                aria-label="Ширина панели анализа" aria-orientation="vertical" aria-controls="pa-panel"
                :aria-valuemin="sidebarBounds.min" :aria-valuemax="sidebarBounds.max" :aria-valuenow="sidebarWidth"
                :aria-valuetext="`${sidebarWidth} пикселей`"
                @pointerdown="sidebar.pointerDown" @pointermove="sidebar.pointerMove" @pointerup="sidebar.pointerEnd"
                @pointercancel="sidebar.pointerEnd" @lostpointercapture="sidebar.pointerEnd" @keydown="sidebar.keydown"></div>

            <div ref="mapWorkspace" class="pa-map-workspace" :class="{ 'is-resizing-dock': airDockDragging }">
            <section class="pa-map-shell" aria-label="Карта анализа">
                <button v-if="!mobile" type="button" class="pa-map-menu-toggle pa-sidebar-toggle"
                    :aria-label="sidebarAction" :title="sidebarAction" :aria-expanded="!sidebarHidden" aria-controls="pa-panel"
                    @click="sidebarCollapsed = !sidebarCollapsed">
                    <component :is="sidebarHidden ? PanelLeftOpen : PanelLeftClose" :size="18" aria-hidden="true" />
                </button>
                <PlaceAnalysisMap
                    ref="mapRef"
                    :objects="objectOverlay" :air="airOverlay" :satellite="satelliteOverlay"
                    :frame="mapFrame" :viewport="{ bottomInset: mapBottomInset, coveredBottom: sheetInset }"
                    :visibility="{ placePin: hasSelection && !moveMode, radius: showRadius, serviceBoundary: showServiceBoundary }"
                    :layer-order="layerOrder"
                    :address-preview="pickMode || moveMode || searchMode !== 'local' ? null : localSearchRef?.preview"
                    @open-wind="focusWindSummary"
                    :draft="mapDraft"
                    @select-point="onMapPoint"
                    @drag-point="onPointDrag"
                    @cancel-pick="cancelPoint" :highlighted-station="highlightedStation"
                    @select-marker="selectMarker" @highlight-marker="highlightMarker"
                    @retry-satellite="loadBlock('satellite')"
                >
                    <template #layers>
                        <MapLayersPanel :order="availableLayerOrder" :checked="checkedLayers" :manual="manual"
                            :radius="mapFrame.radius"
                            :categories="{ available: availableMapCategories, hidden: hiddenMapCategories, partial: someMapCategoriesVisible && !allMapCategoriesVisible }"
                            :satellite="{ label: satelliteLabel, needsRadius: satelliteNeedsRadius,
                                legendVisible: ndviLegendVisible, legend: activeSatelliteLegend }"
                            :air="{ active: activeTab === 'air', mapped: !!mapStations.length, hasStations: !!airData?.stations.length,
                                arrow: !!windArrow, line: !!windStationLine, area: !!displayedGeometry?.analysis_area }"
                            v-model:opacity="satelliteOpacity"
                            v-model:show-wind="showWind" v-model:show-service-boundary="showServiceBoundary"
                            @toggle="changeMapLayer" @move="moveLayer" @category="toggleMapCategory" />
                    </template>
                    <template v-if="pickMode || showSelectionProgress || selectionIssue" #selection>
                        <div v-if="pickMode || showSelectionProgress" class="pa-pick-hint" @keydown.esc.stop="cancelPoint">
                            <span role="status">{{ showSelectionProgress ? 'Проверяем, входит ли место в зону анализа…' : 'Укажите точку на карте' }}</span>
                            <button v-if="pickMode" class="pa-outline" type="button" @click="cancelPoint">Отмена</button>
                        </div>
                        <MapAlert v-if="selectionIssue === 'outside'" action="Вернуться к Красноярску" @action="returnToCity">
                            Точку для анализа можно выбрать только в пределах Красноярска.
                        </MapAlert>
                        <MapAlert v-else-if="selectionIssue === 'timeout'">Сервер не ответил вовремя. Выберите это место ещё раз.</MapAlert>
                        <MapAlert v-else-if="selectionIssue">Не удалось проверить границу Красноярска. Выберите это место ещё раз.</MapAlert>
                    </template>
                    <template #return-area>
                        <UiIconButton v-if="canReturnToArea" :icon="LocateFixed" :size="17"
                            label="К области анализа" title="К области анализа" @click="returnToArea" />
                    </template>
                    <template v-if="stationToShow" #station-action>
                        <button v-if="stationToShow" class="pa-outline" type="button" @click="showStationOnMap">{{ stationToShow.label }}</button>
                    </template>
                </PlaceAnalysisMap>

                <PlaceAnalysisWind v-if="!mobile && windMapVisible" ref="mapWindCard" class="pa-wind--map"
                    :current="currentWind" :rose="windRose" :rose-open="roseOpen" :station-side="stationSide"
                    @toggle="roseOpen = !roseOpen" @retry-current="retryCurrentWind" @retry-rose="retryWindRose" />
                <button v-if="mobile && windMapVisible && (sheetClosed || sheetPosition === 'half')"
                    type="button" class="pa-outline pa-wind-mobile" aria-controls="pa-wind-summary" @click="focusWindSummary">
                    <Wind :size="16" aria-hidden="true" /> {{ mobileWindLabel }}
                </button>

                <div v-if="moveMode" ref="moveHint" class="pa-move-hint" @keydown.esc.stop="cancelPoint">
                    <p role="status">Перетащите текущий маркер или нажмите Enter, чтобы выбрать центр карты. Анализ начнётся после проверки нового положения.</p>
                    <button class="pa-outline" type="button" @click="cancelPoint">Отмена</button>
                </div>
                <PointConfirmationCard v-if="pendingPoint" ref="pointCard" :style="mapRef?.draftCardPosition"
                    :pending-point="pendingPoint" :draft-analysis-radius="nextRadius" :checking-selection="checkingSelection"
                    :point-reference="pointReference"
                    @cancel="cancelPoint" @confirm="confirmPoint" />

                <div id="pa-search-attribution"></div>
            </section>
                <div v-show="desktopChartDocked && historyStation" class="pa-air-dock-panel"
                    :style="{ '--air-dock-height': `${airDockHeight}px` }">
                    <div class="pa-air-dock-divider" role="separator" tabindex="0"
                        aria-label="Высота панели графика" aria-orientation="horizontal" aria-controls="pa-air-dock"
                        :aria-valuemin="airDockMin" :aria-valuemax="airDockMax" :aria-valuenow="airDockHeight"
                        :aria-valuetext="`${airDockHeight} пикселей`"
                        @pointerdown="airDock.pointerDown" @pointermove="airDock.pointerMove" @pointerup="airDock.pointerEnd"
                        @pointercancel="airDock.pointerEnd" @lostpointercapture="airDock.pointerEnd" @keydown="airDock.keydown"></div>
                    <div id="pa-air-dock" ref="airDockContent" class="pa-air-dock"></div>
                </div>
            </div>
        </div>
        <Teleport v-if="historyStation && chartTarget" :to="chartTarget">
            <PlaceAnalysisAir v-model:range="airRange" :station="historyStation" :state="historyState" :daily-state="dailyAirState"
                :docked="desktopChartDocked" :mobile="mobile"
                :selected-hour="selectedHour" @hour="pickedHour = $event"
                @retry="loadHistory" @retry-daily="loadDailyAir" @toggle-dock="toggleChartDock" />
        </Teleport>
    </div>
</template>
