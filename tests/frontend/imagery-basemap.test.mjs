import { test } from 'node:test'
import assert from 'node:assert/strict'
import { setImmediate } from 'node:timers/promises'
import { loadModule } from './support/vue-component.mjs'

async function setup(t) {
    t.mock.timers.enable({ apis: ['setTimeout'] })
    let visible = ['first']
    const sources = new Map(), layers = new Map([['vector', { visibility: 'visible' }]])
    const loaded = new Map()
    const map = {
        style: { tileManagers: {} },
        getBounds: () => ({ getWest: () => 92, getEast: () => 93, getNorth: () => 57, getSouth: () => 56 }),
        getZoom: () => 14,
        getSource: id => sources.get(id),
        addSource(id, value) {
            sources.set(id, value)
            loaded.set(id, new Set())
            map.style.tileManagers[id] = { getRenderableIds: () => visible.filter(key => loaded.get(id).has(key)) }
        },
        removeSource(id) { sources.delete(id); delete map.style.tileManagers[id] },
        getLayer: id => layers.get(id), addLayer: layer => layers.set(layer.id, layer), removeLayer: id => layers.delete(id),
        getLayoutProperty: id => layers.get(id).visibility,
        setLayoutProperty: (id, key, value) => { layers.get(id)[key] = value },
        setPaintProperty() {},
    }
    const imagery = loadModule(new URL('../../resources/js/api/imagery.ts', import.meta.url), {}, {
        fetch: async () => ({ ok: true, json: async () => ({ provider: 'google_direct' }) }),
    })
    const { useImageryBasemap } = loadModule(new URL('../../resources/js/composables/useImageryBasemap.ts', import.meta.url), { '@/api/imagery': imagery })
    const state = useImageryBasemap({ map: () => map, replacedBaseLayers: () => ['vector'], beforeLayer: () => undefined })
    t.after(() => state.dispose())
    const source = () => [...sources.keys()][0]
    const success = (key = visible[0], sourceId = source()) => {
        loaded.get(sourceId).add(key)
        state.onSourceData({ sourceId, tile: { hasData: () => true } })
    }
    const start = async () => { state.select(true); await setImmediate() }
    const move = keys => { visible = keys; state.onMoveEnd() }
    await start()
    return { state, map, source, success, start, move, loseTiles: () => loaded.get(source()).clear(), tick: ms => t.mock.timers.tick(ms) }
}

test('imagery success then movement with stalled tiles restores vector and permits retry', async t => {
    const { state, map, success, start, move, tick } = await setup(t)
    success()
    assert.equal(state.mode.value, 'satellite')
    move(['second'])
    tick(7999)
    assert.equal(state.mode.value, 'satellite')
    tick(1)
    assert.equal(state.mode.value, 'map')
    assert.equal(state.error.value, true)
    assert.equal(map.getLayoutProperty('vector'), 'visible')
    await start()
    success()
    assert.equal(state.mode.value, 'satellite')
    assert.equal(state.error.value, false)
})

test('initial imagery tile failure times out independently', async t => {
    const { state, tick } = await setup(t)
    tick(8000)
    assert.equal(state.mode.value, 'map')
    assert.equal(state.error.value, true)
})

test('one tile error preserves cached or newly loaded imagery; unrelated and old source events are ignored', async t => {
    const { state, source, success, start, move, tick } = await setup(t)
    const old = source()
    success()
    move(['first', 'second'])
    state.onError({ sourceId: old })
    tick(8000)
    assert.equal(state.mode.value, 'satellite')
    move(['second', 'third'])
    state.onError({ sourceId: old })
    success('third')
    tick(8000)
    assert.equal(state.mode.value, 'satellite')
    state.select(false)
    await start()
    success()
    assert.notEqual(source(), old)
    state.onError({ sourceId: old })
    state.onError({ sourceId: 'pa-satellite-ndvi' })
    tick(8000)
    assert.equal(state.mode.value, 'satellite')
    move(['fourth'])
    success('fourth', old)
    tick(8000)
    assert.equal(state.mode.value, 'map')
})

test('repeated errors do not extend the current viewport deadline', async t => {
    const { state, source, success, move, tick } = await setup(t)
    success()
    move(['second'])
    tick(7000)
    state.onError({ sourceId: source() })
    tick(1000)
    assert.equal(state.mode.value, 'map')
})

test('a current source error starts a new bounded check without movement', async t => {
    const { state, source, success, loseTiles, tick } = await setup(t)
    success()
    tick(8000)
    loseTiles()
    state.onError({ sourceId: source() })
    tick(7999)
    assert.equal(state.mode.value, 'satellite')
    tick(1)
    assert.equal(state.mode.value, 'map')
    assert.equal(state.error.value, true)
})

test('switching to vector cancels pending recovery and ignores late success and error', async t => {
    const { state, source, success, move, tick } = await setup(t)
    const old = source()
    success()
    move(['second'])
    state.select(false)
    success('second', old)
    state.onError({ sourceId: old })
    tick(8000)
    assert.equal(state.mode.value, 'map')
    assert.equal(state.error.value, false)
})
