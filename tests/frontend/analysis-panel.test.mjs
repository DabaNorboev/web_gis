import { test } from 'node:test'
import assert from 'node:assert/strict'
import { h } from 'vue'
import { renderToString } from 'vue/server-renderer'
import * as icons from '@lucide/vue'
import { loadComponent, loadModule } from './support/vue-component.mjs'
import { responseFor, input } from './fixtures/place-analysis.mjs'

const file = name => new URL('../../resources/js/components/place-analysis/' + name, import.meta.url)

test('replacing a place hides the stale geometry notice and only resume needs authorization', async () => {
    const progress = loadComponent(file('AnalysisProgress.vue'))
    const render = overrides => renderToString(h(progress, {
        replacingSelection: false, geometryStale: true, mapRadius: 500,
        loading: false, cancelled: true, canResume: false, ...overrides,
    }))
    const loading = await render({ replacingSelection: true, loading: true })
    assert.doesNotMatch(loading, /Предыдущее место/)
    const replacing = await render({ replacingSelection: true, cancelled: false })
    assert.doesNotMatch(replacing, /pa-selection-context/)
    assert.doesNotMatch(loading, /прежний контур|disabled/)
    assert.match(loading, /Отменить загрузку/)
    const cancelled = await render({})
    assert.match(cancelled, /прежний контур · 500 м/)
    assert.match(cancelled, /disabled/)
    assert.match(cancelled, /Загрузить анализ/)
    assert.doesNotMatch(await render({ canResume: true }), /disabled/)
    assert.doesNotMatch(await render({ geometryStale: false, cancelled: false }), /pa-selection-context/)
})

test('the POI list separates hidden markers from offscreen ones and waits for a ready viewport', async () => {
    const list = loadComponent(file('PoiResultList.vue'), {
        './categoryIcons': loadModule(file('categoryIcons.ts'), { '@lucide/vue': icons }),
        '@/place-analysis': loadModule(file('../../place-analysis.ts')),
    })
    const poi = responseFor(input, { poi: 'READY' }).blocks.poi.data.items[0]
    const items = ['hidden', 'outside', 'visible'].map(id => ({ ...poi, id }))
    const render = inViewPoiIds => renderToString(h(list, {
        items, observations: items, mappedPois: items.slice(1), inViewPoiIds,
        selectedPoi: 'visible', highlightedPoi: 'outside', empty: false, allCategories: true,
    }))
    assert.doesNotMatch(await render(null), /За пределами/)
    const ready = await render(['visible'])
    assert.match(ready, /Скрыто на карте[^<]*· 1/)
    assert.match(ready, /За пределами видимой карты · 1/)
    assert.match(ready, /is-selected/)
    assert.match(ready, /is-highlighted/)
    assert.match(await render([]), /За пределами видимой карты · 2/)
})
