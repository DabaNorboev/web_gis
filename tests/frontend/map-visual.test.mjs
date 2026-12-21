import { loadModule } from './support/vue-component.mjs'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import * as vue from 'vue'
import { themeUtils } from './support/map-dependencies.mjs'

const base = JSON.parse(readFileSync(new URL('../../resources/js/maps/basemap.json', import.meta.url)))

test('both vector themes retain sources, labels, bus exclusions and licenses without mutating the base', () => {
    const original = structuredClone(base)
    const colors = []
    for (const { key } of themeUtils.mapThemes) {
        const style = themeUtils.themedBasemap(base, key)
        assert.deepEqual(style.sources, base.sources)
        assert.equal(style.sprite, base.sprite)
        assert.equal(style.glyphs, base.glyphs)
        assert.deepEqual(style.layers.map(layer => [layer.id, layer.layout, layer.filter]), base.layers.map(layer => [layer.id, layer.layout, layer.filter]))
        for (const id of ['poi_bus', 'poi_busstop']) assert.equal(style.layers.find(layer => layer.id === id).layout.visibility, 'none')
        colors.push(style.layers.find(layer => layer.id === 'background').paint['background-color'])
    }
    assert.deepEqual(colors, ['#f3efe8', '#202832'])
    assert.deepEqual(base, original)
})

test('theme round trips restore paint exactly and never touch analytical sources, geometry, camera or layer visibility', () => {
    const rendered = new Map(base.layers.map(layer => [layer.id, structuredClone(layer)]))
    const state = { zoom: 15, center: [92.87, 56.01], selectedStop: 17, selectedAddress: 'osm:way:1', radius: 300, visible: ['parks', 'stops'], source: { type: 'FeatureCollection', features: [] } }
    const before = structuredClone(state), source = state.source
    const map = {
        getLayer: id => rendered.get(id),
        setPaintProperty(id, property, value) {
            const layer = rendered.get(id)
            layer.paint ??= {}
            if (value == null) delete layer.paint[property]
            else layer.paint[property] = value
        },
    }
    for (const theme of ['streets', 'dark', 'streets']) themeUtils.applyBasemapTheme(map, base, theme)
    for (const layer of themeUtils.themedBasemap(base, 'streets').layers) assert.deepEqual(rendered.get(layer.id).paint, layer.paint)
    assert.deepEqual(state, before)
    assert.equal(state.source, source)
})

test('local theme is shared, validates storage, survives reload and remains usable when storage is blocked', () => {
    const mounted = [], cleanup = [], listeners = new Map(), values = new Map([[themeUtils.mapThemeStorageKey, 'dark']])
    const window = { localStorage: { getItem: key => values.get(key), setItem: (key, value) => values.set(key, value) }, addEventListener: (name, fn) => listeners.set(fn, name), removeEventListener: (_, fn) => listeners.delete(fn) }
    const deps = { ...themeUtils, ref: vue.ref, readonly: vue.readonly, onMounted: fn => mounted.push(fn), onBeforeUnmount: fn => cleanup.push(fn), window }
    const { useMapTheme } = loadModule(new URL('../../resources/js/composables/useMapTheme.ts', import.meta.url), { vue: { ...vue, onMounted: deps.onMounted, onBeforeUnmount: deps.onBeforeUnmount }, '@/utils/mapTheme': themeUtils }, { window })
    const first = useMapTheme(), second = useMapTheme()
    assert.equal(first.theme.value, 'streets')
    mounted.forEach(fn => fn())
    assert.equal(first.theme.value, 'dark')
    first.setTheme('streets')
    assert.equal(second.theme.value, 'streets')
    assert.equal(values.get(themeUtils.mapThemeStorageKey), 'streets')
    for (const oldValue of ['light', 'bright', 'invalid', null]) {
        values.set(themeUtils.mapThemeStorageKey, oldValue)
        for (const [listener] of listeners) listener({ key: themeUtils.mapThemeStorageKey })
        assert.equal(first.theme.value, 'streets')
        assert.equal(second.theme.value, 'streets')
    }
    window.localStorage.setItem = () => { throw Error('blocked') }
    assert.doesNotThrow(() => first.setTheme('dark'))
    assert.equal(second.theme.value, 'dark')
    const third = useMapTheme()
    mounted.at(-1)()
    assert.equal(third.theme.value, 'dark')
    window.localStorage.getItem = () => { throw Error('blocked') }
    for (const [listener] of listeners) assert.doesNotThrow(() => listener({ key: themeUtils.mapThemeStorageKey }))
    cleanup.forEach(fn => fn())
    assert.equal(listeners.size, 0)
})
