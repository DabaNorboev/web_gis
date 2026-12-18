import { test } from 'node:test'
import assert from 'node:assert/strict'
import { loadModule } from './support/vue-component.mjs'
import * as vue from 'vue'

const build = (ref, shallowRef, onBeforeUnmount, fetchAddressProfile) => loadModule(new URL('../../resources/js/composables/useAddressProfile.ts', import.meta.url), {
    vue: { ...vue, ref, shallowRef, onBeforeUnmount }, '@/api/profiles': { fetchAddressProfile },
}).useAddressProfile
function setup(api) {
    let cleanup
    const factory = build(vue.ref, vue.shallowRef, fn => { cleanup = fn }, api)
    return { state: factory('osm:way:1'), dispose() { cleanup() } }
}

test('profile radius changes clear old data and ignore late or disposed responses', async () => {
    const pending = []
    const { state, dispose } = setup((id, radius, signal) => new Promise(resolve => pending.push({ id, radius, signal, resolve })))
    const first = state.load()
    state.setRadius(300)
    assert.equal(pending[0].signal.aborted, true)
    assert.equal(pending[1].id, 'osm:way:1')
    assert.equal(pending[1].radius, 300)
    assert.equal(state.profile.value, null)
    pending[1].resolve({ address: { id: 'osm:way:1' }, radius_m: 300 })
    await Promise.resolve()
    pending[0].resolve({ radius_m: 500 })
    await first
    assert.equal(state.profile.value.radius_m, 300)
    state.setRadius(500)
    assert.equal(state.profile.value, null)
    dispose()
    assert.equal(pending[2].signal.aborted, true)
    pending[2].resolve({ radius_m: 500 })
    await Promise.resolve()
    assert.equal(state.profile.value, null)
})

test('unknown ID, unavailable address source and network failure remain distinct and retryable', async () => {
    let code = 404
    const { state, dispose } = setup(async () => {
        if (code) throw Object.assign(new Error('request failed'), { status: code })
        return { address: { id: 'osm:way:1' }, radius_m: 500 }
    })
    try {
        await state.load()
        assert.equal(state.status.value, 'not_found')
        code = 503; await state.load(); assert.equal(state.status.value, 'unavailable')
        code = 500; await state.load(); assert.equal(state.status.value, 'error')
        code = 0; await state.load(); assert.equal(state.status.value, 'ready')
    } finally { dispose() }
})
