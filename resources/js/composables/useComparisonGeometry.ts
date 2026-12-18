import { computed, type Ref } from 'vue'
import type { ComparisonZone } from '@/api/placeAnalysis'
import type { AnalysisPoint, PlaceAnalysisResponse, SatelliteRasterSource } from '@/types/placeAnalysis'
import type { usePlaceComparison } from '@/composables/usePlaceComparison'
import type { usePlaceComparisonView } from '@/composables/usePlaceComparisonView'
import { useComparisonZones } from '@/composables/useComparisonZones'

type FirstGeometry = {
    map: Ref<PlaceAnalysisResponse | null>
    displayedGeometry: Ref<PlaceAnalysisResponse | null>
    stale: Ref<boolean>
    point: Ref<AnalysisPoint>
    radius: Ref<number>
    layers: Ref<{ ndvi?: SatelliteRasterSource } | null>
}

export function useComparisonGeometry(
    first: FirstGeometry,
    comparison: ReturnType<typeof usePlaceComparison>,
    view: ReturnType<typeof usePlaceComparisonView>,
) {
    const { open: comparing, second: secondPlace, satellite: secondSatellite } = comparison
    const { comparisonMap: secondMap, input: secondInput } = comparison.state
    const { pickingSecond, comparisonBoth, comparisonLetter, showingSecond, comparisonNdviLayer } = view
    // Only the primary view retains its previous contour during a refresh.
    // The pair and its overlays below must still use current responses.
    const firstCenter = computed(() => first.displayedGeometry.value?.place.point ?? first.point.value)
    const firstRadius = computed(() => first.displayedGeometry.value?.radius_m ?? first.radius.value)
    const secondCenter = computed(() => secondPlace.value ? secondMap.value?.place.point ?? secondPlace.value.point : null)
    const mapFrame = computed(() => {
        const second = showingSecond.value ? secondCenter.value : null
        const geometry = second ? secondMap.value : first.displayedGeometry.value
        return {
            center: second ?? firstCenter.value,
            area: geometry?.analysis_area ?? null,
            bounds: geometry?.analysis_bounds ?? null,
            radius: second ? secondInput.value?.radius_m ?? firstRadius.value : firstRadius.value,
            stale: second ? !geometry : first.stale.value,
        }
    })
    const secondSatelliteLayers = computed(() => secondMap.value?.radius_m === secondInput.value?.radius_m
        && comparison.state.blocks.satellite.response?.radius_m === secondInput.value?.radius_m
        ? secondSatellite.value?.selected.layers ?? null : null)
    const comparisonPoints = computed(() => comparing.value && !pickingSecond.value ? [
        { ...(first.map.value?.place.point ?? first.point.value), letter: comparisonLetter('a'),
            area: first.map.value?.analysis_area, bounds: first.map.value?.analysis_bounds },
        ...(secondCenter.value ? [{
            ...secondCenter.value, letter: comparisonLetter('b'),
            area: secondMap.value?.analysis_area, bounds: secondMap.value?.analysis_bounds,
        }] : []),
    ] : [])
    const comparisonMapPoints = computed(() => comparisonBoth.value ? comparisonPoints.value
        : comparisonPoints.value.filter(point => point.letter === comparisonLetter(showingSecond.value ? 'b' : 'a')))
    const sameComparisonPoint = computed(() => {
        const [a, b] = comparisonPoints.value
        return !!a && !!b && a.lon === b.lon && a.lat === b.lat
    })
    const zonePair = computed<{ a: ComparisonZone; b: ComparisonZone } | null>(previous => {
        const a = first.map.value
        const b = secondMap.value
        if (!comparing.value || !a || !b || a.radius_m !== first.radius.value || b.radius_m !== secondInput.value?.radius_m) return null
        const pair = { a: { ...a.place.point, radius_m: a.radius_m }, b: { ...b.place.point, radius_m: b.radius_m } }
        return previous && (['a', 'b'] as const).every(side => pair[side].lon === previous[side].lon && pair[side].lat === previous[side].lat
            && pair[side].radius_m === previous[side].radius_m) ? previous : pair
    })
    const { result: comparisonZones, phase: comparisonZonePhase, retry: retryComparisonZones } = useComparisonZones(zonePair)
    const comparisonOverlay = computed(() => comparing.value
        ? { points: comparisonMapPoints.value, zones: comparisonZones.value } : null)
    const availableComparisonRasters = computed(() => comparisonMapPoints.value.flatMap(point => {
        const isFirst = point.letter === comparisonLetter('a')
        const raster = (isFirst ? first.layers.value : secondSatelliteLayers.value)?.ndvi
        return raster && point.area ? [{ letter: point.letter, area: point.area, raster }] : []
    }))
    const comparisonRasters = computed(() => comparisonNdviLayer.value ? availableComparisonRasters.value : [])

    return {
        firstCenter, mapFrame, comparisonOverlay, sameComparisonPoint, secondSatelliteLayers,
        comparisonZones, comparisonZonePhase, retryComparisonZones, availableComparisonRasters, comparisonRasters,
    }
}
