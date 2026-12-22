import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as vue from 'vue'
import { loadModule } from './support/vue-component.mjs'

test('building statistics ignore a late response even when the map returns to the same scope', async () => {
    let dispose, scheduled
    const requests = []
    const errors = loadModule(new URL('../../resources/js/api/errors.ts', import.meta.url), {}, {
        fetch: (_, options) => new Promise(resolve => requests.push({ signal: options.signal, resolve })),
    })
    const { useBuildingStatistics } = loadModule(new URL('../../resources/js/composables/useBuildingStatistics.ts', import.meta.url), {
        '@/api/errors': errors,
        '@/api/buildings': loadModule(new URL('../../resources/js/api/buildings.ts', import.meta.url), { './errors': errors, '@/utils/buildingMap': loadModule(new URL('../../resources/js/utils/buildingMap.ts', import.meta.url)) }),
        vue: { ...vue, onBeforeUnmount: action => { dispose = action } },
    }, {
        setTimeout: action => { scheduled = action; return 1 },
        clearTimeout: () => { scheduled = null },
    })
    const stats = useBuildingStatistics(100)
    const first = { scope: 'circle', lon: .12, lat: .23, radius_m: 500 }
    const show = area => {
        stats.update(area, true)
        return scheduled()
    }
    const original = show(first)
    const intermediate = show({ ...first, radius_m: 800 })
    const latest = show(first)
    const reply = total => ({ ok: true, json: async () => ({
        scope: 'circle', snapshot_id: 1, map_limited: false, coverage: 'COVERED', found: total, total, counts: { residential: total },
        geometry: { type: 'FeatureCollection', features: [] },
    }) })
    assert.deepEqual(requests.map(request => request.signal.aborted), [true, true, false])
    requests[2].resolve(reply(3))
    await latest
    requests[0].resolve(reply(1))
    requests[1].resolve(reply(2))
    await Promise.all([original, intermediate])
    assert.equal(stats.buildingResult.value.total, 3)
    const hung = show({ ...first, radius_m: 700 })
    requests[3].resolve({ ok: true, json: () => new Promise(() => {}) })
    await hung
    assert.equal(requests[3].signal.reason.name, 'TimeoutError')
    assert.equal(stats.buildingRetryable.value, true)
    stats.retryBuildings(() => stats.update({ ...first, radius_m: 700 }, true))
    const retry = scheduled()
    requests[4].resolve(reply(5))
    await retry
    assert.equal(stats.buildingResult.value.total, 5)
    assert.equal(stats.buildingRetryable.value, false)
    const pending = show({ ...first, radius_m: 600 })
    dispose()
    assert.equal(requests[5].signal.aborted, true)
    requests[5].resolve(reply(4))
    await pending
    assert.equal(stats.buildingResult.value, null)
})

test('building totals require full coverage and consistent category counts', async () => {
    const body = { scope: 'viewport', snapshot_id: 1, map_limited: false, coverage: 'PARTIAL', found: 1,
        total: null, counts: { residential: 1 }, geometry: { type: 'FeatureCollection', features: [] } }
    const errors = loadModule(new URL('../../resources/js/api/errors.ts', import.meta.url), {}, {
        fetch: async () => new Response(JSON.stringify(body)),
    })
    const api = loadModule(new URL('../../resources/js/api/buildings.ts', import.meta.url), { './errors': errors, '@/utils/buildingMap': loadModule(new URL('../../resources/js/utils/buildingMap.ts', import.meta.url)) })
    const read = () => api.fetchBuildings({ scope: 'viewport' }, new AbortController(), 1000)
    assert.equal((await read()).total, null)
    body.total = 0
    await assert.rejects(read(), { kind: 'invalid_response' })
    body.total = null
    body.counts = { institutions: 1 }
    await assert.rejects(read(), { kind: 'invalid_response' })
    body.counts = { residential: 0 }
    await assert.rejects(read(), { kind: 'invalid_response' })
})
