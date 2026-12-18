import { onBeforeUnmount, ref, shallowRef, watch, type Ref } from 'vue'
import type { GeoJSONSource, Map as MapLibreMap } from 'maplibre-gl'
import type { Feature, Geometry, Polygon } from 'geojson'
import { buildingsMinZoom, emptyBuildings, firstLabelLayer, vectorBasemapSourceId, type BuildingResponse } from '@/utils/buildingMap'
import { boundedShadowProjection, projectedShadow, shadowDaylight, shadowDirection, shadowInstant } from '@/utils/buildingShadows'

const buildingShadowLayer = 'pa-building-shadows'

export function useMapBuildingShadows(
    getMap: () => MapLibreMap | null,
    categorizedVolumes: Readonly<Ref<BuildingResponse['geometry']['features'] | null>>,
    settings: () => { enabled: boolean; date: string; time: string },
) {
    const buildingShadowHint = ref('')
    const buildingShadowDaylight = shallowRef<ReturnType<typeof shadowDaylight>>(null)
    let shadowFrame = 0
    let shadowsActive = false

    function addBuildingShadows(instance: MapLibreMap) {
        instance.addSource(buildingShadowLayer, { type: 'geojson', data: emptyBuildings })
        const before = instance.getLayer('building') ? 'building' : firstLabelLayer(instance)
        instance.addLayer({ id: buildingShadowLayer, type: 'fill', source: buildingShadowLayer,
            paint: { 'fill-color': '#28344a', 'fill-layer-opacity': .28 },
        }, before)
        scheduleBuildingShadows()
    }

    function scheduleBuildingShadows() {
        if (shadowFrame || (!shadowsActive && !settings().enabled)) return
        shadowFrame = requestAnimationFrame(() => {
            shadowFrame = 0
            updateBuildingShadows()
        })
    }

    function updateBuildingShadows() {
        const instance = getMap()
        const source = instance?.getSource(buildingShadowLayer) as GeoJSONSource | undefined
        if (!instance || !source) return
        const clear = (hint: string) => {
            source.setData(emptyBuildings)
            buildingShadowHint.value = hint
        }
        const { enabled, date, time } = settings()
        shadowsActive = enabled
        if (!enabled) {
            buildingShadowDaylight.value = null
            return clear('')
        }
        const center = instance.getCenter()
        buildingShadowDaylight.value = shadowDaylight(center.lng, center.lat, date)
        const instant = shadowInstant(date, time)
        if (!instant) return clear('Выберите дату и время.')
        const direction = shadowDirection(center.lng, center.lat, instant)
        if (!direction) return clear('В это время солнце за горизонтом.')
        if (instance.getZoom() < buildingsMinZoom) return clear('Приблизьте карту, чтобы увидеть тени.')

        const local = categorizedVolumes.value
        const buildings: readonly Feature<Geometry, Record<string, unknown> | null>[] = local ?? (instance.getSource(vectorBasemapSourceId)
            ? instance.querySourceFeatures(vectorBasemapSourceId, { sourceLayer: 'building' }) : [])
        const polygons: Polygon[] = []
        let vertices = 0
        let limited = false
        let incomplete = false
        for (const { geometry, properties } of buildings) {
            if (geometry.type !== 'Polygon' && geometry.type !== 'MultiPolygon') continue
            const height: unknown = properties?.[local ? 'height_m' : 'render_height']
            const base: unknown = properties?.[local ? 'base_m' : 'render_min_height']
            if ((!local && ['true', '1'].includes(String(properties?.hide_3d)))
                || typeof height !== 'number' || !Number.isFinite(height)
                || typeof base !== 'number' || !Number.isFinite(base) || base < 0 || height <= base) continue
            const projection = boundedShadowProjection(direction, height, base)
            if (!projection) {
                limited = true
                continue
            }
            const rings = geometry.type === 'Polygon' ? geometry.coordinates : geometry.coordinates.flat()
            vertices += rings.reduce((sum, ring) => sum + ring.length, 0)
            if (vertices > 20000) {
                incomplete = true
                break
            }
            limited ||= projection.limited
            polygons.push(...projectedShadow(geometry, center.lat, projection.east, projection.north, projection.baseFraction))
        }
        source.setData({ type: 'FeatureCollection', features: polygons.map(geometry => ({ type: 'Feature', geometry, properties: {} })) })
        buildingShadowHint.value = polygons.length || limited
            ? ['Приблизительные тени на плоскости.', limited && 'Длина ограничена 1,5 км.',
                incomplete && 'Показана часть зданий.'].filter(Boolean).join(' ')
            : 'Нет зданий с пригодной высотой.'
    }

    watch([settings, categorizedVolumes], scheduleBuildingShadows)
    onBeforeUnmount(() => cancelAnimationFrame(shadowFrame))
    return { buildingShadowHint, buildingShadowDaylight, addBuildingShadows, scheduleBuildingShadows }
}
