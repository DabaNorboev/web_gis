import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as vue from 'vue'
import { loadModule } from './support/vue-component.mjs'

const file = path => new URL('../../resources/js/' + path + '.ts', import.meta.url)
const errors = loadModule(file('api/errors'))
const latest = loadModule(file('api/latestRequest'), { './errors': errors })
const a = { lon: 1, lat: 2 }, b = { lon: 3, lat: 4 }
function setup(t) {
    const pending = []
    const check = loadModule(file('composables/useSelectionCheck'), {
        vue: { ...vue, onBeforeUnmount: vue.onScopeDispose },
        '@/api/latestRequest': latest,
        '@/api/errors': errors,
        '@/api/placeAnalysis': { checkPlaceServiceArea: (point, signal, radius) =>
            new Promise((resolve, reject) => pending.push({ point, signal, radius, resolve, reject })) },
    })
    const { usePointDraft } = loadModule(file('composables/usePointDraft'), { './useSelectionCheck': check })
    const scope = vue.effectScope()
    t.after(() => scope.stop())
    return { draft: scope.run(() => usePointDraft(vue.ref(a))), pending, scope }
}

test('returning a moving marker to its origin cancels the last move before it can commit', async t => {
    const { draft, pending } = setup(t)
    draft.startDraft('move')
    let restored = 0
    const moving = draft.movePoint(b, assert.fail, assert.fail)
    draft.movePoint(a, assert.fail, () => restored++)
    assert.equal(pending.length, 1)
    assert.equal(pending[0].signal.aborted, true)
    pending[0].resolve(null)
    await moving
    assert.equal(restored, 1)
    assert.equal(draft.checkingSelection.value, false)
    assert.deepEqual(draft.movingPoint.value, a)
})

test('only the latest selection may publish a preview or finish loading, even on A → B → A', async t => {
    const { draft, pending, scope } = setup(t)
    draft.startDraft('pick')
    const old = draft.previewPoint(a, 500, assert.fail, assert.fail)
    const address = draft.validateSelection(b, assert.fail)
    let accepted = 0
    const current = draft.previewPoint(a, 700, () => accepted++, assert.fail)
    pending[0].resolve({ radius_m: 500 })
    pending[1].reject(new errors.ApiRequestError('http', 422, 'OUTSIDE_SERVICE_AREA'))
    await Promise.all([old, address])
    assert.equal(draft.checkingSelection.value, true)
    assert.equal(draft.selectionIssue.value, null)
    pending[2].resolve({ radius_m: 700 })
    await current
    assert.equal(accepted, 1)
    assert.equal(draft.pickMode.value, false)
    assert.equal(draft.pendingPoint.value, a)
    assert.equal(draft.draftPreview.value.radius_m, 700)
    const refresh = draft.refreshPreview(900)
    scope.stop()
    assert.equal(pending[3].signal.aborted, true)
    pending[3].resolve({ radius_m: 900 })
    await refresh
    assert.equal(draft.draftPreview.value.radius_m, 700)
})

test('a failed selection can retry the same point and clearing it removes the entire draft', async t => {
    const { draft, pending } = setup(t)
    const failed = draft.previewPoint(b, 500, assert.fail, assert.fail)
    pending[0].reject(new errors.ApiRequestError('http', 503))
    await failed
    assert.equal(draft.selectionIssue.value, 'unavailable')
    const retry = draft.previewPoint(b, 500, () => {}, assert.fail)
    pending[1].resolve({ radius_m: 500 })
    await retry
    assert.equal(draft.selectionIssue.value, null)
    assert.equal(draft.pendingPoint.value, b)
    draft.clearPointDraft()
    assert.equal(draft.drafting.value, false)
    assert.equal(draft.pendingPoint.value, null)
    assert.equal(draft.draftPreview.value, null)
})

test('rapid radius edits supersede only the same preview and returning to the displayed radius cancels the refresh', async t => {
    const { draft, pending } = setup(t)
    const initial = draft.previewPoint(a, 500, () => {}, assert.fail)
    pending[0].resolve({ radius_m: 500 })
    await initial
    const older = draft.refreshPreview(600)
    const newer = draft.refreshPreview(700)
    draft.refreshPreview(700)
    assert.equal(pending.length, 3)
    assert.equal(pending[1].signal.aborted, true)
    pending[2].resolve({ radius_m: 700 })
    pending[1].resolve({ radius_m: 600 })
    await Promise.all([older, newer])
    assert.equal(draft.draftPreview.value.radius_m, 700)
    const reverted = draft.refreshPreview(900)
    draft.refreshPreview(700)
    assert.equal(pending[3].signal.aborted, true)
    await reverted
    const address = draft.validateSelection(b, () => {})
    draft.refreshPreview(800)
    assert.equal(pending.length, 5)
    assert.equal(pending[4].signal.aborted, false)
    pending[4].resolve(null)
    await address
})
