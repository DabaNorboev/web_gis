import { onBeforeUnmount, watch } from 'vue'
import { Marker, type Map as MapLibreMap, type FilterSpecification, type GeoJSONSource } from 'maplibre-gl'
import type { Feature, Polygon, MultiPolygon, LineString } from 'geojson'
import type { AnalysisPoint } from '@/types/placeAnalysis'
import type { ComparisonZones } from '@/api/placeAnalysis'
import { comparisonDistanceLabel } from '@/utils/placeComparisonSummary'

export type ComparisonMapPoint = AnalysisPoint & {
    letter: string
    area?: Polygon | null
    bounds?: [number, number, number, number] | null
}

export interface ComparisonOverlay {
    points: readonly ComparisonMapPoint[]
    zones: ComparisonZones | null
}

export function markerElement(className: string, label: string): HTMLDivElement {
    const element = document.createElement('div')
    element.className = className
    element.title = label
    element.setAttribute('aria-label', label)
    return element
}

export function comparisonColor(letter?: string) {
    return letter === 'Б' ? '#594b8d' : '#25626b'
}

export function addComparisonLayers(instance: MapLibreMap) {
    const patternSize = 10
    const pixels = new Uint8Array(patternSize * patternSize * 4)
    for (let y = 0; y < patternSize; y++) {
        for (let x = 0; x < patternSize; x++) {
            if ((x + y) % patternSize === 0) pixels.set([62, 78, 93, 84], (y * patternSize + x) * 4)
        }
    }
    instance.addImage('pa-comparison-hatching', { width: patternSize, height: patternSize, data: pixels })
    instance.addSource('pa-comparison', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } })
    instance.addLayer({ id: 'pa-comparison-fill', type: 'fill', source: 'pa-comparison',
        filter: ['==', ['get', 'role'], 'zone'], paint: { 'fill-color': ['get', 'color'], 'fill-opacity': .04 } })
    instance.addLayer({ id: 'pa-comparison-hatch', type: 'fill', source: 'pa-comparison',
        filter: ['==', ['get', 'role'], 'intersection'], paint: { 'fill-pattern': 'pa-comparison-hatching' } })
    instance.addLayer({ id: 'pa-comparison-outline', type: 'line', source: 'pa-comparison',
        filter: ['==', ['get', 'role'], 'distance'],
        paint: { 'line-color': ['get', 'color'], 'line-width': 2, 'line-dasharray': [2, 2] } })
    const firstZone: FilterSpecification = ['==', ['get', 'letter'], 'А']
    instance.addLayer({ id: 'pa-comparison-a-casing', type: 'line', source: 'pa-comparison', filter: firstZone,
        paint: { 'line-color': '#fff', 'line-width': 6 } })
    instance.addLayer({ id: 'pa-comparison-a-outline', type: 'line', source: 'pa-comparison', filter: firstZone,
        paint: { 'line-color': ['get', 'color'], 'line-width': 3 } })
    const secondZone: FilterSpecification = ['==', ['get', 'letter'], 'Б']
    // Both B layers use 6 px dashes and gaps so the solid A stroke can show through on shared edges.
    instance.addLayer({ id: 'pa-comparison-b-casing', type: 'line', source: 'pa-comparison', filter: secondZone,
        paint: { 'line-color': '#fff', 'line-width': 6, 'line-dasharray': [1, 1] } })
    instance.addLayer({ id: 'pa-comparison-b-outline', type: 'line', source: 'pa-comparison', filter: secondZone,
        paint: { 'line-color': '#483476', 'line-width': 3, 'line-dasharray': [2, 2] } })
}

export function useMapComparison(getMap: () => MapLibreMap | null,
    props: { comparison: ComparisonOverlay | null; showRadius: boolean }) {
    const comparisonMarkers: Marker[] = []

    function clearComparisonMarkers() {
        for (const marker of comparisonMarkers) marker.remove()
        comparisonMarkers.length = 0
    }

    function syncComparisonMap() {
        const instance = getMap()
        if (!instance) return
        const zones = props.comparison?.zones
        clearComparisonMarkers()
        const points = props.comparison?.points ?? []
        const [a, b] = points
        const features: Feature<Polygon | MultiPolygon | LineString>[] = []
        const together = a && b
        const same = together && a.lon === b.lon && a.lat === b.lat
        for (const point of points) {
            const second = point.letter === 'Б'
            if (props.showRadius && point.area) {
                features.push({ type: 'Feature', properties: { role: 'zone', letter: point.letter, color: comparisonColor(point.letter) }, geometry: point.area })
            }
            const element = markerElement(`pa-comparison-badge${second ? ' is-b' : ''}`, `Место ${point.letter}`)
            element.textContent = point.letter
            comparisonMarkers.push(new Marker({ element }).setLngLat([point.lon, point.lat]).addTo(instance))
        }
        if (together) {
            if (props.showRadius && zones?.intersection) {
                features.push({ type: 'Feature', properties: { role: 'intersection' }, geometry: zones.intersection })
            }
            if (!same) features.push({ type: 'Feature', properties: { role: 'distance', color: '#596c70' },
                geometry: { type: 'LineString', coordinates: [[a.lon, a.lat], [b.lon, b.lat]] } })
            if (zones) {
                const label = markerElement('pa-comparison-map-label', 'Расстояние по прямой между А и Б')
                label.textContent = comparisonDistanceLabel(zones.distance_m)
                comparisonMarkers.push(new Marker({ element: label })
                    .setLngLat([(a.lon + b.lon) / 2, (a.lat + b.lat) / 2]).addTo(instance))
            }
        }
        const source = instance.getSource('pa-comparison') as GeoJSONSource | undefined
        source?.setData({ type: 'FeatureCollection', features })
        spaceComparisonMarkers()
    }

    function spaceComparisonMarkers() {
        const map = getMap()
        const [a, b, label] = comparisonMarkers
        if (!map || !a || !b) return
        const first = map.project(a.getLngLat())
        const second = map.project(b.getLngLat())
        const offset = Math.hypot(first.x - second.x, first.y - second.y) < 54 ? (first.x <= second.x ? -17 : 17) : 0
        a.setOffset([offset, 0])
        b.setOffset([-offset, 0])
        label?.setOffset([0, offset ? -31 - Math.abs(first.y - second.y) / 2 : 0])
    }

    watch([() => props.comparison, () => props.showRadius], syncComparisonMap)
    onBeforeUnmount(clearComparisonMarkers)
    return { syncComparisonMap, spaceComparisonMarkers }
}
