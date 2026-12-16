import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as vue from 'vue'
import { loadModule } from './support/vue-component.mjs'

const source = path => new URL('../../resources/js/' + path + '.ts', import.meta.url)

test('terrain timeout keeps a newer selection, retries and clears the deadline only on DEM or teardown', () => {
    let dispose, deadline
    const { useMapTerrain } = loadModule(source('composables/useMapTerrain'), {
        vue: { ...vue, onBeforeUnmount: action => { dispose = action } },
    }, {
        setTimeout(action, ms) {
            assert.equal(ms, 8000)
            assert.equal(deadline, undefined)
            deadline = action
            return 1
        },
        clearTimeout(id) { if (id === 1) deadline = undefined },
    })
    let center = { lon: 1, lat: 2 }
    const jumps = []
    const map = {
        stop() {}, addSource() {}, removeSource() {}, setMaxPitch() {}, setTerrain() {},
        getCenter: () => [center.lon, center.lat], getZoom: () => 16, getBearing: () => 40,
        jumpTo: camera => jumps.push(camera),
    }
    const terrain = useMapTerrain(() => map, () => ({ center, bounds: null, focus: true }), () => assert.fail())
    terrain.setTerrainMode(true)
    terrain.setTerrainMode(true)
    terrain.onSourceData({ sourceId: 'pa-terrain', tile: {} })
    terrain.onSourceData({ sourceId: 'other', tile: { dem: {} } })
    center = { lon: 3, lat: 4 }
    deadline()
    assert.equal(terrain.terrainEnabled.value, false)
    assert.equal(terrain.terrainError.value, true)
    assert.deepEqual(jumps.at(-1), { center: [3, 4], zoom: 16, pitch: 0 })

    terrain.setTerrainMode(true)
    assert.equal(terrain.terrainError.value, false)
    terrain.onSourceData({ sourceId: 'pa-terrain', tile: { dem: {} } })
    assert.equal(deadline, undefined)
    terrain.setTerrainMode(false)
    terrain.setTerrainMode(true)
    assert.ok(deadline)
    dispose()
    assert.equal(deadline, undefined)
})

test('shadow updates share a frame, read the latest settings and cancel work on unmount', async () => {
    let dispose, frame, requests = 0
    const { useMapBuildingShadows } = loadModule(source('composables/useMapBuildingShadows'), {
        vue: { ...vue, onBeforeUnmount: action => { dispose = action } },
        '@/utils/buildingMap': loadModule(source('utils/buildingMap')),
        '@/utils/buildingShadows': loadModule(source('utils/buildingShadows')),
    }, {
        requestAnimationFrame(action) { frame = action; return ++requests },
        cancelAnimationFrame(id) { if (id === requests) frame = undefined },
    })
    const writes = []
    const map = { getSource: () => ({ setData: data => writes.push(data) }),
        getCenter: () => ({ lng: 93, lat: 56 }), getZoom: () => 10 }
    const enabled = vue.ref(false)
    const scope = vue.effectScope()
    const shadows = scope.run(() => useMapBuildingShadows(() => map, vue.shallowRef(null),
        () => ({ enabled: enabled.value, date: '2026-06-21', time: '12:00' })))
    shadows.scheduleBuildingShadows()
    assert.equal(requests, 0)
    enabled.value = true
    await vue.nextTick()
    shadows.scheduleBuildingShadows()
    assert.equal(requests, 1)
    frame()
    assert.ok(shadows.buildingShadowDaylight.value)
    writes.length = 0
    shadows.scheduleBuildingShadows()
    enabled.value = false
    await vue.nextTick()
    assert.equal(requests, 2)
    frame()
    assert.deepEqual(writes, [{ type: 'FeatureCollection', features: [] }])
    assert.equal(shadows.buildingShadowDaylight.value, null)
    for (let i = 0; i < 10; i++) shadows.scheduleBuildingShadows()
    assert.equal(requests, 2)
    enabled.value = true
    await vue.nextTick()
    assert.equal(requests, 3)
    dispose()
    scope.stop()
    assert.equal(frame, undefined)
})
