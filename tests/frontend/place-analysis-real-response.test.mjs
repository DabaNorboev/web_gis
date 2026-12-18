import { analysisApi } from './support/analysis-api.mjs'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const satelliteApiFixturesFile = process.env.SATELLITE_API_FIXTURES_FILE
test('PHP satellite API responses pass through the production TS validator', { skip: !satelliteApiFixturesFile }, async () => {
    const bodies = JSON.parse(readFileSync(satelliteApiFixturesFile, 'utf8'))
    const request = { place: { kind: 'point', lon: 92.9, lat: 56 }, radius_m: 1000, date: '2024-05-07' }
    const fetchResponse = (body, input = request) => analysisApi(async () => new Response(body)).fetchPlaceAnalysis(input)
    const unusable = (await fetchResponse(bodies.unusable)).blocks.satellite.data.selected
    assert.equal(unusable.mean_ndvi, null)
    assert.equal(unusable.mean_ndvi_reason, 'NO_USABLE_NDVI')
    assert.ok(unusable.layers['true-color'])

    const withoutDelivery = (await fetchResponse(bodies.withoutDelivery)).blocks.satellite.data
    assert.equal(withoutDelivery.delivery_status, 'UNAVAILABLE')
    assert.equal(withoutDelivery.selected.layers, null)
    const ready = (await fetchResponse(bodies.ready, { ...request, date: '2026-06-06' })).blocks.satellite.data.selected
    const catalog = (await fetchResponse(bodies.catalog, { ...request, date: undefined })).blocks.satellite.data
    assert.equal(catalog.selected.reason, 'DATE_NOT_SELECTED')
    assert.deepEqual(catalog.recommended, { date: ready.date, layers: ready.layers })
    const wrongLayer = JSON.parse(bodies.catalog)
    wrongLayer.blocks.satellite.data.recommended.layers.ndvi = unusable.layers.ndvi
    await assert.rejects(fetchResponse(JSON.stringify(wrongLayer), { ...request, date: undefined }), e => e.kind === 'invalid_response')
    assert.equal(ready.mean_ndvi, 0)
    assert.ok(ready.layers.ndvi)
    assert.equal((await fetchResponse(bodies.readError)).blocks.satellite.code, 'SATELLITE_READ_FAILED')

    const corrupt = JSON.parse(bodies.unusable)
    corrupt.blocks.satellite.data.selected.layers.ndvi.tiles[0] += '?unexpected=1'
    await assert.rejects(fetchResponse(JSON.stringify(corrupt)), e => e.kind === 'invalid_response')
})

test('the client accepts snapshot hours served by PHP', { skip: !process.env.AIR_API_TEST_EXCHANGE }, () => {
    const directory = process.env.AIR_API_TEST_EXCHANGE
    const payload = JSON.parse(readFileSync(`${directory}/snapshot-hours.json`, 'utf8'))
    const { validateAirSnapshotHour } = analysisApi(() => { throw new Error('No network expected') })
    for (const data of [payload.first, payload.second]) {
        const { snapshot_version, observed_at_raw } = data
        assert.deepEqual(validateAirSnapshotHour(data, { snapshot_version, observed_at_raw, station_ids: ['1001', '1002'] }), data)
    }
})

const airExchange = process.env.AIR_API_TEST_EXCHANGE
test('actual PHP summaries and histories pass the TypeScript validators', { skip: !airExchange }, () => {
    const api = analysisApi(() => assert.fail('The exchange uses captured responses only'))
    for (const name of ['a11', 'synthetic', 'unavailable']) {
        const { request, summary, histories } = JSON.parse(readFileSync(`${airExchange}/${name}.json`, 'utf8'))
        const block = api.validateAnalysisResponse(summary, api.normalizeAnalysisInput(request)).blocks.air
        if (block.status === 'UNAVAILABLE') {
            assert.equal(name, 'unavailable')
            assert.equal(block.code, 'AIR_SOURCE_UNAVAILABLE')
            continue
        }
        assert.equal(block.status, 'READY')
        for (const history of histories) {
            const checked = api.validateAirStationHistory(history, {
                snapshot_version: block.data.snapshot_version, station_id: history.station_id,
            })
            assert.equal(checked.freshness, 'UNKNOWN')
            assert.equal(checked.timezone, null)
            if (name === 'synthetic') assert.deepEqual(checked.rows.map(row => [row.value, row.row_present]), [
                [0, true], [null, true], [null, false], [null, true],
            ])
        }
        const legacy = structuredClone(summary)
        for (const station of legacy.blocks.air.data.stations) {
            for (const key of ['lon', 'lat', 'crs', 'coordinate_reason', 'coordinate_provenance']) delete station[key]
        }
        const normalized = api.normalizeAnalysisInput(request)
        assert.equal(api.validateAnalysisResponse(legacy, normalized).blocks.air.status, 'READY')
        for (const [key, value] of [['lon', 181], ['lat', -91], ['distance_m', -1], ['distance_m', '0'], ['crs', 'EPSG:3857'],
            ['coordinate_reason', null], ['coordinate_provenance', { raw_file: 'raw/air-project9-api.json', source_id: '9999' }]]) {
            const invalid = structuredClone(summary)
            invalid.blocks.air.data.stations[0][key] = value
            assert.throws(() => api.validateAnalysisResponse(invalid, normalized), { kind: 'invalid_response' })
        }
    }
})
