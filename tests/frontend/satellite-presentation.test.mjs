import { test } from 'node:test'
import assert from 'node:assert/strict'
import { loadModule } from './support/vue-component.mjs'
import { satelliteDataFor, satelliteLegend } from './fixtures/place-analysis.mjs'

const presentation = loadModule(new URL('../../resources/js/utils/satellite.ts', import.meta.url))

test('observation dates preserve the source day and hour across the year boundary', () => {
    const { observationDate, observationHour } = loadModule(new URL('../../resources/js/utils/observationDate.ts', import.meta.url))
    assert.equal(observationDate(null), '—')
    assert.equal(observationDate('2024-08-15'), '15 августа 2024')
    assert.equal(observationHour('2025-12-31 23:00:00'), '31 декабря 2025 · 23:00')
    assert.equal(observationHour('2026-01-01 00:00:00'), '1 января 2026 · 00:00')
})

test('date and circle fractions are presentation-only and never re-derive coverage', () => {
    assert.equal(presentation.formatObservationDate('2024-05-07'), '07.05.2024')
    assert.equal(presentation.formatObservationDate(null), '—')
    assert.equal(presentation.formatObservationDate('bad'), '—')
    assert.match(presentation.formatCircleFraction(.875), /^87,5\s%$/u)
    assert.match(presentation.formatCircleFraction(0), /^0\s%$/u)
    assert.match(presentation.formatCircleFraction(.0004), /^< 0,1\s%$/u)
    assert.match(presentation.formatCircleFraction(.9994), /^99,9\s%$/u)
    assert.match(presentation.formatCircleFraction(31420 / 31428), /^> 99,9\s%$/u)
    assert.match(presentation.formatCircleFraction(1), /^100\s%$/u)
    assert.equal(presentation.formatMeanNdvi(0), '0,00')
    assert.equal(presentation.formatMeanNdvi(null), '—')
})

test('selected observation wording stays distinct from a catalog and from low NDVI', () => {
    const data = satelliteDataFor('2024-05-07')
    assert.equal(presentation.satelliteLayerLabel('ndvi', data), 'NDVI (Sentinel-2) · 07.05.2024')
    assert.equal(presentation.satelliteLayerLabel('snapshot', data), 'Спутниковый снимок · 07.05.2024')
    assert.equal(presentation.satelliteLayerLabel('ndvi', null), 'NDVI (Sentinel-2)')
    assert.equal(presentation.satelliteCatalogLabel(data), 'Доступно дат: 2')
    assert.equal(presentation.satelliteCatalogLabel({ ...data, available_dates: [] }), 'Пригодных дат нет')
    assert.equal(presentation.satelliteReasonLabel('DATE_NOT_SELECTED'), 'Дата не выбрана')
    assert.equal(presentation.satelliteReasonLabel('NO_USABLE_NDVI'), 'Нет пригодных пикселей NDVI')
    assert.equal(presentation.satelliteReasonLabel(null), 'Данные недоступны')
    const [warning] = data.selected.warnings
    assert.deepEqual(presentation.satelliteWarningMessages({ warnings: [warning, warning] }), [warning.message])
    assert.deepEqual(presentation.satelliteWarnings(data.selected).map(warning => warning.code), ['EARLY_SPRING_SNOW'])
    assert.equal(satelliteLegend.unknown.label, 'Неизвестно / исключено маской')
})

test('coverage reasons show only nonzero exclusions and never turn unknowns into low NDVI', () => {
    const data = satelliteDataFor('2024-05-07')
    const reasons = presentation.coverageReasons(data.selected.coverage)
    assert.deepEqual(reasons.map(reason => reason.key), ['nodata'])
    assert.equal(reasons[0].count, 200)
    const empty = presentation.coverageReasons({ ...data.selected.coverage, reason_counts: { valid: 1600, nodata: 0, snow: 0 } })
    assert.deepEqual(empty, [])
    assert.deepEqual(presentation.coverageReasons(null), [])
})

test('five equal-width NDVI segments preserve tile colors and place each boundary without rounding', () => {
    const bands = presentation.ndviBands(satelliteLegend)
    assert.deepEqual(bands.map(b => b.colors.length), [2, 1, 1, 1, 2])
    assert.deepEqual(bands.flatMap(b => b.colors), satelliteLegend.classes.map(c => c.color))
    for (const [i, edge] of [-1, 0, 0.2, 0.4, 0.6, 1].entries()) {
        assert.equal(presentation.ndviMarker(edge, bands), i * 20)
    }
    assert.equal(presentation.ndviMarker(-0.5, bands), 10)
    assert.equal(presentation.ndviMarker(1.001, bands), null)
})

test('NDVI tile masking preserves selected colors, original transparency and the pinned local path', async () => {
    const data = new Uint8ClampedArray([35, 70, 130, 255, 80, 140, 185, 255, 205, 165, 95, 255, 35, 70, 130, 0])
    let protocol, fetched
    const context = { drawImage() {}, getImageData: () => ({ data }), putImageData() {} }
    const canvas = { getContext: () => context }
    loadModule(new URL('../../resources/js/maps/ndviFilter.ts', import.meta.url), {
        'maplibre-gl': { addProtocol: (name, fn) => { assert.equal(name, 'placelens-ndvi'); protocol = fn } },
    }, {
        document: { createElement: () => canvas },
        fetch: async path => { fetched = path; return { ok: true, blob: () => ({}) } },
        createImageBitmap: async () => ({ width: 256, height: 256, close() {} }),
    })
    const path = '/api/v1/satellite/' + 'a'.repeat(64) + '/2024-08-15/ndvi/13/1/2.png'
    await protocol({ url: 'placelens-ndvi://filter/234682-508cb9' + path }, new AbortController())
    assert.equal(fetched, path)
    assert.deepEqual([data[3], data[7], data[11], data[15]], [255, 255, 0, 0])
})
