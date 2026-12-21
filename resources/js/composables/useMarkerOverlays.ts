import { computed, type Ref } from 'vue'
import { categoryOrder, type AnalysisTab, type PoiCategory } from '@/place-analysis'
import type { useAnalysisPois } from './useAnalysisPois'
import type { useAnalysisAirHistory } from './useAnalysisAirHistory'
import type { useWindOverlay } from './useWindOverlay'
import type { PoiOverlay } from './useMapPois'
import type { AirOverlay } from './useMapAir'


export function useObjectOverlay(
    pois: Pick<ReturnType<typeof useAnalysisPois>, 'mapPois' | 'eligibleMapPois' | 'hiddenMapCategories' |
        'activeCategory' | 'selectedPoiId' | 'highlightedPoi' | 'poiNumbers'>,
    activeTab: Ref<AnalysisTab>,
) {
    const { mapPois, eligibleMapPois, hiddenMapCategories, activeCategory, selectedPoiId, highlightedPoi, poiNumbers } = pois
    const mapCategoryFilter = computed<PoiCategory | null>(() => activeTab.value === 'objects' && activeCategory.value !== 'all' ? activeCategory.value : null)

    const availableMapCategories = computed(() => {
        const filter = mapCategoryFilter.value
        const items = eligibleMapPois.value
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
    const objectOverlay = computed<PoiOverlay>(() => ({
        pois: mapPois.value,
        showObjects: someMapCategoriesVisible.value,
        categoryFilter: mapCategoryFilter.value,
        selectedPoi: selectedPoiId.value,
        highlightedPoi: highlightedPoi.value,
        poiNumbers: poiNumbers.value,
    }))
    return {
        objectOverlay, availableMapCategories, allMapCategoriesVisible, someMapCategoriesVisible,
        toggleMapCategory, setMapCategories,
    }
}

export function useAirOverlay(
    history: Pick<ReturnType<typeof useAnalysisAirHistory>, 'mapStations' | 'selectedStationId' | 'stationContext' | 'hourRows'>,
    wind: Pick<ReturnType<typeof useWindOverlay>, 'windArrow' | 'windStationLine'>,
    showStations: Ref<boolean>,
) {
    const { mapStations, selectedStationId, stationContext, hourRows } = history
    const { windArrow, windStationLine } = wind
    return computed<AirOverlay>(() => ({
        stations: mapStations.value,
        showStations: showStations.value,
        selectedStation: selectedStationId.value,
        stationContext: stationContext.value,
        airHourRows: hourRows.value,
        windArrow: windArrow.value,
        windStationLine: windStationLine.value,
    }))
}
