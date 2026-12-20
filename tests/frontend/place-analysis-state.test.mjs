import { geocodingModule } from './support/geocoding.mjs'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as vue from 'vue'
import { loadModule } from './support/vue-component.mjs'
import { input, recommendLatest, responseFor } from './fixtures/place-analysis.mjs'
const errors = loadModule(new URL('../../resources/js/api/errors.ts', import.meta.url))
const api = loadModule(new URL('../../resources/js/api/placeAnalysis.ts', import.meta.url), { './errors': errors, './geocoding': geocodingModule(errors) })
function setup(timeoutMs = 1000, comparison = false) {
    const pending = []; let cleanup
    const { usePlaceAnalysis } = loadModule(new URL('../../resources/js/composables/usePlaceAnalysis.ts', import.meta.url), {
        vue: { ...vue, onBeforeUnmount: fn => { cleanup = fn } }, '@/api/errors': errors,
        '@/api/placeAnalysis': { ...api, fetchPlaceAnalysis: (request, signal) => new Promise((resolve, reject) => pending.push({ request, signal, resolve, reject })) },
    })
    const state = usePlaceAnalysis({ timeoutMs, comparison }); state.setInput(input)
    return { state, pending, cleanup: () => cleanup() }
}
const finish = (p, statuses = {}) => p.resolve(responseFor(p.request, statuses))
const nextTurn = () => new Promise(resolve => setImmediate(resolve))
test('independent delivery and retry do not wait for or reset other blocks', async () => {
    const { state, pending, cleanup } = setup()
    const all = state.loadAll()
    finish(pending[0], { poi: 'READY' }); await nextTurn()
    assert.equal(state.blocks.poi.phase, 'ready'); assert.equal(state.blocks.air.phase, 'loading')
    pending[2].reject(new errors.ApiRequestError('http', 503)); finish(pending[1]); await all
    assert.equal(state.blocks.air.phase, 'error'); assert.equal(state.blocks.satellite.phase, 'unavailable')
    const before = state.blocks.poi.response; const retry = state.load('air'); assert.equal(pending.length, 4)
    finish(pending[3]); await retry
    assert.equal(state.blocks.poi.response, before); assert.equal(state.blocks.air.phase, 'unavailable'); cleanup()
})
test('unavailable sources and invalid parameters forbid a retry but allow a new analysis', async () => {
    const { state, pending, cleanup } = setup()
    const first = state.loadAll()
    finish(pending[0])
    finish(pending[1])
    pending[2].reject(new errors.ApiRequestError('http', 422))
    await first
    for (const key of ['poi', 'satellite', 'air']) {
        assert.equal(state.blocks[key].retryable, false)
        await state.load(key, { preserveResponse: true })
    }
    assert.equal(pending.length, 3)
    const second = state.loadAll()
    assert.equal(pending.length, 6)
    for (const p of pending.slice(3)) finish(p)
    await second
    cleanup()
})
test('429 gates only manual retries of the failed block until Retry-After expires', async t => {
    t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: Date.UTC(2026, 0, 1) })
    const { state, pending, cleanup } = setup()
    const all = state.loadAll()
    finish(pending[0], { poi: 'READY' })
    finish(pending[1])
    pending[2].reject(new errors.ApiRequestError('http', 429, null, '2'))
    await all
    const poi = state.blocks.poi.response
    t.mock.timers.tick(1999)
    assert.equal(state.blocks.air.retryBlocked, true)
    await state.load('air')
    t.mock.timers.tick(1)
    assert.equal(state.blocks.air.retryBlocked, false)
    assert.equal(pending.length, 3)
    const retry = state.load('air')
    pending[3].reject(new errors.ApiRequestError('http', 429, null, new Date(Date.now() + 5000).toUTCString()))
    await retry
    assert.equal(state.blocks.air.retryBlocked, true)
    assert.equal(state.blocks.poi.response, poi)
    state.setInput(null)
    assert.equal(state.blocks.air.retryBlocked, false)
    cleanup()
})
test('date preserves pending POI/air and old request echo, selection invalidates only air, radius invalidates POI and satellite', async () => {
    const { state, pending, cleanup } = setup()
    const all = state.loadAll()
    state.setInput({ ...input, date: '2024-01-01' })
    assert.equal(pending[0].signal.aborted, false); assert.equal(pending[1].signal.aborted, true); assert.equal(pending[2].signal.aborted, false)
    pending.forEach(p => finish(p, { poi: 'READY' })); await all
    assert.equal(state.blocks.poi.phase, 'ready'); assert.equal(state.blocks.air.phase, 'unavailable'); assert.equal(state.blocks.satellite.phase, 'idle')
    state.setInput({ ...input, date: '2024-01-01', stations: { selected_ids: ['x'], radius_m: 1000 } })
    assert.equal(state.blocks.poi.phase, 'ready'); assert.equal(state.blocks.air.phase, 'idle')
    state.setInput({ ...input, radius_m: 1000 }); assert.equal(state.map.value, null)
    assert.equal(state.blocks.poi.phase, 'stale')
    assert.equal(state.blocks.air.phase, 'idle')
    cleanup()
})
test('comparison radius keeps air, rejects an old satellite reply, and leaves the map to POI', async () => {
    const { state, pending, cleanup } = setup(1000, true)
    try {
        const satellite = state.load('satellite')
        finish(pending[0], { satellite: 'READY' }); await satellite
        const lastSatellite = state.blocks.satellite.response
        const delayedSatellite = state.load('satellite', { preserveResponse: true })
        const delayedAir = state.load('air')
        state.setInput({ ...input, radius_m: 800 })
        assert.equal(pending[1].signal.aborted, true)
        assert.equal(pending[2].signal.aborted, false)
        assert.equal(state.blocks.satellite.response, lastSatellite)
        finish(pending[1], { satellite: 'READY' }); finish(pending[2], { air: 'READY' })
        await Promise.all([delayedSatellite, delayedAir])
        const air = state.blocks.air.response
        assert.equal(air.radius_m, 500)
        assert.equal(state.map.value, null)
        assert.equal(state.blocks.satellite.response, lastSatellite)

        const run = state.load('poi')
        finish(pending[3], { poi: 'READY' }); await run
        assert.equal(state.map.value.radius_m, 800)
        assert.equal(state.blocks.air.response, air)
        const recalculate = state.load('satellite', { preserveResponse: true })
        state.setSatelliteEnabled(false)
        finish(pending[4], { satellite: 'READY' }); await recalculate
        assert.equal(state.blocks.satellite.response, null)
        assert.equal(state.map.value.radius_m, 800)
        await state.load('satellite')
        assert.equal(pending.length, 5)
    } finally { cleanup() }
})
test('place A-B-A and unmount reject late response, error and finally', async () => {
    const { state, pending, cleanup } = setup()
    const old = state.loadAll()
    const first = state.blocks.poi.request
    assert.equal(first.kind, 'poi')
    assert.equal(first.revision, state.revision.value)
    state.setInput({ place: { kind: 'point', lon: .13, lat: .23 } }); state.setInput(input)
    assert.equal(state.revision.value, first.revision + 2)
    assert.equal(state.blocks.poi.request, null)
    const current = state.load('poi'); assert.equal(pending[0].signal.aborted, true)
    assert.notEqual(state.blocks.poi.request.id, first.id)
    assert.equal(state.blocks.poi.request.revision, state.revision.value)
    finish(pending[0], { poi: 'READY' }); pending[1].reject(new Error('private')); finish(pending[2]); await old
    assert.equal(state.blocks.poi.phase, 'loading'); assert.equal(state.blocks.satellite.phase, 'stale'); assert.equal(state.map.value, null)
    cleanup(); finish(pending[3], { poi: 'READY' }); await current
    assert.equal(state.blocks.poi.phase, 'idle'); assert.equal(state.map.value, null)
})
test('a late reply cannot beat a delayed timeout callback after tab suspension', async t => {
    t.mock.timers.enable({ apis: ['Date'], now: Date.UTC(2026, 0, 1) })
    const { state, pending, cleanup } = setup(20_000)
    state.setInput({ ...input, date: '2024-08-15' })
    const loading = state.load('satellite')
    const request = state.blocks.satellite.request
    assert.equal(request.radiusM, 500)
    assert.equal(request.date, '2024-08-15')
    t.mock.timers.setTime(request.startedAt + 20_001)
    finish(pending[0], { satellite: 'READY' })
    await loading
    assert.equal(state.blocks.satellite.error.kind, 'timeout')
    assert.equal(state.map.value, null)
    cleanup()
})
test('timeout is bounded even if fetch ignores abort, late success cannot overwrite retry', async () => {
    const { state, pending, cleanup } = setup(10)
    await state.load('air'); assert.equal(state.blocks.air.error.kind, 'timeout'); assert.equal(pending[0].signal.aborted, true)
    const previous = state.blocks.air.request
    const retry = state.load('air'); finish(pending[1]); await retry
    assert.equal(state.blocks.air.request.revision, previous.revision)
    assert.notEqual(state.blocks.air.request.id, previous.id)
    finish(pending[0], { air: 'READY' }); await Promise.resolve()
    assert.equal(state.blocks.air.phase, 'unavailable'); cleanup()
})
test('cancelling an analysis releases its caller even if the transport stays pending', async () => {
    const { state, pending, cleanup } = setup()
    try {
        const loading = state.load('poi')
        state.cancelLoading()
        const settled = await Promise.race([
            loading.then(() => true),
            nextTurn().then(() => false),
        ])
        assert.equal(settled, true)
        assert.equal(pending[0].signal.aborted, true)
        assert.equal(state.blocks.poi.phase, 'idle')
        assert.deepEqual(state.cancelledBlocks.value, ['poi'])
        finish(pending[0], { poi: 'READY' })
        await nextTurn()
        assert.equal(state.map.value, null)
        const resumed = state.load('poi')
        assert.deepEqual(state.cancelledBlocks.value, [])
        finish(pending[1], { poi: 'READY' })
        await resumed
        assert.equal(state.blocks.poi.phase, 'ready')
    } finally { cleanup() }
})

test('cancellation keeps an earlier result and follows the current block inputs', async () => {
    const { state, pending, cleanup } = setup()
    try {
        const air = state.load('air')
        finish(pending[0], { air: 'READY' }); await air
        const previous = state.blocks.air.response
        const refresh = state.load('air', { preserveResponse: true })
        const satellite = state.load('satellite')
        state.cancelLoading()
        await Promise.all([refresh, satellite])
        assert.deepEqual(state.cancelledBlocks.value, ['satellite', 'air'])
        assert.equal(state.blocks.air.response, previous)
        assert.equal(state.blocks.air.phase, 'ready')

        state.setInput({ ...input, date: '2024-01-01' })
        assert.deepEqual(state.cancelledBlocks.value, ['air'])
        state.setInput({ ...input, place: { kind: 'point', lon: .15, lat: .25 } })
        assert.deepEqual(state.cancelledBlocks.value, [])
    } finally { cleanup() }
})
test('changed resolver origin invalidates all dependent results until explicit update', async () => {
    const { state, pending, cleanup } = setup(); state.setInput({ place: { kind: 'address', address_id: 'osm:node:1' } })
    const all = state.loadAll(); finish(pending[0], { poi: 'READY' }); await nextTurn()
    const changed = responseFor(pending[1].request); changed.place.point.lon += .01; pending[1].resolve(changed)
    finish(pending[2]); await all
    assert.equal(state.blocks.poi.phase, 'idle'); assert.equal(state.blocks.satellite.error.code, 'ADDRESS_POINT_CHANGED'); assert.equal(state.map.value, null)
    const retry = state.load('satellite')
    assert.deepEqual(pending.slice(3).map(p => p.request.blocks[0]), ['poi', 'satellite', 'air'])
    pending.slice(3).forEach(p => finish(p, { poi: 'READY', satellite: 'READY', air: 'READY' }))
    await retry
    assert.ok(Object.values(state.blocks).every(block => block.phase === 'ready'))
    cleanup()
})
function externalPlace() {
    return { kind: 'address', selection_id: '12345678-1234-4234-8234-123456789012', label: 'Synthetic', point: { lon: .4, lat: .5 }, building: null,
        address: { provider_id: 'fixture', components: { country_code: 'ru', locality: null, street: 'Synthetic', number: { raw: '10', key: '10', base: '10', fraction: null, letter: null, corpus: null, structure: null, parse_status: 'COMPLETE' } },
            precision: { level: 'house', reason: null, accuracy_m: null, accuracy_reason: 'NOT_VALIDATED' }, number_match: 'EXACT',
            source: { provider: 'geoapify', provider_result_type: 'building', observed_at: null, source_updated_at: null, received_at: '2026-11-15T00:00:00Z', normalization_version: 1,
                attribution: [{ text: 'Powered by Geoapify', url: 'https://www.geoapify.com/' }] }, scope_id: 'scope', scope_sha256: 'a'.repeat(64) } }
}
test('renewed authorization preserves ready blocks and rejects late replies from the old token', async () => {
    const { state, pending, cleanup } = setup()
    const c = externalPlace()
    const external = token => ({ analysis_version: 2, place: { kind: 'address', selection_token: token }, expected_place: c })
    const reply = p => ({ ...responseFor({ ...p.request, place: { kind: 'point', ...c.point } }), analysis_version: 2, place: structuredClone(c) })
    try {
        state.setInput(external('old')); const all = state.loadAll()
        pending[0].resolve(reply(pending[0])); await nextTurn()
        const ready = state.blocks.poi.response
        state.setInput(external('new'))
        assert.equal(state.blocks.poi.response, ready); assert.equal(state.blocks.poi.phase, 'unavailable')
        assert.equal(pending[1].signal.aborted, true)
        pending[1].reject(new errors.ApiRequestError('http', 410, 'SELECTION_EXPIRED'))
        pending[2].resolve(reply(pending[2])); await all
        assert.equal(state.blocks.satellite.error, null); assert.equal(state.blocks.air.phase, 'idle')
        const reload = state.load('satellite')
        state.retireSelection(); assert.equal(state.input.value.place.selection_token, '')
        assert.equal(state.blocks.poi.response, ready)
        assert.equal(state.blocks.satellite.phase, 'error'); assert.equal(state.blocks.satellite.error.code, 'SNAPSHOT_EXPIRED')
        pending[3].resolve(reply(pending[3])); await reload
        assert.equal(state.blocks.satellite.phase, 'error')
        await state.load('poi'); assert.equal(pending.length, 4)
    } finally { cleanup() }
})

test('partial POI stays visible during a failed retry until the radius changes', async () => {
    const { state, pending, cleanup } = setup()
    const first = state.load('poi')
    const response = responseFor(pending[0].request, { poi: 'READY' })
    response.blocks.poi.availability_by_category = { grocery: { status: 'ERROR' } }
    response.blocks.poi.data.counts_by_category.grocery = null
    pending[0].resolve(response)
    await first
    const retry = state.load('poi')
    assert.equal(state.blocks.poi.response.blocks.poi.data.counts_by_category.pharmacy, 1)
    pending[1].reject(new Error())
    await retry
    assert.equal(state.blocks.poi.phase, 'error')
    assert.equal(state.blocks.poi.response.blocks.poi.data.counts_by_category.grocery, null)
    state.setInput({ ...input, radius_m: 777 })
    assert.equal(state.blocks.poi.response, null)
    cleanup()
})

function setupRequests() {
    const { state, cleanup, pending } = setup()
    const { useAnalysisRequests } = loadModule(new URL('../../resources/js/composables/useAnalysisRequests.ts', import.meta.url), {
        '@/place-analysis': loadModule(new URL('../../resources/js/place-analysis.ts', import.meta.url)),
        './useAnalysisMapData': loadModule(new URL('../../resources/js/composables/useAnalysisMapData.ts', import.meta.url)),
    })
    const place = vue.ref({ id: null, lon: .1, lat: .2, label: 'Synthetic' })
    const scope = vue.effectScope()
    const requests = scope.run(() => useAnalysisRequests(state, place, vue.ref(true), vue.ref(true)))
    return { state, place, pending, requests, stop: () => { scope.stop(); cleanup() } }
}

test('changing place or disposing the scope cancels a pending radius recalculation', t => {
    t.mock.timers.enable({ apis: ['setTimeout'] })
    const { requests, pending, place, stop } = setupRequests()
    requests.start()
    requests.radius.value = 800
    requests.applyRadius()
    t.mock.timers.tick(200)
    place.value = { ...place.value, lon: .4 }
    requests.resetPlace()
    requests.start()
    t.mock.timers.tick(350)
    assert.equal(pending.length, 6)
    assert.ok(pending.slice(3).every(p => p.request.place.lon === .4 && p.request.radius_m === 800))
    requests.radius.value = 650
    requests.applyRadius()
    stop()
    t.mock.timers.tick(350)
    assert.equal(pending.length, 6)
})

test('the first catalog waits for explicit date selection even with a recommendation', async t => {
    const { state, place, pending, requests, stop } = setupRequests()
    t.after(stop)
    requests.start()
    const catalog = responseFor(pending[1].request, { satellite: 'READY' })
    recommendLatest(catalog.blocks.satellite.data)
    pending[1].resolve(catalog)
    await nextTurn()
    assert.deepEqual(pending.map(p => p.request.blocks[0]), ['poi', 'satellite', 'air'])
    assert.equal(catalog.blocks.satellite.data.selected.reason, 'DATE_NOT_SELECTED')
    assert.equal(requests.realDate.value, '')
    assert.equal(requests.mapData.satelliteLayers.value, null)
    requests.chooseSatelliteDate('2024-08-15')
    assert.deepEqual(pending[3].request.blocks, ['satellite'])
    finish(pending[3], { satellite: 'READY' })
    await nextTurn()
    assert.equal(requests.realDate.value, '2024-08-15')
    assert.equal(state.input.value.date, requests.realDate.value)
    assert.equal(state.blocks.satellite.response.date, requests.realDate.value)
    assert.equal(state.map.value.date, null)
    assert.equal(requests.mapData.satelliteData.value.selected.mean_ndvi, 0.44)
    assert.ok(requests.mapData.satelliteLayers.value.ndvi)
    requests.loadBlock('air')
    assert.equal(state.blocks.satellite.phase, 'ready')
    place.value = { ...place.value, lon: .3 }
    requests.resetPlace()
    requests.start()
    const old = pending.at(-2)
    const late = responseFor(old.request, { satellite: 'READY' })
    recommendLatest(late.blocks.satellite.data)
    requests.setSatelliteEnabled(false)
    old.resolve(late)
    await nextTurn()
    assert.equal(requests.realDate.value, '')
    assert.equal(requests.mapData.satelliteData.value, null)
})

test('legacy catalog date selection respects the radius, manual choice and disabling vegetation', async t => {
    t.mock.timers.enable({ apis: ['setTimeout'] })
    const { place, pending, requests, stop } = setupRequests()
    t.after(stop)
    requests.start()
    finish(pending[1], { satellite: 'READY' })
    await nextTurn()
    assert.equal(requests.realDate.value, '')
    assert.equal(pending.length, 3)
    requests.chooseSatelliteDate('2024-08-15')
    assert.deepEqual(pending.map(p => p.request.blocks[0]), ['poi', 'satellite', 'air', 'satellite'])
    place.value = { ...place.value, lon: .3 }
    requests.resetPlace()
    requests.start()
    assert.equal(requests.realDate.value, '')
    assert.equal(pending[3].signal.aborted, true)
    requests.chooseSatelliteDate('2024-05-07')
    place.value = { ...place.value, lon: .4 }
    requests.resetPlace()
    requests.start()
    assert.equal(pending.at(-2).request.date, undefined)
    const before = pending.length
    requests.radius.value = 650
    requests.applyRadius()
    assert.equal(pending[before - 1].signal.aborted, true)
    t.mock.timers.tick(300)
    requests.radius.value = 1100
    assert.equal(requests.applyRadius(), true)
    assert.equal(requests.applyRadius(), false)
    requests.chooseSatelliteDate('2024-08-15')
    assert.equal(requests.realDate.value, '')
    t.mock.timers.tick(349)
    assert.equal(pending.length, before)
    t.mock.timers.tick(1)
    assert.equal(pending.length, before + 3)
    assert.equal(pending.at(-1).request.radius_m, 1000)
    assert.deepEqual(pending.at(-3).request.blocks, ['poi'])
    assert.deepEqual(pending.at(-2).request.blocks, ['air'])
    assert.deepEqual(pending.at(-1).request.blocks, ['satellite'])
    const old = pending.at(-1)
    requests.setSatelliteEnabled(false)
    assert.equal(old.signal.aborted, true)
    assert.equal(requests.realDate.value, '')
    assert.equal(requests.mapData.satelliteCatalog.value, null)
    requests.setSatelliteEnabled(true)
    assert.equal(pending.length, before + 4)
    assert.deepEqual(pending.at(-1).request.blocks, ['satellite'])
})

test('reconfirmation preserves ready results and never commits a draft radius', async t => {
    t.mock.timers.enable({ apis: ['setTimeout'] })
    const { requests, pending, state, stop } = setupRequests()
    t.after(stop)
    const place = externalPlace()
    const token = value => ({ place, selection_id: place.selection_id, selection_token: value })
    requests.acceptAuthorization(token('first'), false)
    requests.start()
    const response = responseFor({ ...pending[0].request, place: { kind: 'point', ...place.point } }, { poi: 'READY' })
    pending[0].resolve({ ...response, analysis_version: 2, place })
    await nextTurn()
    const ready = state.blocks.poi.response
    requests.radius.value = 800
    requests.geocodingAuthorizationExpired.value = true
    requests.loadBlock('poi')
    assert.equal(requests.applyRadius(), false)
    assert.equal(pending.length, 3)
    assert.deepEqual(requests.acceptAuthorization(token('second'), true), { renewed: true, radiusChanged: false })
    assert.deepEqual(pending.slice(3).map(p => p.request.blocks[0]), ['satellite', 'air'])
    assert.ok(pending.slice(3).every(p => p.request.radius_m === 500 && p.request.place.selection_token === 'second'))
    assert.equal(state.blocks.poi.response, ready)
    assert.deepEqual(requests.acceptAuthorization(token('third'), false), { renewed: true, radiusChanged: true })
    assert.equal(pending.length, 5)
    t.mock.timers.tick(350)
    assert.deepEqual(pending.slice(5).map(p => p.request.blocks[0]), ['poi', 'air', 'satellite'])
    assert.ok(pending.slice(5).every(p => p.request.radius_m === 800 && p.request.place.selection_token === 'third'))
    assert.equal(requests.appliedRadius.value, 800)
    requests.retireGeocodingSelection()
    requests.loadBlock('poi')
    assert.equal(pending.length, 8)
})

test('vegetation enabled after expiry waits for reconfirmation and respects a later opt-out', async t => {
    const { requests, pending, stop } = setupRequests()
    t.after(stop)
    const place = externalPlace()
    const token = value => ({ place, selection_id: place.selection_id, selection_token: value })
    requests.setSatelliteEnabled(false)
    requests.acceptAuthorization(token('first'), false)
    requests.start()
    for (const p of pending) {
        const response = responseFor({ ...p.request, place: { kind: 'point', ...place.point } }, { poi: 'READY', air: 'READY' })
        p.resolve({ ...response, analysis_version: 2, place })
    }
    await nextTurn()
    requests.geocodingAuthorizationExpired.value = true
    requests.setSatelliteEnabled(true)
    assert.equal(pending.length, 2)
    requests.setSatelliteEnabled(false)
    requests.acceptAuthorization(token('second'), false)
    assert.equal(pending.length, 2)
    requests.geocodingAuthorizationExpired.value = true
    requests.setSatelliteEnabled(true)
    assert.equal(pending.length, 2)
    requests.acceptAuthorization(token('third'), false)
    assert.equal(pending.length, 3)
    assert.deepEqual(pending[2].request.blocks, ['satellite'])
    assert.equal(pending[2].request.place.selection_token, 'third')
})

test('primary and comparison radii share rounding and bounds without inventing a value for invalid input', () => {
    const { normalizeAnalysisRadius } = loadModule(new URL('../../resources/js/place-analysis.ts', import.meta.url))
    assert.deepEqual([199, 200, 500.4, 500.5, 1000, 1001, NaN, Infinity, -Infinity].map(normalizeAnalysisRadius),
        [200, 200, 500, 501, 1000, 1000, null, null, null])
})

test('changing places rechecks A and B, drops an invalid pair and ignores a late catalog', async t => {
    t.mock.timers.enable({ apis: ['setTimeout'] })
    const { useSatelliteDateSwipe } = loadModule(new URL('../../resources/js/composables/useSatelliteDateSwipe.ts', import.meta.url))
    const { place, pending, requests, stop } = setupRequests()
    const scope = vue.effectScope()
    t.after(() => { scope.stop(); stop() })
    const swipe = scope.run(() => useSatelliteDateSwipe(requests.mapData,
        () => true, requests.realDate, requests.chooseSatelliteDate))
    requests.start()
    requests.chooseSatelliteDate('2024-05-07')
    finish(pending.at(-1), { satellite: 'READY' })
    await nextTurn()
    swipe.setDateB('2024-05-07')
    assert.equal(swipe.dateB.value, '')
    swipe.setDateB('2024-08-15')
    requests.radius.value = 800
    requests.applyRadius()
    t.mock.timers.tick(350)
    const old = pending.at(-1)
    place.value = { ...place.value, lon: .6 }
    requests.resetPlace()
    requests.start()
    const current = pending.at(-2)
    const response = responseFor(current.request, { satellite: 'READY' })
    const catalog = response.blocks.satellite.data
    catalog.available_dates = catalog.available_dates.slice(1)
    catalog.releases = catalog.releases.slice(1)
    current.resolve(response)
    await nextTurn()
    assert.equal(old.signal.aborted, true)
    assert.equal(requests.realDate.value, '')
    requests.chooseSatelliteDate('2024-08-15')
    assert.equal(pending.at(-1).request.date, '2024-08-15')
    finish(pending.at(-1), { satellite: 'READY' })
    await nextTurn()
    finish(old, { satellite: 'READY' })
    await nextTurn()
    assert.equal(requests.realDate.value, '2024-08-15')
    assert.equal(swipe.dateB.value, '')
    assert.equal(swipe.overlay.value, null)
})

test('only comparison can use the current satellite circle when POI fails after resizing', async () => {
    for (const satelliteFirst of [true, false]) {
        const { state, pending, cleanup } = setup()
        try {
            const original = state.load('satellite')
            finish(pending[0], { satellite: 'READY' })
            await original
            state.setInput({ ...input, radius_m: 800 })
            assert.equal(state.comparisonMap.value, null)
            const poi = state.load('poi')
            const satellite = state.load('satellite')
            if (satelliteFirst) {
                finish(pending[2], { satellite: 'READY' })
                await satellite
            }
            pending[1].reject(new errors.ApiRequestError('http', 503))
            await poi
            if (!satelliteFirst) {
                assert.equal(state.comparisonMap.value, null)
                finish(pending[2], { satellite: 'READY' })
                await satellite
            }
            assert.equal(state.comparisonMap.value.radius_m, 800)
            assert.equal(state.map.value, null)
            state.setInput({ ...input, radius_m: 800, place: { kind: 'point', lon: .15, lat: .25 } })
            assert.equal(state.comparisonMap.value, null)
        } finally { cleanup() }
    }
})
