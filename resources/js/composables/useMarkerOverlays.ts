import { computed, type Ref } from 'vue'
import { categoryOrder, type AnalysisTab, type PoiCategory } from '@/place-analysis'
import type { useAnalysisPois } from './useAnalysisPois'
import type { useAnalysisAirHistory } from './useAnalysisAirHistory'
import type { useComparisonMarkers } from './useComparisonMarkers'
import type { usePlaceComparisonView } from './usePlaceComparisonView'
import type { useWindOverlay } from './useWindOverlay'
import type { PoiOverlay } from './useMapPois'
import type { AirOverlay } from './useMapAir'

type View = ReturnType<typeof usePlaceComparisonView>

export function useObjectOverlay(
    pois: Pick<ReturnType<typeof useAnalysisPois>, 'mapPois' | 'eligibleMapPois' | 'hiddenMapCategories' |
        'activeCategory' | 'selectedPoiId' | 'highlightedPoi' | 'poiNumbers'>,
    markers: Pick<ReturnType<typeof useComparisonMarkers>, 'secondMapPois' | 'comparisonPois'>,
    view: Pick<View, 'comparisonCategory' | 'comparisonPoiLayer' | 'comparisonBoth' | 'showingSecond' | 'secondPoi' | 'secondHighlight'>,
    activeTab: Ref<AnalysisTab>, comparing: Ref<boolean>, groupPois: Ref<boolean>,
) {
    const { mapPois, eligibleMapPois, hiddenMapCategories, activeCategory, selectedPoiId, highlightedPoi, poiNumbers } = pois
    const { secondMapPois, comparisonPois } = markers
    const { comparisonCategory, comparisonPoiLayer, comparisonBoth, showingSecond, secondPoi, secondHighlight } = view
    const noPoiNumbers = new Map<string, number>()
    const mapCategoryFilter = computed<PoiCategory | null>(() => activeTab.value === 'objects' && activeCategory.value !== 'all' ? activeCategory.value : null)

    const availableMapCategories = computed(() => {
        const filter = comparing.value ? comparisonCategory.value : mapCategoryFilter.value
        const items = comparisonBoth.value ? [...eligibleMapPois.value, ...secondMapPois.value]
            : showingSecond.value ? secondMapPois.value : eligibleMapPois.value
        const present = new Set(items.map(item => item.category))
        return categoryOrder.filter(category => present.has(category) && (!filter || filter === category))
    })
    const visibleMapCategories = computed(() => availableMapCategories.value.filter(category => !hiddenMapCategories.value.includes(category)))
    const allMapCategoriesVisible = computed(() => visibleMapCategories.value.length === availableMapCategories.value.length)
    const someMapCategoriesVisible = computed(() => visibleMapCategories.value.length > 0)

    function toggleMapCategory(category: PoiCategory) {
        hiddenMapCategories.value = hiddenMapCategories.value.includes(category)
            ? hiddenMapCategories.value.filter(item => item !== category) : [...hiddenMapCategories.value, category]
    }
    function setMapCategories(visible: boolean) {
        hiddenMapCategories.value = visible ? [] : [...categoryOrder]
    }
    function focusComparisonCategory(category: PoiCategory) {
        comparisonCategory.value = comparisonCategory.value === category ? null : category
        if (comparisonCategory.value) hiddenMapCategories.value = hiddenMapCategories.value.filter(item => item !== category)
    }
    const objectOverlay = computed<PoiOverlay>(() => ({
        groupPois: groupPois.value,
        pois: comparing.value ? comparisonPois.value : mapPois.value,
        showObjects: (!comparing.value || comparisonPoiLayer.value) && someMapCategoriesVisible.value,
        categoryFilter: comparing.value ? (comparisonPoiLayer.value ? comparisonCategory.value : null) : mapCategoryFilter.value,
        selectedPoi: comparing.value ? secondPoi.value : selectedPoiId.value,
        highlightedPoi: comparing.value ? secondHighlight.value : highlightedPoi.value,
        poiNumbers: comparing.value ? noPoiNumbers : poiNumbers.value,
    }))
    return {
        objectOverlay, availableMapCategories, allMapCategoriesVisible, someMapCategoriesVisible,
        toggleMapCategory, setMapCategories, focusComparisonCategory,
    }
}

export function useAirOverlay(
    history: Pick<ReturnType<typeof useAnalysisAirHistory>, 'mapStations' | 'selectedStationId' | 'stationContext' | 'hourRows'>,
    markers: Pick<ReturnType<typeof useComparisonMarkers>, 'comparisonMapStations' | 'comparisonStationIds' |
        'comparisonStationContext' | 'comparisonReadings'>,
    view: Pick<View, 'comparisonAirLayer' | 'showingSecond' | 'comparisonBoth'>,
    wind: Pick<ReturnType<typeof useWindOverlay>, 'windArrow' | 'windStationLine'>,
    showStations: Ref<boolean>, comparing: Ref<boolean>,
) {
    const { mapStations, selectedStationId, stationContext, hourRows } = history
    const { comparisonMapStations, comparisonStationIds, comparisonStationContext, comparisonReadings } = markers
    const { comparisonAirLayer, showingSecond, comparisonBoth } = view
    const { windArrow, windStationLine } = wind
    return computed<AirOverlay>(() => ({
        stations: comparing.value ? comparisonMapStations.value : mapStations.value,
        showStations: comparing.value ? comparisonAirLayer.value : showStations.value,
        selectedStation: comparing.value ? null : selectedStationId.value,
        stationContext: comparing.value ? comparisonStationContext.value : stationContext.value,
        comparisonStationIds: comparisonStationIds.value,
        airHourRows: comparing.value ? comparisonReadings.value : hourRows.value,
        windArrow: windArrow.value,
        windStationLine: showingSecond.value || comparisonBoth.value ? null : windStationLine.value,
    }))
}
