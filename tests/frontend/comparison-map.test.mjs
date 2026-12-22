import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as vue from 'vue'
import { loadModule } from './support/vue-component.mjs'

const file = path => new URL('../../resources/js/' + path + '.ts', import.meta.url)
const { usePlaceComparisonView } = loadModule(file('composables/usePlaceComparisonView'))

function comparisonState() {
    const comparison = {
        open: vue.ref(false), active: vue.ref('a'), second: vue.shallowRef({ point: { lon: 2, lat: 1 } }),
        reset() { this.second.value = null },
    }
    const view = usePlaceComparisonView(comparison, vue.ref(true))
    view.openComparisonView()
    return { comparison, view }
}

test('point selection restores the previous map side and a full reset discards the pair', () => {
    const { comparison, view } = comparisonState()
    view.startSelection('a', 'point')
    assert.equal(view.comparingFirstSelection.value, true)
    assert.equal(view.comparisonBoth.value, false)
    view.endSelection()
    assert.equal(view.comparisonBoth.value, true)

    view.showSide('b')
    view.startSelection('a', 'point')
    assert.equal(view.showingSecond.value, false)
    view.endSelection()
    assert.equal(view.showingSecond.value, true)
    view.startSelection('a', 'address')
    assert.equal(view.searchingSecond.value, true)
    assert.equal(view.pickingSecond.value, false)
    assert.equal(view.showingSecond.value, true)
    view.comparisonLabels.rename('b', 'Second')
    view.sharedComparisonZone.value = false
    view.comparisonLabels.swap()
    view.resetComparison()
    assert.equal(view.searchingSecond.value, false)
    assert.equal(view.comparisonLetter('b'), 'Б')
    assert.equal(view.comparisonLabels.name('b'), '')
    assert.equal(view.sharedComparisonZone.value, true)
    assert.equal(comparison.open.value, false)
    assert.equal(comparison.second.value, null)
})

test('replacing B keeps collapsed blocks, reopening from a point restores default blocks', () => {
    const { view } = comparisonState()
    view.toggleComparisonBlock('air')
    view.comparisonLabels.rename('a', 'First')
    view.comparisonLabels.rename('b', 'Old')
    view.secondPoi.value = 'old'
    view.secondHighlight.value = 'old'
    view.showNewPair(true)
    assert.equal(view.comparisonAirOpen.value, false)
    assert.equal(view.comparisonLabels.name('a'), 'First')
    assert.equal(view.comparisonLabels.name('b'), '')
    assert.equal(view.secondPoi.value, null)
    assert.equal(view.secondHighlight.value, null)
    view.clearComparisonView()
    view.showNewPair(true)
    assert.equal(view.comparisonAirOpen.value, true)
    assert.equal(view.comparisonBoth.value, true)
})

test('map frame keeps the previous A contour separate from pending B and current comparison zones', () => {
    const { useComparisonGeometry } = loadModule(file('composables/useComparisonGeometry'), {
        '@/composables/useComparisonZones': { useComparisonZones: () => ({ result: vue.ref(null) }) },
    })
    const { comparison, view } = comparisonState()
    const contour = (lon, radius_m) => ({
        place: { point: { lon, lat: 1 } }, radius_m,
        analysis_area: { id: lon }, analysis_bounds: [lon - .1, .9, lon + .1, 1.1],
    })
    const previous = contour(1, 500)
    const first = {
        map: vue.shallowRef(null), displayedGeometry: vue.shallowRef(previous), stale: vue.ref(true),
        point: vue.ref({ lon: .9, lat: 1 }), radius: vue.ref(700), layers: vue.ref(null),
    }
    comparison.state = { comparisonMap: vue.shallowRef(null), input: vue.ref({ radius_m: 800 }) }
    const { mapFrame, comparisonOverlay, firstCenter } = useComparisonGeometry(first, comparison, view)
    const retained = {
        center: previous.place.point, radius: 500, area: previous.analysis_area, bounds: previous.analysis_bounds, stale: true,
    }
    assert.deepEqual(mapFrame.value, retained)
    assert.equal(comparisonOverlay.value.points[0].area, undefined)
    view.startSelection('b', 'point')
    assert.deepEqual(mapFrame.value, { center: comparison.second.value.point, radius: 800, area: null, bounds: null, stale: true })
    assert.equal(firstCenter.value, previous.place.point)
    view.endSelection()
    assert.deepEqual(mapFrame.value, retained)
    view.showSide('b')
    const resolved = contour(2.1, 800)
    comparison.state.comparisonMap.value = resolved
    view.comparisonLabels.swap()
    assert.deepEqual(mapFrame.value, {
        center: resolved.place.point, radius: 800, area: resolved.analysis_area, bounds: resolved.analysis_bounds, stale: false,
    })
    assert.equal(comparisonOverlay.value.points[0].lon, mapFrame.value.center.lon)
    view.clearComparisonView()
    assert.deepEqual(mapFrame.value, retained)
    first.displayedGeometry.value = null
    first.stale.value = false
    assert.deepEqual(mapFrame.value, { center: first.point.value, radius: 700, area: null, bounds: null, stale: false })
})

test('zone requests belong to the pair and radii, independent of labels, visibility and late replies', async t => {
    const pending = []
    const zones = loadModule(file('composables/useComparisonZones'), {
        '@/api/latestRequest': loadModule(file('api/latestRequest'), { './errors': loadModule(file('api/errors')) }),
        '@/api/placeAnalysis': { fetchComparisonZones: (pair, signal) =>
            new Promise(resolve => pending.push({ pair, signal, resolve })) },
    })
    const { useComparisonGeometry } = loadModule(file('composables/useComparisonGeometry'), {
        '@/composables/useComparisonZones': zones,
    })
    const { comparison, view } = comparisonState()
    const area = lon => ({ place: { point: { lon, lat: 1 } }, radius_m: 500, analysis_area: {} })
    const map = vue.shallowRef(area(1))
    const first = {
        map, displayedGeometry: map, stale: vue.ref(false), point: vue.ref(map.value.place.point),
        radius: vue.ref(500), layers: vue.ref({ ndvi: 'first' }),
    }
    comparison.state = {
        comparisonMap: vue.shallowRef(area(2)), input: vue.shallowRef({ radius_m: 500 }),
        blocks: { satellite: { response: { radius_m: 500 } } },
    }
    comparison.satellite = vue.ref({ selected: { layers: { ndvi: 'second' } } })
    const scope = vue.effectScope()
    t.after(() => scope.stop())
    const geometry = scope.run(() => useComparisonGeometry(first, comparison, view))
    assert.equal(geometry.comparisonOverlay.value.points.length, 2)
    view.startSelection('b', 'point')
    assert.deepEqual(geometry.comparisonOverlay.value.points, [])
    view.endSelection()
    assert.equal(geometry.comparisonOverlay.value.points.length, 2)
    view.comparisonMapLayer.value = 'satellite'
    view.comparisonLabels.swap()
    view.showSide('b')
    assert.deepEqual(geometry.comparisonOverlay.value.points.map(p => [p.letter, p.lon]), [['А', 2]])
    assert.deepEqual(geometry.comparisonRasters.value.map(r => [r.letter, r.raster]), [['А', 'second']])
    first.map.value = area(1)
    assert.equal(pending.length, 1)
    first.radius.value = 700
    assert.equal(pending[0].signal.aborted, true)
    assert.equal(geometry.comparisonZonePhase.value, 'idle')
    first.radius.value = 500
    assert.equal(pending.length, 2)
    assert.deepEqual(pending[0].pair, pending[1].pair)
    pending[1].resolve({ distance_m: 42 })
    pending[0].resolve({ distance_m: 99 })
    await new Promise(resolve => setImmediate(resolve))
    assert.equal(geometry.comparisonZones.value.distance_m, 42)
    geometry.retryComparisonZones()
    view.clearComparisonView()
    assert.equal(pending[2].signal.aborted, true)
    assert.equal(geometry.comparisonZones.value, null)
    assert.equal(geometry.comparisonOverlay.value, null)
})

test('merged air markers never combine readings from different snapshots', () => {
    const { useComparisonMarkers } = loadModule(file('composables/useComparisonMarkers'), {
        '@/utils/airObservation': loadModule(file('utils/airObservation')),
        '@/place-analysis': loadModule(file('place-analysis')),
        '@/utils/dining': loadModule(file('utils/dining')),
        '@/composables/useAnalysisPois': { mapPoiItem: item => item },
    })
    const { comparison, view } = comparisonState()
    const air = (version, id) => ({ snapshot_version: version, stations: [
        { id, crs: 'EPSG:4326', latest: { value: 0 } },
    ] })
    const poi = { id: 'one', category: 'park' }
    comparison.air = vue.shallowRef(air('old', '2'))
    comparison.state = { blocks: { poi: { response: { blocks: { poi: { status: 'READY', data: { items: [poi] } } } } } } }
    const markers = useComparisonMarkers({
        firstSummary: vue.ref({ poi: {} }), secondSummary: vue.ref({ poi: {} }),
        mapPois: vue.ref([poi]), hiddenMapCategories: vue.ref([]), airData: vue.ref(air('new', '1')),
        mapStations: vue.ref([{ id: '1' }]),
    }, comparison, view)
    assert.equal(markers.comparisonReadings.value, null)
    assert.equal(markers.comparisonMapStations.value.length, 2)
    assert.equal(markers.comparisonPois.value.length, 1)
    assert.deepEqual(markers.comparisonPois.value[0].comparisonSides, ['А', 'Б'])
    comparison.air.value = air('new', '2')
    assert.equal(markers.comparisonReadings.value.size, 2)
    assert.equal(markers.comparisonReadings.value.get('1').value, 0)
    view.showSide('b')
    assert.deepEqual([...markers.comparisonReadings.value.keys()], ['2'])
})

test('replacing A preserves B, cancelling restores the previous side, a new single place drops B', t => {
    const scope = vue.effectScope()
    t.after(() => scope.stop())
    const labels = loadModule(file('utils/addressLabels'))
    const draft = loadModule(file('composables/usePointDraft'), {
        './useSelectionCheck': { useSelectionCheck: () => ({
            checking: vue.ref(null), checkingSelection: vue.ref(false), cancelSelectionCheck() {},
            validateSelection: (_, accept, options) => accept({ radius_m: options.previewRadius }),
        }) },
    })
    const starts = []
    const { usePrimarySelection } = loadModule(file('composables/usePrimarySelection'), {
        '@/utils/addressLabels': labels, './usePointDraft': draft,
        './useAnalysisPointAddress': { useAnalysisPointAddress: () => ({
            candidates: vue.ref([{ label: 'Ориентир' }]), status: vue.ref('ready'), cancelTransition() {},
        }) },
        './useAnalysisRequests': { useAnalysisRequests: (_, place) => ({
            realDate: vue.ref(null), radius: vue.ref(500), nextRadius: vue.ref(800),
            clearGeocodingSelection() {}, start: () => starts.push(place.value),
        }) },
    })
    const { useComparisonSession } = loadModule(file('composables/useComparisonSession'), {
        '@/utils/addressLabels': labels, '@/utils/placeComparisonSummary': { placeComparisonSummary: assert.fail },
    })
    const { comparison, view } = comparisonState()
    comparison.state = { input: vue.ref(null) }
    const originalB = comparison.second.value
    const primary = scope.run(() => usePrimarySelection({}, vue.ref(false), { clearAddress() {}, started() {} }))
    primary.commitPoint({ lon: 1, lat: 1 })
    const session = scope.run(() => useComparisonSession(primary, {}, comparison, view, {
        placeComparisonEnabled: vue.ref(true), vegetationEnabled: vue.ref(false),
        clearSearch() {}, endPicking() {}, focusComparison() {},
    }))
    view.showSide('b')
    view.startSelection('a', 'point')
    const point = { lon: 4, lat: 3 }
    primary.draft.previewPoint(point, 500, () => {}, assert.fail)
    primary.commitRadius()
    assert.equal(primary.draft.draftPreview.value.radius_m, 800)
    session.cancelSecondSelection()
    assert.equal(view.showingSecond.value, true)
    assert.equal(primary.draft.pendingPoint.value, null)
    assert.equal(starts.length, 1)

    view.startSelection('a', 'point')
    primary.draft.previewPoint(point, 800, () => {}, assert.fail)
    session.confirmPending('analyze')
    assert.deepEqual(starts[1], { ...point, id: null, label: 'Точка на карте' })
    assert.equal(primary.firstPointLandmark.value, 'Ориентир')
    assert.equal(comparison.second.value, originalB)
    assert.equal(comparison.open.value, true)
    session.close()
    assert.equal(comparison.second.value, originalB)
    primary.commitPoint({ lon: 5, lat: 6 })
    assert.equal(primary.firstPointLandmark.value, null)
    assert.equal(comparison.second.value, null)
})

test('map markers and readings return to single-place selections after comparison', () => {
    const { useObjectOverlay, useAirOverlay } = loadModule(file('composables/useMarkerOverlays'), {
        '@/place-analysis': loadModule(file('place-analysis')),
    })
    const { comparison, view } = comparisonState()
    const first = vue.ref([{ category: 'park' }]), second = vue.ref([{ category: 'grocery' }])
    const objects = useObjectOverlay({
        mapPois: first, eligibleMapPois: first, hiddenMapCategories: vue.ref(['grocery']),
        activeCategory: vue.ref('park'), selectedPoiId: vue.ref('p'), highlightedPoi: vue.ref(null),
        poiNumbers: vue.ref(new Map([['p', 1]])),
    }, { secondMapPois: second, comparisonPois: second }, view, vue.ref('objects'), comparison.open, vue.ref(true))
    const air = useAirOverlay({
        mapStations: vue.ref([]), selectedStationId: vue.ref('s'), stationContext: vue.ref(null), hourRows: vue.ref(['single']),
    }, {
        comparisonMapStations: vue.ref([]), comparisonStationIds: vue.ref([]),
        comparisonStationContext: vue.ref(null), comparisonReadings: vue.ref(['pair']),
    }, view, { windArrow: vue.ref(null), windStationLine: vue.ref('line') }, vue.ref(true), comparison.open)
    view.comparisonMapLayer.value = 'poi'
    view.showSide('b')
    assert.equal(objects.objectOverlay.value.showObjects, false)
    objects.focusComparisonCategory('grocery')
    assert.equal(objects.objectOverlay.value.showObjects, true)
    assert.equal(objects.objectOverlay.value.poiNumbers.size, 0)
    assert.equal(air.value.selectedStation, null)
    assert.equal(air.value.windStationLine, null)
    assert.deepEqual(air.value.airHourRows, ['pair'])
    view.clearComparisonView()
    assert.equal(objects.objectOverlay.value.categoryFilter, 'park')
    assert.equal(objects.objectOverlay.value.poiNumbers.get('p'), 1)
    assert.equal(air.value.selectedStation, 's')
    assert.equal(air.value.windStationLine, 'line')
    assert.deepEqual(air.value.airHourRows, ['single'])
})

test('comparison uses NDVI without replacing the single snapshot and draft limits its scope', () => {
    const { useSatelliteDisplay } = loadModule(file('composables/useSatelliteDisplay'), {
        '@/utils/satellite': loadModule(file('utils/satellite')),
    })
    const { comparison, view } = comparisonState()
    const replacing = vue.ref(false)
    const layers = vue.ref({ 'true-color': 'snapshot' })
    const display = useSatelliteDisplay({
        satelliteLayers: layers, satelliteData: vue.ref(null), satelliteLegend: vue.ref(null),
    }, {
        secondSatelliteLayers: vue.ref(null), comparisonRasters: vue.ref([]), availableComparisonRasters: vue.ref([]),
    }, comparison, view, vue.ref('satellite'), replacing, vue.ref(true), vue.ref(false))
    assert.equal(display.previewAvailable.value, false)
    display.satelliteMode.value = 'snapshot'
    assert.equal(display.previewAvailable.value, true)
    assert.equal(display.satelliteAvailable.value, false)
    display.satelliteOpacity.value = 0
    display.togglePreview()
    view.comparisonMapLayer.value = 'satellite'
    const overlay = display.satelliteOverlay
    assert.equal(overlay.value.mode, 'ndvi')
    assert.equal(overlay.value.layers, null)
    view.clearComparisonView()
    assert.equal(overlay.value.layers, layers.value)
    assert.equal(display.satelliteAvailable.value, true)
    assert.equal(overlay.value.mode, 'snapshot')
    assert.equal(overlay.value.opacity, 0.7)
    display.satelliteScope.value = 'territory'
    assert.equal(overlay.value.scope, 'territory')
    replacing.value = true
    assert.equal(overlay.value.scope, 'circle')
    display.resetSatelliteDisplay()
    replacing.value = false
    assert.equal(overlay.value.scope, 'circle')
    assert.equal(overlay.value.visible, true)
})
