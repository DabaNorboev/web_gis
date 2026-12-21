import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as vue from 'vue'
import { loadModule } from './support/vue-component.mjs'

const file = path => new URL('../../resources/js/' + path + '.ts', import.meta.url)
const order = loadModule(file('utils/analysisLayerOrder'))

test('reordering skips unavailable layers, keeps their slots and draws fixed overlays last', () => {
    const { useMapControls } = loadModule(file('composables/useMapControls'), {
        vue: { ...vue, useTemplateRef: () => vue.ref(null) },
    })
    const available = vue.reactive({ objects: true, stations: false, radius: true, satellite: true })
    const controls = useMapControls(() => available)
    controls.moveLayer(0, 1)
    assert.deepEqual(controls.availableLayerOrder.value, ['radius', 'objects', 'satellite'])
    available.stations = true
    assert.deepEqual(controls.availableLayerOrder.value, ['radius', 'stations', 'objects', 'satellite'])
    const moved = []
    const ids = ['pa-satellite-ndvi-raster', 'pa-poi-fill', 'pa-radius-fill', 'pa-service-boundary-line', 'pa-address-point']
    order.orderAnalysisLayers({ getLayer: id => ids.includes(id), moveLayer: id => moved.push(id) }, controls.layerOrder.value)
    assert.deepEqual(moved, ids)
})

test('radius changes preserve an in-progress drag and removed markers cannot emit a move', async t => {
    const scope = vue.effectScope()
    t.after(() => scope.stop())
    const markers = [], drags = []
    class Marker {
        constructor({ element }) { this.element = element; markers.push(this) }
        setLngLat([lng, lat]) { this.position = { lng, lat }; return this }
        getLngLat() { return this.position }
        addTo() { return this }
        on(event, handler) { this[event] = handler }
        remove() { this.removed = true }
    }
    const { useMapPlaceMarkers } = loadModule(file('composables/useMapPlaceMarkers'), {
        vue: { ...vue, onBeforeUnmount: vue.onScopeDispose },
        'maplibre-gl': { Marker },
    }, { document: { createElement: () => ({ dataset: {}, setAttribute() {} }) } })
    const map = vue.shallowRef(null)
    const props = vue.reactive({ center: { lon: 1, lat: 2 }, draft: { pendingPoint: { lon: 3, lat: 4 },
        pendingDraggable: true }, showPlacePin: true, showRadius: true, radius: 500, analysisArea: {} })
    const view = scope.run(() => useMapPlaceMarkers(() => map.value, props, p => drags.push(p)))
    map.value = {}
    await vue.nextTick()
    const pending = markers.find(m => m.dragend)
    pending.setLngLat([5, 6])
    props.radius = 700
    props.draft = { ...props.draft, checkingSelection: true }
    await vue.nextTick()
    assert.equal(markers.length, 4)
    assert.equal(markers.filter(m => m.removed).length, 1)
    pending.dragend()
    assert.deepEqual(drags, [{ lon: 5, lat: 6 }])
    view.restorePendingPoint()
    assert.deepEqual(pending.position, { lng: 3, lat: 4 })
    scope.stop()
    pending.dragend()
    assert.equal(drags.length, 1)
    assert.ok(markers.every(m => m.removed))
})

test('layer menu is mounted on demand and remains mounted when Escape restores either opener', () => {
    const focused = []
    const { useMapMenus } = loadModule(file('composables/useMapControls'), {
        vue: { ...vue, useTemplateRef: name => vue.shallowRef({ focus: () => focused.push(name) }) },
    })
    const controls = useMapMenus()
    const escape = { stopPropagation() {} }
    controls.toggleMapMenu('view')
    assert.equal(controls.layersOpened.value, false)
    controls.closeMapControls(escape)
    controls.toggleMapMenu('layers')
    assert.equal(controls.layersOpened.value, true)
    controls.closeMapControls(escape)
    assert.equal(controls.mapMenu.value, null)
    assert.equal(controls.layersOpened.value, true)
    assert.deepEqual(focused, ['mapViewToggle', 'layersToggle'])
})

test('radius visibility and stale styling never resubmit geometry, and the draft has its own source', async t => {
    const { useMapAreas } = loadModule(file('composables/useMapAreas'), { '@/utils/analysisLayerOrder': order })
    const writes = [], sources = new Map(), layers = new Map()
    const map = {
        addSource(id, spec) {
            sources.set(id, { data: spec.data, setData(data) { writes.push(id); this.data = data } })
        },
        getSource: id => sources.get(id),
        addLayer(layer) { layers.set(layer.id, layer) },
        getLayer: id => layers.get(id),
        getLayoutProperty: (id, name) => layers.get(id).layout?.[name],
        setLayoutProperty(id, name, value) { (layers.get(id).layout ??= {})[name] = value },
        setPaintProperty(id, name, value) { layers.get(id).paint[name] = value },
    }
    const scope = vue.effectScope()
    t.after(() => scope.stop())
    const props = vue.reactive({
        analysisArea: { type: 'Polygon', coordinates: [] }, draft: { draftArea: null },
        geometryStale: false, showRadius: true, showServiceBoundary: true,
    })
    const areas = scope.run(() => useMapAreas(() => map, props))
    areas.addBoundary(map, 'boundary.geojson')
    areas.addRadii(map)
    assert.equal(sources.get('pa-radius').data.geometry, props.analysisArea)
    props.showRadius = false
    props.geometryStale = true
    props.showServiceBoundary = false
    await vue.nextTick()
    assert.equal(layers.get('pa-radius-line').paint['line-opacity'], 0.62)
    assert.equal(layers.get('pa-service-boundary-line').layout.visibility, 'none')
    assert.equal(layers.get('pa-radius-fill').layout.visibility, 'none')
    props.showRadius = true
    await vue.nextTick()
    assert.equal(layers.get('pa-radius-fill').layout.visibility, 'visible')
    assert.deepEqual(writes, [])
    props.draft = { draftArea: props.analysisArea }
    await vue.nextTick()
    props.analysisArea = null
    await vue.nextTick()
    assert.deepEqual(writes, ['pa-draft-radius', 'pa-radius'])
    assert.equal(sources.get('pa-draft-radius').data.geometry, props.draft.draftArea)
    assert.deepEqual(sources.get('pa-radius').data.features, [])
    assert.equal(layers.get('pa-radius-fill').layout.visibility, 'none')
})
