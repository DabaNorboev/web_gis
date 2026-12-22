import { useMarkerHighlight } from './useMarkerHighlight'
import { computed, ref, watch, type Ref } from 'vue'
import { categoryOrder, defaultPoiCategories, foodSource, poiName, uniquePois, type PoiPreset, type AnalysisTab, type PoiCategory } from '@/place-analysis'
import type { AnalysisPoi, PlaceAnalysisResponse } from '@/types/placeAnalysis'

export function mapPoiItem(poi: AnalysisPoi) {
    return {
        id: poi.id, category: poi.category, name: poiName(poi), ...poi.point,
        distance_m: poi.distance_m, geometry: poi.geometry,
    }
}

export function poiMarkers(block: PlaceAnalysisResponse['blocks']['poi'], comparing: boolean) {
    const places = block?.dining?.data
    const items = block?.data?.items ?? []
    if (!places) return items.map(mapPoiItem)
    const markers = items.filter(p => p.category !== 'food').map(mapPoiItem)
    if (comparing) {
        for (const p of places.places) markers.push({
            id: `dining:${places.snapshot}:${p.id}`, category: 'food', name: p.name,
            lon: p.lon, lat: p.lat, distance_m: p.distance_m,
            geometry: { type: 'Point', coordinates: [p.lon, p.lat] },
        })
    }
    return markers
}

export function useAnalysisPois(realPoi: Ref<PlaceAnalysisResponse['blocks']['poi']>, activeTab: Ref<AnalysisTab>, comparing: Ref<boolean>, showObjects: Ref<boolean>) {
    const activeCategory = ref<PoiCategory | 'all'>('all')
    const poiCategoryStorageKey = 'placelens:poi-categories:v1'
    const enabledPoiCategories = ref<PoiCategory[]>([...defaultPoiCategories])
    try {
        const saved: unknown = JSON.parse(window.localStorage.getItem(poiCategoryStorageKey) ?? 'null')
        if (Array.isArray(saved) && saved.every(category => categoryOrder.includes(category))) {
            enabledPoiCategories.value = categoryOrder.filter(category => saved.includes(category))
        }
    } catch { /* The default remains available without browser storage. */ }
    watch(enabledPoiCategories, enabled => {
        try { window.localStorage.setItem(poiCategoryStorageKey, JSON.stringify(enabled)) } catch { /* Keep the choice in this page. */ }
    })
    function poiCategories(block: PlaceAnalysisResponse['blocks']['poi']) {
        return categoryOrder.filter(category => {
            if (category === 'food' && foodSource(block) === 'Cafe_QGIS') return false
            return ['grocery', 'pharmacy', 'park', 'official_stop'].includes(category) || block?.coverage?.by_category?.[category] !== undefined
        })
    }
    const availablePoiCategories = computed(() => poiCategories(realPoi.value))
    const failedPoiCategories = computed(() => realPoi.value?.status === 'READY'
        ? availablePoiCategories.value.filter(category => realPoi.value?.availability_by_category?.[category]?.status === 'ERROR')
        : [])

    const shownPoiCategories = computed(() => availablePoiCategories.value.filter(category => enabledPoiCategories.value.includes(category)))
    const selectedPoiId = ref<string | null>(null)
    const observations = computed(() => realPoi.value?.status === 'READY'
        ? realPoi.value.data.items.filter(poi => shownPoiCategories.value.includes(poi.category)
            && (activeCategory.value === 'all' || poi.category === activeCategory.value)) : [])
    const listedPois = computed(() => uniquePois(observations.value))
    const poiNumbers = computed(() => new Map(activeTab.value === 'objects'
        ? listedPois.value.map((poi, index) => [poi.id, index + 1]) : []))

    const hiddenCategories = ref<PoiCategory[]>([])
    const hiddenMapCategories = computed({
        get: () => comparing.value || showObjects.value ? hiddenCategories.value : [...categoryOrder],
        set: (hidden: PoiCategory[]) => {
            if (!comparing.value) showObjects.value = hidden.length < categoryOrder.length
            hiddenCategories.value = hidden
        },
    })
    const realMapPois = computed(() => poiMarkers(realPoi.value, comparing.value))
    const eligibleMapPois = computed(() => comparing.value
        ? realMapPois.value
        : realMapPois.value.filter(poi => enabledPoiCategories.value.includes(poi.category)))
    const mapPois = computed(() => {
        const visible = eligibleMapPois.value.filter(poi => !hiddenMapCategories.value.includes(poi.category))
        if (comparing.value) return visible
        return uniquePois(activeTab.value === 'objects' && activeCategory.value !== 'all'
            ? visible.filter(poi => poi.category === activeCategory.value) : visible)
    })

    watch(realMapPois, () => {
        selectedPoiId.value = null
        if (realPoi.value?.status === 'READY' && activeCategory.value !== 'all'
            && !shownPoiCategories.value.includes(activeCategory.value)) activeCategory.value = 'all'
    })
    const { highlighted: highlightedPoi, highlight: highlightPoi } = useMarkerHighlight([activeTab, listedPois, mapPois])

    function selectCategory(category: PoiCategory | 'all') {
        activeCategory.value = category
        selectedPoiId.value = null
    }

    function applyPreset(preset: PoiPreset) {
        const ready = availablePoiCategories.value.filter(key =>
            (realPoi.value?.availability_by_category?.[key]?.status ?? 'READY') === 'READY')
        enabledPoiCategories.value = preset === 'none' ? [] : preset === 'defaults' ? [...defaultPoiCategories]
            : categoryOrder.filter(key => ready.includes(key) || enabledPoiCategories.value.includes(key))
        selectCategory('all')
    }

    function togglePoiCategory(category: PoiCategory) {
        const enabled = enabledPoiCategories.value
        enabledPoiCategories.value = enabled.includes(category)
            ? enabled.filter(key => key !== category)
            : categoryOrder.filter(key => key === category || enabled.includes(key))
        activeCategory.value = 'all'
        if (!mapPois.value.some(poi => poi.id === selectedPoiId.value)) selectedPoiId.value = null
    }

    return {
        activeCategory, availablePoiCategories, failedPoiCategories, shownPoiCategories, selectedPoiId, highlightedPoi,
        observations, applyPreset, listedPois, poiNumbers, hiddenMapCategories, eligibleMapPois, mapPois, selectCategory, togglePoiCategory, highlightPoi,
    }
}
