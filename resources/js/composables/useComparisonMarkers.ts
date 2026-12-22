import { computed, type Ref } from 'vue'
import type { AirData, AnalysisPoint, PoiCategory } from '@/types/placeAnalysis'
import type { PlaceComparisonSummary } from '@/utils/placeComparisonSummary'
import type { usePlaceComparison } from '@/composables/usePlaceComparison'
import type { usePlaceComparisonView } from '@/composables/usePlaceComparisonView'
import { differentFoodSources } from '@/place-analysis'
import { withDining } from '@/utils/dining'
import { mapPoiItem } from '@/composables/useAnalysisPois'
import { airStationMarkers } from '@/utils/airObservation'

type MarkerInputs = {
    mapPois: Ref<ReturnType<typeof mapPoiItem>[]>
    hiddenMapCategories: Ref<PoiCategory[]>
    mapStations: Ref<(AnalysisPoint & { id: string; name: string })[]>
    airData: Ref<AirData | null>
    firstSummary: Ref<PlaceComparisonSummary>
    secondSummary: Ref<PlaceComparisonSummary | null>
}

export function useComparisonMarkers(
    inputs: MarkerInputs,
    comparison: Pick<ReturnType<typeof usePlaceComparison>, 'state' | 'air'>,
    view: ReturnType<typeof usePlaceComparisonView>,
) {
    const { mapPois, hiddenMapCategories, mapStations, airData, firstSummary, secondSummary } = inputs
    const { comparisonBoth, showingSecond, comparisonLetter, comparisonStation, comparisonAirLayer } = view
    const secondPoiBlock = computed(() => comparison.state.blocks.poi.response?.blocks.poi)
    const secondMapPois = computed(() => withDining(secondPoiBlock.value)?.data?.items.map(mapPoiItem) ?? [])
    const secondMapStations = computed(() => airStationMarkers(comparison.air.value?.stations))
    const secondReadings = computed(() => new Map(comparison.air.value?.stations.flatMap(station =>
        station.latest ? [[station.id, station.latest] as const] : []) ?? []))
    const comparisonPois = computed(() => {
        const markers = new Map<string, ReturnType<typeof mapPoiItem> & { comparisonSides: string[] }>()
        const hideFood = comparisonBoth.value && differentFoodSources(firstSummary.value.poi, secondSummary.value?.poi)
        const sides = [
            { side: 'a' as const, visible: comparisonBoth.value || !showingSecond.value, items: mapPois.value },
            { side: 'b' as const, visible: comparisonBoth.value || showingSecond.value,
                items: secondMapPois.value.filter(poi => !hiddenMapCategories.value.includes(poi.category)) },
        ]
        for (const { side, visible, items } of sides) {
            if (!visible) continue
            for (const poi of items) {
                if (hideFood && poi.category === 'food') continue
                if (view.comparisonCategory?.value && view.comparisonCategory.value !== poi.category) continue
                const letter = comparisonLetter(side)
                const existing = markers.get(poi.id)
                if (existing) {
                    if (!existing.comparisonSides.includes(letter)) existing.comparisonSides.push(letter)
                }
                else markers.set(poi.id, { ...poi, comparisonSides: [letter] })
            }
        }
        return [...markers.values()]
    })
    const comparisonMapStations = computed(() => comparisonBoth.value
        ? [...new Map([...secondMapStations.value, ...mapStations.value].map(station => [station.id, station])).values()]
        : showingSecond.value ? secondMapStations.value : mapStations.value)
    const comparisonStationIds = computed(() => {
        if (!comparisonAirLayer.value) return []
        return [comparisonStation.value, !showingSecond.value ? firstSummary.value.air.stationId : null,
            comparisonBoth.value || showingSecond.value ? secondSummary.value?.air.stationId : null]
            .filter((id): id is string => !!id)
    })
    const comparisonStationContext = computed(() => {
        for (const id of comparisonStationIds.value) {
            const station = comparisonMapStations.value.find(item => item.id === id)
            if (station) return station
        }
        return null
    })
    const comparisonReadings = computed(() => {
        if (showingSecond.value) return secondReadings.value
        if (comparisonBoth.value && airData.value?.snapshot_version !== comparison.air.value?.snapshot_version) return null
        return new Map([...(comparisonBoth.value ? secondReadings.value : []), ...(airData.value?.stations.flatMap(station =>
            station.latest ? [[station.id, station.latest] as const] : []) ?? [])])
    })

    return {
        secondMapPois, comparisonPois, comparisonMapStations, comparisonStationIds,
        comparisonStationContext, comparisonReadings,
    }
}
