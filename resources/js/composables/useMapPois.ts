import { useDiningPreview } from './useDiningMarkers'
import type { MapDraft } from '@/place-analysis'
import { categoryIcons } from '@/components/place-analysis/categoryIcons'
import { computed, h, render, watch } from 'vue'
import { Marker, type Map as MapLibreMap, type GeoJSONSource } from 'maplibre-gl'
import type { Feature, Polygon } from 'geojson'
import { categoryMeta, formatPoiDistance, type AnalysisLayer, type PoiCategory } from '@/place-analysis'
import { setVisibility } from '@/utils/analysisLayerOrder'
import { comparisonColor, type ComparisonOverlay } from './useMapComparison'
import { linkMarkerHighlight } from './useMarkerHighlight'
import { poiSpacing, useMapPoiGroups, type MapPoi } from './useMapPoiGroups'
import { markerRank, useMapMarkerSet } from './useMapMarkerSet'

export interface PoiOverlay {
    groupPois: boolean
    pois: MapPoi[]
    categoryFilter: PoiCategory | null
    selectedPoi: string | null
    highlightedPoi: string | null
    poiNumbers: ReadonlyMap<string, number>
    showObjects: boolean
}

interface PoiLayer {
    objects: PoiOverlay
    layerOrder: readonly AnalysisLayer[]
    coveredBottom?: number
    draft: Pick<MapDraft, 'pickMode' | 'moveMode'>
    comparison: ComparisonOverlay | null
    analysisArea: Polygon | null
}

export function useMapPois(readyMap: () => MapLibreMap | null, props: PoiLayer, actions: {
    select: (id: string) => void
    highlight: (id: string | null, source: 'pointer' | 'focus') => void
    focusMap: () => void
}) {
    const diningPreview = useDiningPreview(readyMap)
    const { markers: poiMarkers, visibleIds: visiblePoiIds, clear, project } = useMapMarkerSet('poiId')
    const poiCategory = computed(() => props.objects.categoryFilter)
    const { activePoiGroup, poiGroupListId, setPoiGroup, syncPoiGroups, orderPoiGroups } =
        useMapPoiGroups(() => props.objects.pois, actions.focusMap)

    function orderPois() {
        const rank = markerRank(props.layerOrder, 'objects')
        for (const marker of poiMarkers) {
            const id = marker.getElement().dataset.poiId
            marker.getElement().style.zIndex = String(id === props.objects.selectedPoi ? 92 : id === props.objects.highlightedPoi ? 79 : rank)
        }
        orderPoiGroups(props.objects.selectedPoi, props.objects.highlightedPoi, rank)
    }

    function syncVisiblePois() {
        const instance = readyMap()
        if (!instance) return
        const visiblePois = project(instance, props.coveredBottom)
        const areas = props.comparison?.points.length
            ? props.comparison.points.map(point => point.area?.coordinates[0] ?? [])
            : [props.analysisArea?.coordinates[0] ?? []]
        const group = props.objects.groupPois && !props.draft.pickMode && !props.draft.moveMode
        syncPoiGroups(instance, poiMarkers, group ? visiblePois : [], areas, props.comparison ? null : props.objects.selectedPoi)
        orderPois()
    }

    // The source starts empty. Point markers are DOM elements, not GeoJSON polygons.
    let hasPoiGeometry = false
    function syncPoiGeometry() {
        const map = readyMap()
        if (!map) return
        const features: Feature[] = !props.objects.showObjects ? [] : props.objects.pois.filter(p => p.geometry && p.geometry.type !== 'Point'
            && (!poiCategory.value || p.category === poiCategory.value))
            .map(p => ({
                type: 'Feature',
                properties: { id: p.id, selected: p.id === props.objects.selectedPoi || p.id === props.objects.highlightedPoi,
                    color: p.comparisonSides ? comparisonColor(p.comparisonSides[0]) : categoryMeta[p.category].color },
                geometry: p.geometry!,
            }))
        if (hasPoiGeometry || features.length) {
            map.getSource<GeoJSONSource>('pa-poi')?.setData({ type: 'FeatureCollection', features })
            hasPoiGeometry = features.length > 0
        }
        setVisibility(map, 'pa-poi-fill', props.objects.showObjects)
        setVisibility(map, 'pa-poi-outline', props.objects.showObjects)
    }

    function poiMarkerElement(poi: MapPoi, label: string): HTMLButtonElement {
        const element = document.createElement('button')
        element.type = 'button'
        element.className = `pa-map-marker pa-map-marker--${poi.category}${poi.id === props.objects.selectedPoi ? ' is-selected' : ''}`
        element.title = label
        element.setAttribute('aria-label', label)
        element.setAttribute('aria-pressed', String(poi.id === props.objects.selectedPoi))
        element.dataset.poiId = poi.id
        if (poi.comparisonSides?.length) {
            element.classList.add(poi.comparisonSides[0] === 'Б' && poi.comparisonSides.length === 1 ? 'is-comparison-b' : 'is-comparison-a')
            if (poi.comparisonSides.length > 1) element.classList.add('is-comparison-shared')
        } else element.style.backgroundColor = categoryMeta[poi.category].color
        element.addEventListener('click', event => {
            event.stopPropagation()
            actions.select(poi.id)
        })
        diningPreview.bind(element, poi, label)
        linkMarkerHighlight(element, poi.id, actions.highlight)
        render(h(categoryIcons[poi.category], { size: 16, 'stroke-width': 2.2, 'aria-hidden': 'true' }), element)
        const number = document.createElement('span')
        number.className = 'pa-map-marker__number'
        number.setAttribute('aria-hidden', 'true')
        element.append(number)
        if (!poi.comparisonSides) {
            const caption = document.createElement('span')
            caption.className = 'pa-map-marker__caption'
            caption.setAttribute('aria-hidden', 'true')
            caption.textContent = label
            element.append(caption)
        }
        return element
    }

    function syncPoiSelection() {
        for (const marker of poiMarkers) {
            const element = marker.getElement() as HTMLButtonElement
            const id = element.dataset.poiId!
            const selected = id === props.objects.selectedPoi
            const number = props.objects.poiNumbers.get(id)
            const badge = element.querySelector<HTMLElement>('.pa-map-marker__number')!
            badge.hidden = number === undefined
            badge.textContent = number === undefined ? '' : String(number)
            if (number === undefined) element.removeAttribute('aria-description')
            else element.setAttribute('aria-description', `Номер ${number} в списке`)
            element.classList.toggle('is-highlighted', id === props.objects.highlightedPoi)
            element.classList.toggle('is-selected', selected)
            element.setAttribute('aria-pressed', String(selected))
        }
        orderPois()
    }

    function syncPoiMarkers() {
        const instance = readyMap()
        if (!instance) return
        diningPreview.close()
        clear()
        if (props.objects.showObjects) {
            const filter = poiCategory.value
            for (const poi of props.objects.pois) {
                if (filter && poi.category !== filter) continue
                const element = poiMarkerElement(
                    poi,
                    poi.comparisonSides ? `${poi.name} · ${poi.comparisonSides.join(' и ')}`
                        : `${poi.name} · ${formatPoiDistance(poi.distance_m)}`,
                )
                poiMarkers.push(new Marker({ element }).setLngLat([poi.lon, poi.lat]).addTo(instance))
            }
        }
        syncPoiSelection()
        syncVisiblePois()
    }

    function poiPosition(id: string) {
        const map = readyMap()
        const center = poiMarkers.find(item => item.getElement().dataset.poiId === id)?.getLngLat()
        if (!center || !map) return
        if (props.comparison) return { center, zoomDelta: 0 }
        const anchor = map.project(center)
        let gap = poiSpacing
        for (const marker of poiMarkers) {
            const point = map.project(marker.getLngLat())
            const distance = Math.max(Math.abs(anchor.x - point.x), Math.abs(anchor.y - point.y))
            if (distance > 0) gap = Math.min(gap, distance)
        }
        return { center, zoomDelta: Math.log2(poiSpacing / gap) }
    }

    watch(() => props.objects.selectedPoi, syncVisiblePois)
    watch([() => props.objects.groupPois, () => props.coveredBottom, () => props.draft.pickMode, () => props.draft.moveMode,
        () => props.analysisArea, () => props.comparison?.points], syncVisiblePois)
    watch([() => props.objects.selectedPoi, () => props.objects.highlightedPoi], () => {
        if (hasPoiGeometry) syncPoiGeometry()
        syncPoiSelection()
    })
    watch(() => props.objects.poiNumbers, syncPoiSelection)
    watch([poiCategory, () => props.objects.showObjects, () => props.objects.pois], () => {
        syncPoiGeometry()
        syncPoiMarkers()
    })

    return { visiblePoiIds, activePoiGroup, poiGroupListId, setPoiGroup, poiPosition,
        syncVisiblePois, syncPoiGeometry, syncPoiMarkers, orderPois }
}

export function addPoiLayers(map: MapLibreMap) {
    map.addSource('pa-poi', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } })
    map.addLayer({ id: 'pa-poi-fill', type: 'fill', source: 'pa-poi', paint: {
        'fill-color': ['get', 'color'], 'fill-opacity': ['case', ['get', 'selected'], .28, .08],
    } })
    map.addLayer({ id: 'pa-poi-outline', type: 'line', source: 'pa-poi', paint: {
        'line-color': ['get', 'color'], 'line-opacity': ['case', ['get', 'selected'], 1, .45],
        'line-width': ['case', ['get', 'selected'], 3, 1],
    } })
}
