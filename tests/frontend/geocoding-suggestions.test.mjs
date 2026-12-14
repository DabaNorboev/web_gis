import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as vue from 'vue'
import { loadModule } from './support/vue-component.mjs'

test('a replaced or closed suggestion list cannot submit the previously highlighted candidate', async t => {
    const events = []
    const { useGeocodingSuggestions } = loadModule(new URL('../../resources/js/composables/useGeocodingSuggestions.ts', import.meta.url), {
        vue: { ...vue, useTemplateRef: name => vue.shallowRef({ focus: () => events.push(name) }) },
    }, { document: { getElementById: () => null } })
    const scope = vue.effectScope()
    t.after(() => scope.stop())
    const lookup = vue.shallowRef({ candidates: ['old'] })
    const state = scope.run(() => useGeocodingSuggestions({
        lookup, phase: vue.ref('results'), query: vue.ref('address'),
        choose: item => events.push(item), search: () => events.push('search'),
        resetDraft: () => { events.push('cancel'); lookup.value = null },
    }))
    function press(key) {
        let prevented = false
        state.onQueryKey({ key, preventDefault: () => { prevented = true } })
        assert.equal(prevented, true)
    }
    press('ArrowDown')
    lookup.value = { candidates: ['new', 'other'] }
    assert.equal(state.active.value, -1)
    press('Enter')
    press('ArrowUp')
    press('Enter')
    await vue.nextTick()
    assert.deepEqual(events, ['search', 'other', 'confirmButton'])
    press('Enter')
    state.cancelPreview()
    assert.deepEqual(events.slice(3), ['search', 'cancel', 'queryInput'])
    assert.equal(state.opened.value, false)
    assert.equal(state.active.value, -1)
})
