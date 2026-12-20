import { useMarkerHighlight } from './useMarkerHighlight'
import { computed, ref, watch, type Ref } from 'vue'
import { defaultPoiCategories, poiName, uniquePois, type AnalysisTab, type PoiCategory } from '@/place-analysis'
import type { AnalysisPoi, PlaceAnalysisResponse } from '@/types/placeAnalysis'

export function mapPoiItem(poi: AnalysisPoi) {
    return {
        id: poi.id, category: poi.category, name: poiName(poi), ...poi.point,
        distance_m: poi.distance_m, geometry: poi.geometry,
    }
}

export function useAnalysisPois(realPoi: Ref<PlaceAnalysisResponse['blocks']['poi']>, activeTab: Ref<AnalysisTab>, comparing: Ref<boolean>, showObjects: Ref<boolean>) {
    const activeCategory = ref<PoiCategory | 'all'>('all')
    const shownPoiCategories = defaultPoiCategories
    const failedPoiCategories = computed(() => realPoi.value?.status === 'READY'
        ? shownPoiCategories.filter(category => realPoi.value?.availability_by_category?.[category]?.status === 'ERROR')
        : [])

    const selectedPoiId = ref<string | null>(null)
    const observations = computed(() => realPoi.value?.status === 'READY'
        ? realPoi.value.data.items.filter(poi => shownPoiCategories.includes(poi.category)
            && (activeCategory.value === 'all' || poi.category === activeCategory.value)) : [])
    const listedPois = computed(() => uniquePois(observations.value))
    const poiNumbers = computed(() => new Map(activeTab.value === 'objects'
        ? listedPois.value.map((poi, index) => [poi.id, index + 1]) : []))

    const hiddenCategories = ref<PoiCategory[]>([])
    const hiddenMapCategories = computed({
        get: () => comparing.value || showObjects.value ? hiddenCategories.value : [...shownPoiCategories],
        set: (hidden: PoiCategory[]) => {
            if (!comparing.value) showObjects.value = shownPoiCategories.some(key => !hidden.includes(key))
            hiddenCategories.value = hidden
        },
    })
    const eligibleMapPois = computed(() => realPoi.value?.status === 'READY'
        ? realPoi.value.data.items.filter(poi => shownPoiCategories.includes(poi.category)).map(mapPoiItem) : [])
    const mapPois = computed(() => {
        const visible = eligibleMapPois.value.filter(poi => !hiddenMapCategories.value.includes(poi.category))
        if (comparing.value) return visible
        return uniquePois(activeTab.value === 'objects' && activeCategory.value !== 'all'
            ? visible.filter(poi => poi.category === activeCategory.value) : visible)
    })

    watch(eligibleMapPois, () => {
        selectedPoiId.value = null
        if (realPoi.value?.status === 'READY' && activeCategory.value !== 'all'
            && !shownPoiCategories.includes(activeCategory.value)) activeCategory.value = 'all'
    })
    const { highlighted: highlightedPoi, highlight: highlightPoi } = useMarkerHighlight([activeTab, listedPois, mapPois])

    function selectCategory(category: PoiCategory | 'all') {
        activeCategory.value = category
        selectedPoiId.value = null
    }

    return {
        activeCategory, failedPoiCategories, shownPoiCategories, selectedPoiId, highlightedPoi,
        observations, listedPois, poiNumbers, hiddenMapCategories, eligibleMapPois, mapPois, selectCategory, highlightPoi,
    }
}
