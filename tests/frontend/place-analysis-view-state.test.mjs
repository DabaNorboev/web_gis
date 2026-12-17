import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as vue from 'vue'
import { loadModule } from './support/vue-component.mjs'

const file = path => new URL('../../resources/js/' + path, import.meta.url)
const airObservation = loadModule(file('utils/airObservation.ts'))

test('air lines break at gaps, align indicators and put the latest hour on top vertically', () => {
    const { airChart } = loadModule(file('utils/airChart.ts'))
    const rows = [0, 10, null, 20].map(value => ({ value }))
    const other = [10, 10, null, 10].map(value => ({ value }))
    for (const vertical of [false, true]) {
        const { primary, secondary } = airChart(rows, other, vertical)
        assert.match(primary.path, /^M[^L]+L[^M]+M[^L]+$/)
        assert.equal(primary.points[2], null)
        assert.deepEqual(primary.points[1], secondary.points[1])
        assert.ok(vertical ? primary.points[0].y > primary.points[3].y : primary.points[0].x < primary.points[3].x)
    }
})

test('air markers require coordinates, nearest also requires distance and keeps the first tie', () => {
    const { nearestAirStation, airStationMarkers } = airObservation
    const unknown = { id: 'unknown', distance_m: null }
    const point = { id: 'point', name: 'Point', crs: 'EPSG:4326', lon: .12, lat: .23, distance_m: null }
    const zero = { ...point, id: 'zero', distance_m: 0, latest: null }
    const stations = Object.freeze([unknown, point, { ...point, distance_m: 120 }, zero, { ...zero, id: 'tie' }])
    assert.equal(nearestAirStation(), undefined)
    assert.equal(nearestAirStation([unknown, point]), undefined)
    assert.equal(nearestAirStation(stations), zero)
    assert.deepEqual(airStationMarkers([unknown, point]), [{ id: 'point', name: 'Point', distance_m: null, lon: .12, lat: .23 }])
})

test('closing a comparison clears transient map selection and keeps the labels attached to their places', () => {
    const { usePlaceComparisonView } = loadModule(file('composables/usePlaceComparisonView.ts'))
    const comparison = { open: vue.ref(true), active: vue.ref('b'), second: vue.ref({}) }
    const vegetation = vue.ref(false)
    const view = usePlaceComparisonView(comparison, vegetation)
    view.comparisonLabels.rename('b', 'Second')
    assert.deepEqual(view.comparisonLabels.order, ['a', 'b'])
    view.comparisonLabels.swap()
    assert.deepEqual(view.comparisonLabels.order, ['b', 'a'])
    assert.deepEqual(view.comparisonLabels.order.map(view.comparisonLetter), ['А', 'Б'])
    assert.deepEqual(view.comparisonLabels.order.map(view.comparisonLabels.name), ['Second', ''])
    view.openComparisonBlocksByDefault()
    assert.equal(view.showingSecond.value, true)
    assert.equal(view.comparisonLetter('b'), 'А')
    assert.deepEqual([...view.openComparisonBlocks.value], ['poi', 'air'])
    view.comparisonMapLayer.value = 'air'
    view.comparisonStation.value = '123'
    view.comparisonBoth.value = true
    assert.equal(view.showingSecond.value, false)
    view.clearComparisonView()
    assert.equal(view.comparisonLabels.name('b'), 'Second')
    assert.equal(view.comparisonLetter('b'), 'А')
    assert.equal(view.comparisonMapLayer.value, null)
    assert.equal(view.comparisonStation.value, null)
    assert.equal(view.comparisonBoth.value, false)
    assert.equal(comparison.active.value, 'a')
    assert.equal(view.openComparisonBlocks.value.size, 0)
    vegetation.value = true
    view.openComparisonBlocksByDefault()
    assert.equal(view.openComparisonBlocks.value.has('satellite'), true)
})

function airRequests(scope, data, refresh, loading = () => false) {
    const errors = loadModule(file('api/errors.ts'))
    const calls = []
    const pending = (input, signal) => new Promise((resolve, reject) => calls.push({ input, signal, resolve, reject }))
    const requests = loadModule(file('composables/useAirSnapshotRequest.ts'), {
        vue: { ...vue, onBeforeUnmount: vue.onScopeDispose },
        '@/api/errors': errors,
    })
    const { useAnalysisAirHistory } = loadModule(file('composables/useAnalysisAirHistory.ts'), {
        '@/utils/airObservation': airObservation,
        '@/composables/useAirSnapshotRequest': requests,
        '@/api/placeAnalysis': { fetchAirStationHistory: pending, fetchAirSnapshotHour: pending, fetchAirDailyHistory: pending },
    })
    const history = scope.run(() => useAnalysisAirHistory(data, loading, refresh))
    return { history, calls, conflict: call => call.reject(new errors.ApiRequestError('http', 409, 'AIR_SNAPSHOT_CHANGED')) }
}

test('simultaneous air conflicts refresh once and a second conflict waits for manual recovery', async () => {
    const scope = vue.effectScope()
    const data = vue.shallowRef(null)
    let refreshes = 0
    const { history, calls, conflict } = airRequests(scope, data, () => { refreshes++ })
    const settle = () => new Promise(resolve => setImmediate(resolve))
    try {
        data.value = { snapshot_version: 'old', stations: [{ id: '1' }, { id: '2' }], last_numeric_observed_at_raw: '12' }
        history.selectedStationId.value = '1'
        history.airRange.value = 'daily'
        await vue.nextTick()
        assert.equal(calls.length, 3)
        calls.forEach(conflict)
        await settle()
        assert.equal(refreshes, 1)
        history.selectedStationId.value = '2'
        data.value = { ...data.value, snapshot_version: 'new' }
        await vue.nextTick()
        assert.equal(calls.length, 6)
        for (const call of calls.slice(3)) {
            assert.equal(call.input.snapshot_version, 'new')
            if (call.input.station_id) assert.equal(call.input.station_id, '2')
            conflict(call)
        }
        await settle()
        assert.equal(refreshes, 1)
        assert.equal(history.historyState.value.phase, 'snapshot-changed')
        assert.equal(history.airRange.value, 'daily')
        data.value = { ...data.value, snapshot_version: 'manual' }
        await vue.nextTick()
        for (const call of calls.slice(6)) call.resolve({ ...call.input, rows: [] })
        await settle()
        assert.equal(history.historyState.value.phase, 'ready')
        history.selectedStationId.value = '1'
        await vue.nextTick()
        conflict(calls.at(-1))
        await settle()
        assert.equal(refreshes, 2)
    } finally { scope.stop() }
})

test('a conflict joins an ongoing summary refresh and drops obsolete station coordinates', async () => {
    const scope = vue.effectScope()
    const data = vue.shallowRef(null)
    const loading = vue.ref(true)
    const { history, calls, conflict } = airRequests(scope, data, () => assert.fail('duplicate refresh'), () => loading.value)
    try {
        const point = { lon: .12, lat: .23 }
        data.value = { snapshot_version: 'old', stations: [{ id: '1', crs: 'EPSG:4326', ...point }] }
        history.selectedStationId.value = '1'
        history.stationContext.value = point
        await vue.nextTick()
        conflict(calls[0])
        await new Promise(resolve => setImmediate(resolve))
        assert.equal(history.historyState.value.phase, 'loading')
        data.value = { snapshot_version: 'new', stations: [{ id: '1', crs: null }] }
        loading.value = false
        await vue.nextTick()
        assert.equal(history.stationContext.value, null)
        assert.equal(history.selectedStationId.value, '1')
        assert.equal(calls[1].input.snapshot_version, 'new')
    } finally { scope.stop() }
})

test('changing the air snapshot invalidates an obsolete hour and missing station before old replies arrive', async () => {
    const scope = vue.effectScope()
    const data = vue.shallowRef(null)
    const { history, calls } = airRequests(scope, data, () => assert.fail('obsolete conflict'))
    const snapshot = (version, station, day) => ({
        snapshot_version: version, stations: [{ id: station }],
        window_raw: { begin_inclusive: day + ' 00:00:00', end_exclusive: day + ' 12:00:00' },
        last_numeric_observed_at_raw: day + ' 11:00:00',
    })
    try {
        data.value = snapshot('old', '1', '2026-01-01')
        history.selectedStationId.value = '1'
        history.stationContext.value = { lon: .12, lat: .23 }
        history.pickedHour.value = '2026-01-01 03:00:00'
        history.airRange.value = 'daily'
        await vue.nextTick()
        assert.equal(calls.length, 3)
        data.value = snapshot('new', '2', '2026-01-02')
        assert.equal(history.pickedHour.value, null)
        assert.equal(history.selectedStationId.value, null)
        assert.equal(history.stationContext.value, null)
        await vue.nextTick()
        assert.equal(calls.length, 4)
        assert.ok(calls.slice(0, 3).every(call => call.signal.aborted))
        assert.equal(calls[3].input.observed_at_raw, '2026-01-02 11:00:00')
        for (const call of calls.toReversed()) call.resolve({ ...call.input, rows: [{ station_id: call.input.station_ids?.[0] }] })
        await new Promise(resolve => setImmediate(resolve))
        assert.deepEqual([...history.hourRows.value.keys()], ['2'])
        assert.equal(history.historyState.value.phase, 'idle')
        assert.equal(history.dailyAirState.value.phase, 'idle')
    } finally { scope.stop() }
})

test('the station archive does not request all-station readings outside the release', async () => {
    const scope = vue.effectScope()
    const data = vue.shallowRef(null)
    const { history, calls } = airRequests(scope, data, () => assert.fail('unexpected refresh'))
    try {
        const begin = '2026-08-08 00:00:00'
        const end = '2026-08-09 04:00:00'
        data.value = { snapshot_version: 'v', window_raw: { begin_inclusive: begin, end_exclusive: end },
            stations: [{ id: '1' }], last_numeric_observed_at_raw: '2026-08-09 03:00:00' }
        history.selectedStationId.value = '1'
        history.airRange.value = 'month'
        await vue.nextTick()
        const archive = calls.find(call => call.input.archiveEnd)
        assert.equal(archive.input.archiveEnd, '2026-08-09 00:00:00')
        const start = '2026-07-10 00:00:00'
        archive.resolve({ ...archive.input, window_raw: { begin_inclusive: start, end_exclusive: archive.input.archiveEnd } })
        await new Promise(resolve => setImmediate(resolve))
        history.pickedHour.value = start
        await vue.nextTick()
        assert.equal(history.chartOnly.value, true)
        assert.equal(history.selectedHour.value, start)
        assert.equal(history.hourRows.value, null)
        assert.equal(calls.length, 3)
        history.pickedHour.value = begin
        await vue.nextTick()
        assert.equal(calls.at(-1).input.observed_at_raw, begin)
        history.pickedHour.value = end
        await vue.nextTick()
        assert.equal(history.selectedHour.value, data.value.last_numeric_observed_at_raw)
        history.pickedHour.value = start
        history.airRange.value = 'recent'
        await vue.nextTick()
        assert.equal(history.pickedHour.value, null)
        assert.equal(history.chartOnly.value, false)
    } finally { scope.stop() }
})

test('retained contour and satellite catalog stay scoped to the same point and radius', () => {
    const { useAnalysisMapData } = loadModule(file('composables/useAnalysisMapData.ts'))
    const scope = vue.effectScope()
    const analysis = {
        map: vue.shallowRef(null),
        blocks: vue.reactive({ poi: { error: null }, satellite: { response: null } }),
    }
    const radius = vue.ref(500)
    const view = scope.run(() => useAnalysisMapData(analysis, radius, vue.ref(true), vue.ref(false)))
    analysis.map.value = { radius_m: 500 }
    analysis.blocks.satellite.response = {
        radius_m: 500,
        blocks: { satellite: { status: 'READY', data: { selected: { layers: { ndvi: {} } } } } },
    }
    assert.ok(view.satelliteLayers.value.ndvi)
    assert.ok(view.comparisonSatelliteCatalog.value)
    radius.value = 1000
    analysis.map.value = null
    assert.equal(view.geometryStale.value, true)
    assert.equal(view.displayedGeometry.value.radius_m, 500)
    assert.equal(view.satelliteLayers.value, null)
    assert.equal(view.comparisonSatelliteCatalog.value, null)
    analysis.blocks.satellite.response = null
    assert.ok(view.satelliteCatalog.value)
    analysis.blocks.poi.error = { code: 'ADDRESS_POINT_CHANGED' }
    assert.equal(view.displayedGeometry.value, null)
    assert.equal(view.satelliteCatalog.value, null)
    scope.stop()
})

test('search cancels a point check synchronously and submits only an explicit switch to external search', async t => {
    const calls = []
    const controls = {
        modeMenu: { dismiss: () => calls.push('dismiss') },
        geocodingRef: { focusInput: () => calls.push('focus'), searchAddress: () => calls.push('submit') },
    }
    const { useAnalysisSearch } = loadModule(file('composables/useAnalysisSearch.ts'))
    const scope = vue.effectScope()
    t.after(() => scope.stop())
    const draft = {
        moveMode: vue.ref(false), pendingPoint: vue.ref({ lon: 1, lat: 2 }),
        cancelSelectionCheck: () => calls.push('cancel'), clearPointDraft: () => calls.push('clear'),
    }
    const search = scope.run(() => useAnalysisSearch(draft, () => calls.push('restore')))
    search.modeMenu.value = controls.modeMenu
    search.geocodingRef.value = controls.geocodingRef
    search.searchQuery.value = 'Дом'
    assert.deepEqual(calls.splice(0), ['cancel', 'restore'])
    draft.pendingPoint.value = null
    draft.moveMode.value = true
    const switchMode = search.setSearchMode('geoapify', true)
    assert.deepEqual(calls.splice(0), ['dismiss', 'cancel', 'clear'])
    await switchMode
    assert.deepEqual(calls.splice(0), ['focus', 'submit'])
    assert.equal(search.searchQuery.value, 'Дом')
    await search.setSearchMode('geoapify', true)
    assert.deepEqual(calls, ['dismiss'])
})
