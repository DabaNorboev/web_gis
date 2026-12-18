import test from 'node:test'
import assert from 'node:assert/strict'
import { loadModule } from './support/vue-component.mjs'

const domain = loadModule(new URL('../../resources/js/place-analysis.ts', import.meta.url))
const { comparePoiCounts, compareStationReadings, compareVegetation, overlapLabel } =
    loadModule(new URL('../../resources/js/utils/placeComparisonMetrics.ts', import.meta.url), { '@/place-analysis': domain })

test('only known counts can be equal, including zero, and missing values retain their side', () => {
    const a = { counts: { grocery: 0, pharmacy: null, park: null } }
    const b = { counts: { grocery: 0, pharmacy: null, park: 8 } }
    const { equal, different, maximum } = comparePoiCounts([b, a])
    assert.deepEqual(equal.map(row => row.key), ['grocery'])
    assert.deepEqual(different.find(row => row.key === 'park').counts, [8, null])
    assert.equal(maximum, 8)
    assert.equal(comparePoiCounts([a, undefined]).equal.length, 0)
})

test('station readings require a shared known version, hour and value', () => {
    const a = { stationId: 's', station: 'S', hour: '2026-01-01 10', version: 'v', value: 0 }
    const compare = (b, first = a) => compareStationReadings(first, b, false)
    assert.equal(compare(a).sameReading, true)
    assert.equal(compareStationReadings(a, a, true).sameReading, false)
    for (const change of [{ value: null }, { hour: '2026-01-01 11' }, { version: 'v2' }]) {
        assert.equal(compare({ ...a, ...change }).sameReading, false)
    }
    const unknown = { ...a, version: null }
    assert.equal(compare(unknown, unknown).sameReading, false)
    const missing = { stationId: null, loading: false, text: 'Нет станций' }
    assert.equal(compare(missing, missing).bothMissing, true)
    assert.equal(compareStationReadings(missing, missing, true).bothMissing, false)
})

test('NDVI tolerance uses raw numbers and preserves unknown data and mismatched releases', () => {
    const a = { date: '2026-01-01', version: 'v', value: .3, text: '0,30', coverage: '80%' }
    const b = { ...a, value: .32, text: '0,32' }
    assert.equal(compareVegetation(a, { ...b, value: .3199 }, true).similar, true)
    assert.equal(compareVegetation(a, b, true).difference.higher, 'b')
    assert.equal(compareVegetation(b, a, true).difference.higher, 'a')
    assert.equal(compareVegetation(a, b, false).difference, null)
    for (const changes of [{ value: null }, { date: null }, { version: 'other' }]) {
        const metrics = compareVegetation(a, { ...b, ...changes }, true)
        assert.equal(metrics.difference, null)
        assert.equal(metrics.similar, false)
    }
    const undated = { ...a, date: null }
    assert.equal(compareVegetation(undated, undated, true).sameText, false)
    assert.equal(compareVegetation(a, undefined, true).coverage, null)
})

test('unknown, zero and near-total overlaps stay distinct', () => {
    assert.equal(overlapLabel(null), null)
    assert.equal(overlapLabel(0), 'Зоны не пересекаются')
    assert.match(overlapLabel(.0001), /< 0,1%/)
    assert.match(overlapLabel(.9999), /> 99,9%/)
})
