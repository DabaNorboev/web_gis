import { geocodingModule } from './support/geocoding.mjs'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { h } from 'vue'
import { renderToString } from 'vue/server-renderer'
import * as icons from '@lucide/vue'
import { loadComponent, loadModule } from './support/vue-component.mjs'
import { responseFor, input } from './fixtures/place-analysis.mjs'

function fixture(excluded) {
    const response = responseFor(input, { poi: 'READY' }), b = response.blocks.poi
    Object.assign(b.data.items[0], { id: 'official-stop:1', category: 'official_stop', source: 'official-stops' })
    b.availability_by_category = Object.fromEntries(['grocery', 'pharmacy', 'official_stop', 'park'].map(c => [c, { status: 'READY', code: null, message: 'Fixture' }]))
    b.data.official_stop_summary = { found_count: 7, source_without_coordinates: 2, ...(excluded === undefined ? {} : { excluded_outside_scope: excluded }) }
    b.completeness.by_category.official_stop.status = 'PARTIAL'
    b.data.count = null
    b.data.counts_by_category = { grocery: 0, pharmacy: 0, official_stop: null, park: 0 }
    return response
}

test('runtime accepts bounded scope exclusions and rejects inconsistent values', async () => {
    let response = fixture(2)
    const globals = { fetch: async () => new Response(JSON.stringify(response)) }
    const errors = loadModule(new URL('../../resources/js/api/errors.ts', import.meta.url), {}, globals)
    const api = loadModule(new URL('../../resources/js/api/placeAnalysis.ts', import.meta.url), { './errors': errors, './geocoding': geocodingModule(errors) })
    assert.equal((await api.fetchPlaceAnalysis(input)).blocks.poi.data.official_stop_summary.excluded_outside_scope, 2)
    for (const value of [-1, 3, 1.5, '2', null]) {
        response = fixture(value)
        await assert.rejects(api.fetchPlaceAnalysis(input))
    }
    response = fixture(1); response.blocks.poi.data.official_stop_summary.source_without_coordinates = null
    await assert.rejects(api.fetchPlaceAnalysis(input))
    response = fixture(undefined)
    assert.equal((await api.fetchPlaceAnalysis(input)).blocks.poi.data.official_stop_summary.source_without_coordinates, 2)
})

test('UI hides only excluded records; unknown records still warn and found count is not list length', async () => {
    const satellite = loadModule(new URL('../../resources/js/utils/satellite.ts', import.meta.url))
    const airObservation = loadModule(new URL('../../resources/js/utils/airObservation.ts', import.meta.url))
    const placeAnalysis = loadModule(new URL('../../resources/js/place-analysis.ts', import.meta.url))
    const airNearestReading = loadComponent(new URL('../../resources/js/components/place-analysis/AirNearestReading.vue', import.meta.url), {
        '@/utils/airObservation': airObservation,
    })
    const components = new URL('../../resources/js/components/', import.meta.url)
    const categoryIcons = loadModule(new URL('place-analysis/categoryIcons.ts', components), { '@lucide/vue': icons })
    const checkbox = loadComponent(new URL('place-analysis/PoiCategoryCheckbox.vue', components), {
        '@/place-analysis': placeAnalysis, './categoryIcons': categoryIcons,
    })
    const settings = loadComponent(new URL('place-analysis/PoiCategorySettings.vue', components), {
        '@lucide/vue': icons, '@/place-analysis': placeAnalysis, './PoiCategoryCheckbox.vue': checkbox,
    })
    const poiCategoryChart = loadComponent(new URL('place-analysis/PoiCategoryChart.vue', components), {
        './categoryIcons': categoryIcons, '@/place-analysis': placeAnalysis,
        '@/utils/categoryRing': loadModule(new URL('../../resources/js/utils/categoryRing.ts', import.meta.url)),
    })
    const component = loadComponent(new URL('../../resources/js/components/place-analysis/PlaceAnalysisResults.vue', import.meta.url), {
        './PoiResultList.vue': loadComponent(new URL('place-analysis/PoiResultList.vue', components), {
            './categoryIcons': categoryIcons, '@/place-analysis': placeAnalysis,
        }),
        './PoiSources.vue': loadComponent(new URL('place-analysis/PoiSources.vue', components), {
            '@lucide/vue': icons, '@/place-analysis': placeAnalysis, '@/utils/satellite': satellite,
        }),
        './SatelliteRecalculation.vue': loadComponent(new URL('place-analysis/SatelliteRecalculation.vue', components)),
        './SatelliteObservation.vue': loadComponent(new URL('place-analysis/SatelliteObservation.vue', components), {
            '@lucide/vue': icons, '@/utils/satellite': satellite,
            '@/utils/observationDate': loadModule(new URL('../../resources/js/utils/observationDate.ts', import.meta.url)),
        }),
        './PoiCategoryChart.vue': poiCategoryChart,
        './PoiCategorySettings.vue': settings, '@/components/place-analysis/categoryIcons': categoryIcons,
        './AnalysisOverview.vue': loadComponent(new URL('place-analysis/AnalysisOverview.vue', components), {
            './AirNearestReading.vue': airNearestReading, './PoiCategoryChart.vue': poiCategoryChart,
            '@/utils/satellite': satellite,
            '@lucide/vue': icons,
        }),
        '@lucide/vue': icons, '@/utils/satellite': satellite, '@/utils/airObservation': airObservation, '@/place-analysis': placeAnalysis,
    })
    async function render(excluded, tab = 'objects', count = 7) {
        const response = fixture(excluded)
        response.blocks.poi.data.official_stop_summary.found_count = count
        const blocks = Object.fromEntries(['poi', 'satellite', 'air'].map(key => [key, { phase: key === 'poi' ? 'ready' : 'unavailable', response, error: null }]))
        return renderToString(h(component, {
            canLoad: true, canLoadSatellite: true, tab, blocks, cancelledBlocks: [], failedCategories: [],
            poiList: { selectedPoi: null, highlightedPoi: null, items: response.blocks.poi.data.items,
                observations: response.blocks.poi.data.items, mappedPois: response.blocks.poi.data.items, inViewPoiIds: null }, category: 'official_stop',
            vegetationEnabled: false, satelliteStaleRadius: null, satelliteNeedsRadius: false,
            enabledCategories: ['official_stop'], availableCategories: ['official_stop'],
            appliedRadius: input.radius_m,
            satelliteCatalog: null,
        }))
    }
    const overview = await render(2, 'overview')
    assert.match(overview, /class="pa-poi-ring"[^>]*>\s*<span>7<\/span>/)
    assert.match(overview, /id="pa-load-poi"/)
    assert.match(await render(2, 'overview', 0), /class="pa-poi-ring"[^>]*>\s*<span>0<\/span>/)
    assert.match(await render(2, 'overview', null), /class="pa-poi-ring"[^>]*>\s*<span>—<\/span>/)
    const excluded = await render(2)
    assert.match(excluded, /class="pa-poi-ring"[^>]*>\s*<span>7<\/span>/)
    assert.ok(excluded.includes('Остановки · 7 в круге'))
    assert.ok(!excluded.includes('pa-stop-unlocated'))
    assert.ok((await render(undefined)).includes('2 записи без координат'))
    assert.ok((await render(1)).includes('1 запись без координат'))
})
