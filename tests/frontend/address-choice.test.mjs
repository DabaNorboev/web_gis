import { test } from 'node:test'
import assert from 'node:assert/strict'
import { loadModule } from './support/vue-component.mjs'

const { addressFeatures, addressBounds } = loadModule(new URL('../../resources/js/utils/addressMap.ts', import.meta.url))
const object = (id, lon = 92.9) => ({ id, lon, lat: 56, geometry: { type: 'Point', coordinates: [lon, 56] }, point_method: 'osm_node', object_type: 'address_point', levels: null })
const a = object('osm:node:1'), b = object('osm:node:2', 92.91)
const group = { id: 'address:group', label: 'Тестовая, 10', bounds: [92.9, 56, 92.91, 56], object_count: 2, objects: [a, b] }

test('map features preserve source geometry, stable IDs and distinct contours, deduplicating only identical IDs', () => {
    const polygon = { ...a, geometry: { type: 'Polygon', coordinates: [[[92.9,56],[92.91,56],[92.91,56.01],[92.9,56]]] } }
    const first = { ...group, objects: [polygon, b] }
    const features = addressFeatures({ groups: [first, { ...first, id: 'alias' }], selectedId: null, highlightedId: null, highlightedGroupId: 'alias' }).features
    assert.equal(features.length, 2)
    assert.equal(features[0].geometry, polygon.geometry)
    assert.equal(features[0].properties.highlighted, true)
    assert.equal(features[1].properties.selected, false)
    assert.deepEqual(features.map(feature => feature.properties.number), [1, 2])
    assert.deepEqual(addressBounds([group, { ...group, bounds: [92.8, 55.9, 92.905, 56.02] }]), [92.8, 55.9, 92.91, 56.02])
    assert.equal(addressBounds([]), null)
})
