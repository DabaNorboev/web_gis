import test from 'node:test'
import assert from 'node:assert/strict'
import * as vue from 'vue'
import { loadModule } from './support/vue-component.mjs'

const file = name => new URL('../../resources/js/composables/' + name + '.ts', import.meta.url)

test('each map layer owns its visible IDs, keyboard order and marker cleanup', () => {
    const cleanup = [], writes = [], removed = [], unmounted = []
    const { useMapMarkerSet, markerRank } = loadModule(file('useMapMarkerSet'), {
        vue: { ...vue, onBeforeUnmount: action => cleanup.push(action), render: (node, element) => {
            assert.equal(node, null)
            unmounted.push(element)
        } },
    })
    const map = { getContainer: () => ({ clientWidth: 100, clientHeight: 150 }), project: point => point }
    const poi = useMapMarkerSet('poiId')
    const station = useMapMarkerSet('stationId')
    const add = (layer, dataset, y) => {
        let tabIndex = null
        const element = { dataset, getAttribute: () => tabIndex, setAttribute(name, value) {
            assert.equal(name, 'tabindex')
            writes.push(value)
            tabIndex = value
        } }
        layer.markers.push({ getElement: () => element, getLngLat: () => ({ x: 25, y }), remove: () => removed.push(element) })
        return element
    }
    const first = add(poi, { poiId: 'p' }, 100)
    const second = add(station, { stationId: 's' }, 101)
    poi.project(map, 50)
    station.project(map, 50)
    assert.deepEqual(writes, ['0', '-1'])
    const before = poi.visibleIds.value
    assert.deepEqual(before, ['p'])
    assert.deepEqual(station.visibleIds.value, [])
    poi.project(map, 50)
    station.project(map, 0)
    assert.equal(poi.visibleIds.value, before)
    assert.deepEqual(writes, ['0', '-1', '0'])
    assert.deepEqual(station.visibleIds.value, ['s'])
    assert.ok(markerRank(['objects', 'stations'], 'objects') > markerRank(['objects', 'stations'], 'stations'))
    station.clear()
    station.project(map)
    assert.deepEqual(station.visibleIds.value, [])
    assert.deepEqual(removed, [second])
    cleanup.forEach(action => action())
    assert.deepEqual(removed, [second, first])
    assert.deepEqual(unmounted, removed)
})

test('camera fits an explicit station, ignores layer refresh and respects draft and comparison modes', async () => {
    class Bounds {
        points = []
        extend(point) { this.points.push(point) }
        isEmpty() { return !this.points.length }
    }
    const { useMapCamera } = loadModule(file('useMapCamera'), { 'maplibre-gl': { LngLatBounds: Bounds } },
        { window: { matchMedia: () => ({ matches: true }) } })
    const fits = [], pans = []
    const map = { fitBounds: bounds => fits.push(bounds.points), easeTo: options => pans.push(options),
        getZoom: () => 16, getMaxZoom: () => 20, project: () => ({ x: 195, y: 180 }) }
    const container = vue.shallowRef({ closest: () => null, clientWidth: 390, clientHeight: 600,
        getBoundingClientRect: () => ({ top: 0, width: 390, height: 600 }) })
    const props = vue.reactive({ center: { lon: 1, lat: 1 }, radius: 500, analysisBounds: [0, 0, 2, 2],
        draft: { draftMode: false }, bottomInset: () => 200, air: { stations: [], stationContext: null } })
    const scope = vue.effectScope()
    const camera = scope.run(() => useMapCamera(() => map, () => map, container, props,
        { poiPosition: id => id === 'gone' ? undefined : { center: [1, 2], zoomDelta: id === 'dense' ? 3 : 0 } }))
    try {
        props.air.stations = [{ id: 's', lon: 3, lat: 4 }, { id: 'other', lon: 8, lat: 9 }]
        props.air.showStations = true
        await vue.nextTick()
        assert.deepEqual(fits, [])
        props.air.stationContext = { lon: 3, lat: 4 }
        await vue.nextTick()
        assert.deepEqual(fits, [[[0, 0], [2, 2], [3, 4]]])
        camera.fitPlace()
        assert.deepEqual(fits.at(-1), [[0, 0], [2, 2]])
        props.draft.draftMode = true
        props.radius = 800
        await vue.nextTick()
        assert.equal(fits.length, 2)
        props.draft.draftMode = false
        props.comparison = { points: [{ lon: 1, lat: 1, letter: 'А' }, { lon: 2, lat: 2, letter: 'Б' }], zones: null }
        props.air.comparisonStationIds = ['s']
        await vue.nextTick()
        assert.deepEqual(fits[2], [[1, 1], [2, 2], [3, 4]])
        props.comparison = { ...props.comparison, zones: { distance_m: 42 } }
        await vue.nextTick()
        assert.equal(fits.length, 3, 'late zone data must not move the camera')
        props.comparison = null
        await vue.nextTick()
        camera.centerPoi('gone')
        camera.centerPoi('p')
        assert.deepEqual(pans, [], 'a visible, distinct marker keeps the camera')
        camera.centerPoi('dense')
        map.project = () => ({ x: 195, y: 505 })
        camera.centerPoi('p')
        assert.deepEqual(pans, [
            { center: [1, 2], zoom: 18, offset: [0, -100], duration: 0 },
            { center: [1, 2], zoom: 16, offset: [0, -100], duration: 0 },
        ])
    } finally { scope.stop() }
    props.radius = 900
    await vue.nextTick()
    assert.equal(fits.length, 3)
})

test('vector basemap batches transient retries, ignores missing tiles and stops timers on unmount', () => {
    const timers = new Map(), retries = []
    const { useVectorBasemap } = loadModule(file('useVectorBasemap'), {
        vue: { ...vue, onBeforeUnmount: vue.onScopeDispose },
        '@/maps/basemap.json': {}, '@/utils/mapTheme': { themedBasemap: assert.fail },
        '@/utils/buildingMap': { vectorBasemapSourceId: 'vector' },
    }, {
        setTimeout(action, delay) { timers.set(action, delay); return action },
        clearTimeout(action) { timers.delete(action) },
    })
    const map = { refreshTiles: (source, ids) => retries.push([source, ids]) }
    const scope = vue.effectScope()
    const base = scope.run(() => useVectorBasemap(() => map, vue.ref(true), vue.ref('light'), assert.fail))
    const tile = key => ({ tileID: { canonical: { key } } })
    const first = tile('a')
    base.onBasemapError('vector', first, { status: 404 })
    base.onBasemapError('other', first, { status: 500 })
    assert.equal(timers.size, 0)
    base.onBasemapError('vector', first, { status: 503 })
    base.onBasemapError('vector', tile('b'), {})
    assert.equal(timers.size, 1)
    const [retry] = timers.keys()
    timers.delete(retry)
    retry()
    assert.deepEqual(retries, [['vector', [{ key: 'a' }, { key: 'b' }]]])
    base.onBasemapError('vector', first, { status: 500 })
    assert.equal(timers.size, 0)
    base.onBasemapError('vector', tile('c'), {})
    base.startMapLoading()
    assert.equal(timers.size, 2)
    scope.stop()
    assert.equal(timers.size, 0)
})
