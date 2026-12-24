import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as vue from 'vue'
import { loadModule } from './support/vue-component.mjs'
import { geocodingModule } from './support/geocoding.mjs'
import { input, responseFor } from './fixtures/place-analysis.mjs'

const file = path => new URL('../../resources/js/' + path, import.meta.url)
const errors = loadModule(file('api/errors.ts'))
const api = loadModule(file('api/placeAnalysis.ts'), { './errors': errors, './geocoding': geocodingModule(errors) })
const summary = loadModule(file('utils/placeComparisonSummary.ts'), {
    '@/place-analysis': loadModule(file('place-analysis.ts')),
    '@/utils/airObservation': loadModule(file('utils/airObservation.ts')),
    '@/utils/satellite': loadModule(file('utils/satellite.ts')),
})
const second = lon => ({ input: { kind: 'point', lon, lat: .23 }, point: { lon, lat: .23 }, label: 'Synthetic B' })
function harness() {
    const calls = [], cleanups = []
    const { usePlaceAnalysis } = loadModule(file('composables/usePlaceAnalysis.ts'), {
        vue: { ...vue, onBeforeUnmount: action => cleanups.push(action) }, '@/api/errors': errors,
        '@/api/placeAnalysis': { ...api, fetchPlaceAnalysis: (request, signal) =>
            new Promise((resolve, reject) => calls.push({ request, signal, resolve, reject })) },
    })
    const { usePlaceComparison } = loadModule(file('composables/usePlaceComparison.ts'), {
        '@/place-analysis': loadModule(new URL('../../resources/js/place-analysis.ts', import.meta.url)),
        '@/composables/usePlaceAnalysis': { usePlaceAnalysis },
    })
    return { calls, a: usePlaceAnalysis(), b: usePlaceComparison(), dispose: () => cleanups.forEach(fn => fn()) }
}
function ok(call) {
    call.resolve(responseFor(call.request, { poi: 'READY', satellite: 'READY', air: 'READY' }))
}

test('B replaces only its own pending requests and cannot alter A, even with late responses', async () => {
    const { calls, a, b, dispose } = harness()
    try {
        a.setInput(input)
        const olderA = a.loadAll()
        const olderB = b.choose(second(.14), { radius: 500, date: '2024-08-15' })
        const currentB = b.choose(second(.15), { radius: 750, date: '2024-05-07' })
        assert.equal(calls.length, 9)
        assert.ok(calls.slice(3, 6).every(call => call.signal.aborted))
        assert.ok(calls.slice(0, 3).every(call => !call.signal.aborted))
        calls.slice(6).forEach(ok)
        await currentB
        calls.slice(3, 6).forEach(ok)
        await olderB
        assert.equal(b.state.map.value.place.point.lon, .15)
        assert.equal(b.state.map.value.radius_m, 750)
        assert.equal(b.satellite.value.selected.date, '2024-05-07')
        assert.equal(a.blocks.poi.phase, 'loading')
        calls.slice(0, 3).forEach(ok)
        await olderA
        assert.equal(a.map.value.place.point.lon, .12)
        assert.equal(b.state.map.value.place.point.lon, .15)
        b.reset()
        assert.equal(b.state.map.value, null)
        assert.equal(a.map.value.place.point.lon, .12)
    } finally { dispose() }
})

test('changing B radius keeps its station request and excludes stale NDVI for the previous radius', async () => {
    const { calls, b, dispose } = harness()
    try {
        const first = b.choose(second(.15), { radius: 500, date: '2024-08-15' })
        calls.slice(0, 3).forEach(ok)
        await first
        const air = b.state.blocks.air.response
        b.editRadius(800)
        assert.equal(b.state.blocks.air.response, air)
        assert.deepEqual(calls.slice(3).map(call => call.request.blocks[0]), ['poi', 'satellite'])
        assert.ok(calls.slice(3).every(call => call.request.radius_m === 800))
        const bSummary = summary.placeComparisonSummary(b.state.blocks, 800)
        assert.equal(bSummary.satellite.coverage, null)
        assert.equal(bSummary.satellite.loading, true)
        calls.slice(3).forEach(ok)
    } finally { dispose() }
})

test('comparison distinguishes numeric zero from unknown, conditions and provider failure', () => {
    const response = responseFor(input, { poi: 'READY' })
    response.blocks.poi.data.counts_by_category.grocery = 0
    response.blocks.poi.data.counts_by_category.pharmacy = null
    response.blocks.poi.coverage.status = 'PARTIAL'
    const a = summary.placeComparisonSummary({
        poi: { phase: 'ready', response },
        satellite: { phase: 'unavailable', response: null },
        air: { phase: 'error', response: null, error: { code: 'SELECTION_EXPIRED' } },
    }, 500)
    assert.equal(a.poi.counts.grocery, 0)
    assert.equal(a.poi.counts.pharmacy, null)
    assert.equal(a.poi.condition, 'Частичное покрытие')
    assert.match(a.air.text, /Подтверждение устарело/)
    assert.equal(a.satellite.text, 'Данные недоступны')
    assert.equal(a.poi.text, '')
})


test('comparison keeps dining independent of failed POI and only for the current radius', () => {
    const response = responseFor(input, { poi: 'ERROR' })
    const data = { coverage: 'COVERED', places: [] }
    response.blocks.poi.dining = { status: 'READY', data }
    const blocks = { poi: { phase: 'error', response }, satellite: { phase: 'idle' }, air: { phase: 'idle' } }
    const result = radius => summary.placeComparisonSummary(blocks, radius).poi
    assert.deepEqual(result(500).counts, { food: 0 })
    assert.equal(result(500).foodSource, 'Cafe_QGIS')
    data.coverage = 'PARTIAL'
    assert.equal(result(500).counts.food, null)
    assert.equal(result(800).dining, undefined)
    assert.deepEqual(result(800).counts, {})
})

test('B date selector keeps its catalogue while loading and rejects a late previous date', async () => {
    const { calls, b, dispose } = harness()
    try {
        const first = b.choose(second(.15), { radius: 500, date: '2024-08-15' })
        calls.slice(0, 3).forEach(ok)
        await first
        b.editDate('2024-05-07')
        assert.equal(b.satellite.value, null)
        assert.equal(b.satelliteCatalog.value.available_dates.length, 2)
        b.editDate('2024-08-15')
        assert.equal(calls[3].signal.aborted, true)
        ok(calls[4])
        ok(calls[3])
        await new Promise(resolve => setImmediate(resolve))
        assert.equal(b.satellite.value.selected.date, '2024-08-15')
    } finally { dispose() }
})

test('retry after the resolved address moves reloads every block of B', async () => {
    const { calls, b, dispose } = harness()
    try {
        const address = { input: { kind: 'address', address_id: 'osm:node:1' }, point: { lon: .4, lat: .5 }, label: 'Synthetic B' }
        const first = b.choose(address, { radius: 500, date: '2024-08-15' })
        ok(calls[0])
        ok(calls[1])
        await new Promise(resolve => setImmediate(resolve))
        assert.equal(b.satelliteCatalog.value.available_dates.length, 2)

        const changed = responseFor(calls[2].request, { air: 'READY' })
        changed.place.point.lon = .41
        calls[2].resolve(changed)
        await first
        assert.equal(b.state.blocks.air.error.code, 'ADDRESS_POINT_CHANGED')
        assert.equal(b.satelliteCatalog.value, null)
        assert.equal(b.state.map.value, null)

        b.retry('air')
        assert.deepEqual(calls.slice(3).map(call => call.request.blocks[0]), ['poi', 'satellite', 'air'])
        calls.slice(3).forEach(ok)
        await new Promise(resolve => setImmediate(resolve))
        assert.ok(Object.values(b.state.blocks).every(block => block.phase === 'ready'))
    } finally { dispose() }
})

test('the same release name with a different or missing manifest cannot establish NDVI comparability', () => {
    const response = responseFor({ ...input, date: '2024-08-15' }, { satellite: 'READY' })
    const blocks = { satellite: { phase: 'ready', response }, poi: { phase: 'idle' }, air: { phase: 'idle' } }
    const version = () => summary.placeComparisonSummary(blocks, response.radius_m).satellite.version
    const original = version()
    assert.ok(original)
    response.blocks.satellite.data.selected.manifest_sha256 = '3'.repeat(64)
    assert.notEqual(version(), original)
    delete response.blocks.satellite.data.selected.manifest_sha256
    assert.equal(version(), null)
})
