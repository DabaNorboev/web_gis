import { analysisApi } from './support/analysis-api.mjs'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { airSnapshot, infrastructureResponse, input, keys, markSelectedSatelliteUnusable, responseFor, satelliteCoverage, satelliteRaster } from './fixtures/place-analysis.mjs'

test('POST defaults, exact point echo, separate block selection and privacy options', async () => {
    const calls = []
    const api = analysisApi(async (url, options) => {
        calls.push({ url, options })
        return new Response(JSON.stringify(responseFor(JSON.parse(options.body))))
    })
    const result = await api.fetchPlaceAnalysis(input)
    assert.equal(calls[0].url, '/api/v1/place-analysis')
    const opts = calls[0].options
    assert.equal(opts.method, 'POST'); assert.equal(opts.cache, 'no-store'); assert.equal(opts.referrerPolicy, 'no-referrer')
    assert.equal(opts.headers['Content-Type'], 'application/json')
    assert.equal(result.date, null); assert.equal(result.radius_m, 500); assert.deepEqual(Object.keys(result.blocks), keys)
    for (const key of keys) assert.deepEqual(Object.keys((await api.fetchPlaceAnalysis({ ...input, blocks: [key] })).blocks), [key])
})
test('address echo uses resolver point, station IDs compare as sets, READY payloads validate', async () => {
    const request = { place: { kind: 'address', address_id: 'osm:way:1' }, stations: { selected_ids: ['a', 'b'] } }
    const api = analysisApi(async () => {
        const response = responseFor(request, { poi: 'READY', satellite: 'READY', air: 'READY' })
        response.station_selection.selected_ids.reverse()
        return new Response(JSON.stringify(response))
    })
    const result = await api.fetchPlaceAnalysis(request)
    assert.equal(result.place.address.id, 'osm:way:1'); assert.equal(result.place.point.lon, .4)
    assert.equal(result.blocks.poi.data.count, 1)
})
test('foreign/incomplete echo, contour/bbox, block statuses and payloads are rejected', async () => {
    const changes = [r => delete r.analysis_area, r => delete r.analysis_bounds, r => r.analysis_version = 2,
        r => r.place.point.lon++, r => r.place.label = 'invented', r => r.place.address = {}, r => r.radius_m = 1000,
        r => r.date = '2024-01-01', r => r.station_selection.radius_m++, r => r.station_selection.selected_ids = ['x'],
        r => delete r.blocks.air, r => r.blocks.old_profile = {}, r => r.blocks.poi.data = {}, r => r.blocks.poi.status = 'PARTIAL',
        r => r.analysis_area.coordinates[0][0] = [181, 0], r => r.analysis_bounds[2] += .1,
        r => r.blocks.poi.data.items[0].identity_note = {}, r => r.blocks.poi.data.items[0].distance_m = null, r => r.blocks.poi.data.count = 2, r => delete r.blocks.poi.coverage.by_category.park,
        r => r.blocks.poi.coverage.by_category.park.status = 'PARTIAL', r => delete r.blocks.poi.method_version, r => r.calculated_at = 'unknown', r => r.blocks.poi.calculated_at = null]
    for (const change of changes) {
        const r = responseFor(input, { poi: 'READY' }); change(r)
        const api = analysisApi(async () => new Response(JSON.stringify(r)))
        await assert.rejects(api.fetchPlaceAnalysis(input), e => e.kind === 'invalid_response')
    }
})
test('invalid inputs are rejected before fetch; normalized snapshot never mutates caller', async () => {
    let calls = 0
    const api = analysisApi(async () => { calls++; return new Response('{}') })
    for (const extra of [{ radius_m: 199 }, { radius_m: 1001 }, { radius_m: '500' }, { radius_m: null }, { date: '2026-02-29' }, { date: 'bad' },
        { blocks: [] }, { blocks: ['poi', 'poi'] }, { stations: { selected_ids: ['x', 'x'] } }, { stations: { radius_m: 999 } }, { stations: null }, { stations: { radius_m: null } }, { stations: { selected_ids: null } }]) {
        await assert.rejects(api.fetchPlaceAnalysis({ ...input, ...extra }), e => e.status === 422)
    }
    assert.equal(calls, 0)
    const r = { ...input, stations: { selected_ids: ['x'] } }
    const normalized = api.normalizeAnalysisInput(r); normalized.stations.selected_ids.push('z')
    assert.deepEqual(r.stations.selected_ids, ['x'])
})
test('HTTP, network, invalid JSON, timeout and cancel are safe and distinct, without fallback', async () => {
    for (const status of [404, 413, 415, 422, 429, 503]) {
        const api = analysisApi(async () => new Response(JSON.stringify({ message: 'PRIVATE_CANARY', code: status === 404 ? 'ADDRESS_NOT_FOUND' : 'SERVICE_UNAVAILABLE' }), { status, headers: { 'Retry-After': '60' } }))
        await assert.rejects(api.fetchPlaceAnalysis(input), e => e.kind === 'http' && e.status === status && !String(e).includes('PRIVATE_CANARY') && (status !== 429 || e.retryAfter === '60'))
    }
    await assert.rejects(analysisApi(async () => { throw new Error('PRIVATE_CANARY') }).fetchPlaceAnalysis(input), e => e.kind === 'network' && !String(e).includes('PRIVATE_CANARY'))
    await assert.rejects(analysisApi(async () => new Response('PRIVATE_CANARY')).fetchPlaceAnalysis(input), e => e.kind === 'invalid_response' && !String(e).includes('PRIVATE_CANARY'))
    for (const [name, kind] of [['AbortError', 'cancelled'], ['TimeoutError', 'timeout']]) {
        const controller = new AbortController(); controller.abort(new DOMException('PRIVATE_CANARY', name))
        await assert.rejects(analysisApi(async () => { throw controller.signal.reason }).fetchPlaceAnalysis(input, controller.signal), e => e.kind === kind)
    }
})

test('grocery-only READY keeps unknown categories distinct from covered zero and partial results', async () => {
    for (const partial of [false, true]) {
        const r = responseFor(input, { poi: 'READY' })
        const b = r.blocks.poi
        b.coverage.status = partial ? 'PARTIAL' : 'UNKNOWN'
        b.coverage.by_category.grocery.status = partial ? 'PARTIAL' : 'COVERED'
        for (const key of ['pharmacy', 'official_stop', 'park']) b.coverage.by_category[key].status = 'UNKNOWN'
        b.data = { items: [], count: null, counts_by_category: { grocery: partial ? null : 0, pharmacy: null, official_stop: null, park: null } }
        const api = analysisApi(async () => new Response(JSON.stringify(r)))
        const response = await api.fetchPlaceAnalysis(input)
        assert.equal(response.blocks.poi.data.counts_by_category.grocery, partial ? null : 0)
        assert.equal(response.blocks.poi.data.counts_by_category.pharmacy, null)
    }
})

test('satellite catalog, selected observation, raster descriptors and legend validate without POI or air', async () => {
    const catalogRequest = { ...input, blocks: ['satellite'] }
    let api = analysisApi(async () => new Response(JSON.stringify(responseFor(catalogRequest, { satellite: 'READY' }))))
    let result = await api.fetchPlaceAnalysis(catalogRequest)
    assert.equal(result.blocks.satellite.data.selected.reason, 'DATE_NOT_SELECTED')
    assert.equal(result.blocks.satellite.data.available_dates.length, 2)
    assert.equal(result.blocks.satellite.data.available_dates[0].warnings[0].code, 'EARLY_SPRING_SNOW')

    const selectedRequest = { ...input, date: '2024-05-07', blocks: ['satellite'] }
    api = analysisApi(async () => new Response(JSON.stringify(responseFor(selectedRequest, { satellite: 'READY' }))))
    result = await api.fetchPlaceAnalysis(selectedRequest)
    const data = result.blocks.satellite.data
    assert.equal(data.selected.status, 'READY'); assert.equal(data.selected.date, '2024-05-07')
    assert.equal(data.selected.layers.ndvi.maxzoom, 13); assert.equal(data.selected.layers['true-color'].tileSize, 256)
    assert.equal(data.selected.warnings[0].code, 'EARLY_SPRING_SNOW')
    assert.match(data.selected.layers.ndvi.tiles[0], /^\/api\/v1\/satellite\/[a-f0-9]{64}\/2024-05-07\/ndvi/)
    assert.equal(data.legend.version, 'ndvi-fixed-v2'); assert.equal(data.legend.unknown.label, 'Неизвестно / исключено маской')

    const missingRequest = { ...input, date: '2024-02-29', blocks: ['satellite'] }
    api = analysisApi(async () => new Response(JSON.stringify(responseFor(missingRequest, { satellite: 'READY' }))))
    result = await api.fetchPlaceAnalysis(missingRequest)
    assert.equal(result.blocks.satellite.data.selected.reason, 'DATE_NOT_IN_CATALOG')
    assert.equal(result.blocks.satellite.data.selected.layers, null)
})

test('only the latest usable catalog date is eligible for automatic selection', async () => {
    const request = { ...input, blocks: ['satellite'] }
    const response = responseFor(request, { satellite: 'READY' })
    const data = response.blocks.satellite.data
    data.available_dates.reverse()
    data.delivery_status = 'UNAVAILABLE'
    data.recommended = { date: '2024-08-15', layers: null }
    const api = analysisApi(async () => new Response(JSON.stringify(response)))
    const read = () => api.fetchPlaceAnalysis(request)
    assert.equal((await read()).blocks.satellite.data.selected.reason, 'DATE_NOT_SELECTED')
    data.recommended.date = '2024-05-07'
    await assert.rejects(read, e => e.kind === 'invalid_response')
    data.recommended.date = '2024-08-15'
    data.releases[1].coverage = satelliteCoverage(1600, 0)
    await assert.rejects(read, e => e.kind === 'invalid_response')
})

test('NDVI comparison distinguishes no overlap from zero change and binds rasters to dates', async () => {
    const request = { ...input, blocks: ['satellite'] }
    const response = responseFor(request, { satellite: 'READY' })
    const data = response.blocks.satellite.data
    const [earlier, later] = data.available_dates.map(item => item.date)
    for (const release of data.releases) release.coverage = satelliteCoverage(1600, 800)
    const pair = { earlier, later, common_pixels: 0, common_fraction: 0,
        earlier_mean_ndvi: null, later_mean_ndvi: null, delta_ndvi: null }
    data.date_comparisons = [pair]
    data.ndvi_rasters = [{ date: earlier, raster: satelliteRaster(earlier, 'ndvi') }]
    const api = analysisApi(async () => new Response(JSON.stringify(response)))
    const read = async () => (await api.fetchPlaceAnalysis(request)).blocks.satellite.data.date_comparisons[0]
    assert.equal((await read()).delta_ndvi, null)
    pair.delta_ndvi = 0
    await assert.rejects(read, e => e.kind === 'invalid_response')
    Object.assign(pair, { common_pixels: 400, common_fraction: 0.25,
        earlier_mean_ndvi: 0.3, later_mean_ndvi: 0.3 })
    assert.equal((await read()).delta_ndvi, 0)
    data.ndvi_rasters[0].date = later
    await assert.rejects(read, e => e.kind === 'invalid_response')
})

test('NDVI grids must match the request, common mask and group areas', async () => {
    const options = { date_b: '2024-08-15', epsilon: 0.1, threshold: 0.4, catalog_sha256: 'b'.repeat(64) }
    const request = { ...input, date: '2024-05-07', blocks: ['satellite'], ndvi_pair: options }
    const response = responseFor(request, { satellite: 'READY' })
    const data = response.blocks.satellite.data
    data.date_comparisons = [{ earlier: request.date, later: options.date_b, common_pixels: 1400,
        common_fraction: 0.875, earlier_mean_ndvi: 0.31, later_mean_ndvi: 0.44, delta_ndvi: 0.13 }]
    const empty = { area_m2: 0, fraction: 0 }, full = { area_m2: 140000, fraction: 1 }
    const grid = data.ndvi_pair = { ...options, date_a: request.date, width: 40, height: 40, common_pixels: 1400,
        coordinates: [[92.89, 56.01], [92.91, 56.01], [92.91, 55.99], [92.89, 55.99]],
        changes: { cells: '2'.repeat(1400) + '0'.repeat(200), groups: [empty, full, empty] },
        zones: { cells: '3'.repeat(1400) + '0'.repeat(200), groups: [empty, empty, full, empty] } }
    const api = analysisApi(async () => new Response(JSON.stringify(response)))
    const read = () => api.fetchPlaceAnalysis(request)
    await read()
    for (const change of [p => p.threshold++, p => p.changes.groups[1].area_m2--,
        p => p.zones.cells = '0'.repeat(200) + '3'.repeat(1400), p => p.date_a = p.date_b]) {
        data.ndvi_pair = structuredClone(grid)
        change(data.ndvi_pair)
        await assert.rejects(read, e => e.kind === 'invalid_response')
    }
})

test('malformed satellite descriptors, legend, selected release and coverage fractions are rejected', async () => {
    const request = { ...input, date: '2024-05-07', blocks: ['satellite'] }
    const changes = [
        r => r.blocks.satellite.data.selected.coverage.ndvi_band_pixels = [1, 2, 3, 4, 5],
        r => r.blocks.satellite.data.selected.coverage.ndvi_band_pixels = [-1, 1401, 0, 0, 0],
        r => r.blocks.satellite.data.selected.coverage.ndvi_band_pixels = [1400],
        r => delete r.blocks.satellite.data.legend,
        r => r.blocks.satellite.data.legend.classes[0].min = -2,
        r => r.blocks.satellite.data.legend.classes[1].min = 0.1,
        r => r.blocks.satellite.data.legend_version = 'other-legend',
        r => r.blocks.satellite.data.selected.layers.ndvi.maxzoom = 14,
        r => r.blocks.satellite.data.selected.layers.ndvi.tileSize = 512,
        r => r.blocks.satellite.data.selected.layers.ndvi.tiles[0] = '/api/v1/satellite/short/2024-05-07/ndvi/{z}/{x}/{y}.png',
        r => r.blocks.satellite.data.selected.coverage.usable_fraction = 1.2,
        r => r.blocks.satellite.data.selected.coverage.prepared_pixels = 99999,
        r => r.blocks.satellite.data.selected.mean_ndvi = 2,
        r => r.blocks.satellite.data.selected.date = '2024-08-15',
        r => r.blocks.satellite.data.selected.status = 'ERROR',
        r => r.blocks.satellite.data.selected.warnings[0].code = 'not-a-code',
        r => r.blocks.satellite.data.available_dates[0].manifest_sha256 = 'short',
        r => r.blocks.satellite.data.releases[0].coverage = null,
        r => r.blocks.satellite.data.delivery_status = 'MAYBE',
    ]
    for (const change of changes) {
        const response = responseFor(request, { satellite: 'READY' }); change(response)
        const api = analysisApi(async () => new Response(JSON.stringify(response)))
        await assert.rejects(api.fetchPlaceAnalysis(request), e => e.kind === 'invalid_response')
    }
})

test('only the satellite block accepts SATELLITE_READ_FAILED and leaves READY POI available', async () => {
    const response = responseFor(input, { satellite: 'ERROR', poi: 'READY' })
    response.blocks.satellite.code = 'SATELLITE_READ_FAILED'
    const api = analysisApi(async () => new Response(JSON.stringify(response)))
    const result = await api.fetchPlaceAnalysis(input)
    assert.equal(result.blocks.satellite.status, 'ERROR')
    assert.equal(result.blocks.poi.data.count, 1)

    response.blocks.satellite.code = 'UNKNOWN_FAILURE'
    await assert.rejects(api.fetchPlaceAnalysis(input), e => e.kind === 'invalid_response')
    for (const key of ['poi', 'air']) {
        const invalid = responseFor(input, { [key]: 'ERROR' })
        invalid.blocks[key].code = 'SATELLITE_READ_FAILED'
        await assert.rejects(analysisApi(async () => new Response(JSON.stringify(invalid))).fetchPlaceAnalysis(input), e => e.kind === 'invalid_response')
    }
})

test('a selected date without usable NDVI can carry valid imagery independently', async () => {
    const request = { ...input, date: '2024-05-07', blocks: ['satellite'] }
    const response = responseFor(request, { satellite: 'READY' })
    const data = response.blocks.satellite.data
    markSelectedSatelliteUnusable(data)
    const api = analysisApi(async () => new Response(JSON.stringify(response)))
    const selected = (await api.fetchPlaceAnalysis(request)).blocks.satellite.data.selected
    assert.equal(selected.mean_ndvi, null)
    assert.equal(selected.mean_ndvi_reason, 'NO_USABLE_NDVI')
    assert.ok(selected.layers['true-color'])

    for (const corrupt of [
        d => d.selected.mean_ndvi = 0,
        d => d.selected.mean_ndvi_reason = null,
        d => d.selected.manifest_sha256 = 'f'.repeat(64),
        d => d.selected.layers.ndvi.tiles[0] = d.selected.layers.ndvi.tiles[0].replace('2024-05-07', '2024-08-15'),
        d => d.selected.layers.ndvi.tiles[0] = d.selected.layers.ndvi.tiles[0].replace('/ndvi/', '/true-color/'),
        d => d.selected.layers.ndvi.tileSize = 512,
        d => d.delivery_status = 'UNAVAILABLE',
        d => d.selected.coverage = d.releases[0].coverage = { ...d.selected.coverage, prepared_pixels: 0 },
    ]) {
        const invalid = structuredClone(response)
        corrupt(invalid.blocks.satellite.data)
        await assert.rejects(analysisApi(async () => new Response(JSON.stringify(invalid))).fetchPlaceAnalysis(request), e => e.kind === 'invalid_response')
    }
    data.delivery_status = 'UNAVAILABLE'
    data.selected.layers = null
    assert.equal((await api.fetchPlaceAnalysis(request)).blocks.satellite.data.selected.layers, null)
})

test('air history validates hourly gaps, literal source time, zero and unknown QC', async () => {
    const request = { snapshot_version: airSnapshot.snapshot_version, station_id: '1001' }
    const date = '2026-08-09'
    const row = { observed_at_utc: null, qc: 'UNKNOWN' }
    const data = {
        ...airSnapshot, ...request, source: 'air.krasn.ru/project/9', last_observed_at_raw: `${date} 02:00:00`,
        rows: [
            { ...row, observed_at_raw: `${date} 00:00:00`, row_present: true, value: 0, missing_reason: null, qc_reason: 'SOURCE_QC_NOT_PROVIDED' },
            { ...row, observed_at_raw: `${date} 01:00:00`, row_present: false, value: null, missing_reason: 'SOURCE_ROW_MISSING', qc_reason: 'SOURCE_ROW_MISSING' },
            { ...row, observed_at_raw: `${date} 02:00:00`, row_present: true, value: null, missing_reason: 'SOURCE_VALUE_NULL_OR_ABSENT', qc_reason: 'SOURCE_QC_NOT_PROVIDED' },
        ],
    }
    let calls = 0
    const { fetchAirStationHistory, validateAirStationHistory } = analysisApi(async (path, options) => {
        calls++
        assert.equal(path, `/api/v1/air/snapshots/${request.snapshot_version}/stations/1001/history`)
        assert.equal(options.cache, 'no-store')
        assert.equal(options.mode, 'same-origin')
        return Response.json(data)
    })
    assert.deepEqual(await fetchAirStationHistory(request), data)
    await assert.rejects(fetchAirStationHistory({ ...request, station_id: '1001/../../evil' }), { code: 'INVALID_REQUEST' })
    assert.equal(calls, 1)
    for (const change of [
        v => v.snapshot_version = 'f'.repeat(64), v => v.station_id = '1002', v => v.timezone = 'UTC',
        v => v.freshness = 'CURRENT', v => v.rows[0].qc = 'VALID', v => v.rows[0].value = '0',
        v => v.rows[1].value = 0, v => v.rows[1].observed_at_utc = '2026-08-09T01:00:00Z',
        v => v.rows[2].missing_reason = 'SOURCE_ROW_MISSING', v => v.rows.pop(),
        v => v.rows[1].observed_at_raw = v.rows[0].observed_at_raw,
    ]) {
        const invalid = structuredClone(data)
        change(invalid)
        assert.throws(() => validateAirStationHistory(invalid, request), { kind: 'invalid_response' })
    }
})

test('monthly hourly history pins midnight and accepts independent fields and missing rows', async () => {
    const request = { snapshot_version: airSnapshot.snapshot_version, station_id: '1001', archiveEnd: '2026-08-09 00:00:00' }
    const rows = Array.from({ length: 720 }, (_, i) => ({
        observed_at_raw: new Date(Date.UTC(2026, 6, 10, i)).toISOString().slice(0, 19).replace('T', ' '),
        observed_at_utc: null, qc: 'UNKNOWN', qc_reason: 'SOURCE_ROW_MISSING', row_present: false,
        value: null, missing_reason: 'SOURCE_ROW_MISSING',
    }))
    const data = { ...airSnapshot, station_id: '1001', source: 'air.krasn.ru/project/9',
        window_raw: { begin_inclusive: rows[0].observed_at_raw, end_exclusive: request.archiveEnd },
        last_observed_at_raw: rows[2].observed_at_raw, rows, pm10_rows: structuredClone(rows) }
    for (const [i, reason] of [null, 'SOURCE_VALUE_NULL', 'SOURCE_FIELD_MISSING'].entries()) {
        Object.assign(rows[i], { row_present: true, qc_reason: 'SOURCE_QC_NOT_PROVIDED', missing_reason: reason, value: reason ? null : 0 })
    }
    const api = analysisApi(async path => {
        assert.ok(path.endsWith('/stations/1001/history?period=30d-hourly'))
        return Response.json(data)
    })
    assert.deepEqual(await api.fetchAirStationHistory(request), data)
    for (const change of [v => v.pm10_rows.pop(), v => delete v.pm10_rows, v => v.rows[2].missing_reason = 'SOURCE_VALUE_NULL_OR_ABSENT',
        v => v.window_raw.end_exclusive = '2026-08-09 01:00:00', v => v.rows[719].observed_at_raw = request.archiveEnd]) {
        const invalid = structuredClone(data)
        change(invalid)
        assert.throws(() => api.validateAirStationHistory(invalid, request), { kind: 'invalid_response' })
    }
})

test('one hour must echo the exact snapshot, hour and set of stations', async () => {
    const observed_at_raw = airSnapshot.window_raw.begin_inclusive
    const request = { snapshot_version: airSnapshot.snapshot_version, observed_at_raw, station_ids: ['1001', '1002', '1003'] }
    const row = { observed_at_raw, observed_at_utc: null, qc: 'UNKNOWN' }
    const data = {
        ...airSnapshot, observed_at_raw, source: 'air.krasn.ru/project/9', last_observed_at_raw: observed_at_raw,
        rows: [
            { ...row, station_id: '1001', row_present: true, value: 0, missing_reason: null, qc_reason: 'SOURCE_QC_NOT_PROVIDED' },
            { ...row, station_id: '1002', row_present: true, value: null, missing_reason: 'SOURCE_VALUE_NULL_OR_ABSENT', qc_reason: 'SOURCE_QC_NOT_PROVIDED' },
            { ...row, station_id: '1003', row_present: false, value: null, missing_reason: 'SOURCE_ROW_MISSING', qc_reason: 'SOURCE_ROW_MISSING' },
        ],
    }
    let calls = 0
    const { fetchAirSnapshotHour, validateAirSnapshotHour } = analysisApi(async (path, options) => {
        calls++
        const url = new URL(path, 'http://fixture')
        assert.equal(url.pathname, `/api/v1/air/snapshots/${request.snapshot_version}/hour`)
        assert.deepEqual([...url.searchParams], [['observed_at_raw', observed_at_raw]])
        assert.equal(options.cache, 'no-store')
        assert.equal(options.mode, 'same-origin')
        assert.equal(options.referrerPolicy, 'no-referrer')
        return Response.json(data)
    })
    assert.deepEqual(await fetchAirSnapshotHour({ ...request, station_ids: [...request.station_ids].reverse() }), data)
    await assert.rejects(fetchAirSnapshotHour({ ...request, observed_at_raw: '2026-08-09T00:00:00Z' }), { code: 'INVALID_REQUEST' })
    assert.equal(calls, 1)
    for (const change of [
        v => v.snapshot_version = 'a'.repeat(64), v => v.observed_at_raw = v.window_raw.end_exclusive,
        v => v.window_raw.begin_inclusive = '2026-08-09 01:00:00', v => v.rows[0].observed_at_raw = '2026-08-09 01:00:00',
        v => v.rows[2].station_id = '1001', v => v.rows[2].station_id = '1004', v => v.rows.pop(),
        v => v.rows[2].value = 0, v => v.rows[1].row_present = false, v => v.timezone = 'UTC',
    ]) {
        const invalid = structuredClone(data)
        change(invalid)
        assert.throws(() => validateAirSnapshotHour(invalid, request), { kind: 'invalid_response' })
    }
})

test('station distances accept zero with verified coordinates and reject invented distances', () => {
    const request = { ...input, blocks: ['air'] }
    const response = responseFor(request, { air: 'READY' })
    const data = response.blocks.air.data
    const located = {
        id: '1001', name: 'Synthetic station', source: 'air.krasn.ru/project/9', selected: false, group: 'unlocated', status: 'UNKNOWN',
        lon: 1, lat: 2, crs: 'EPSG:4326', coordinate_reason: 'A11_OPERATOR_MAP_INTERPRETATION',
        coordinate_provenance: { raw_file: 'raw/air-project9-api.json', source_id: '1001' }, distance_m: 0,
        latest: null, history: { status: 'UNAVAILABLE', reason: 'SOURCE_ROW_MISSING', first_observed_at_raw: null,
            last_observed_at_raw: null, row_count: 0, null_values: 0, missing_hour_bins: 3 },
    }
    data.stations = [located]
    data.counts.unlocated = 1
    const api = analysisApi(() => assert.fail('No HTTP needed'))
    const check = () => api.validateAnalysisResponse(response, api.normalizeAnalysisInput(request)).blocks.air.data.stations[0]
    assert.equal(check().distance_m, 0)
    located.recent_rows = []
    assert.throws(check, { kind: 'invalid_response' })
    delete located.recent_rows
    located.coordinate_reason = 'A12_PILOT_OPERATOR_MAP_INTERPRETATION'
    assert.throws(check, { kind: 'invalid_response' })
    located.coordinate_provenance.raw_file = 'raw/project.json'
    assert.equal(check().distance_m, 0)
    located.coordinate_provenance.source_id = '1002'
    assert.throws(check, { kind: 'invalid_response' })
    located.coordinate_provenance.source_id = located.id
    located.distance_m = null
    assert.equal(check().distance_m, null)
    for (const value of [-1, '0', Infinity]) {
        located.distance_m = value
        assert.throws(check, { kind: 'invalid_response' })
    }
    Object.assign(located, { lon: null, lat: null, crs: null, coordinate_reason: 'SOURCE_DATUM_CRS_UNCONFIRMED', distance_m: 0 })
    delete located.coordinate_provenance
    assert.throws(check, { kind: 'invalid_response' })
})

test('the default hour identifies the latest numeric observation without mistaking gaps for zero', () => {
    const request = { ...input, blocks: ['air'] }
    const response = responseFor(request, { air: 'READY' })
    const data = response.blocks.air.data
    const first = data.window_raw.begin_inclusive
    const last = '2026-08-09 01:00:00'
    data.last_observed_at_raw = last
    data.stations = [{
        id: '1001', name: 'Synthetic station', source: 'air.krasn.ru/project/9', selected: false, group: 'unlocated',
        status: 'UNKNOWN', distance_m: null,
        latest: { observed_at_raw: last, observed_at_utc: null, value: null, row_present: true,
            missing_reason: 'SOURCE_VALUE_NULL_OR_ABSENT', qc: 'UNKNOWN', qc_reason: 'SOURCE_QC_NOT_PROVIDED' },
        history: { status: 'AVAILABLE', reason: null, first_observed_at_raw: first, last_observed_at_raw: last,
            row_count: 2, null_values: 1, missing_hour_bins: 1 },
    }]
    data.counts.unlocated = 1
    const api = analysisApi(() => assert.fail('No HTTP needed'))
    const validate = () => api.validateAnalysisResponse(response, api.normalizeAnalysisInput(request)).blocks.air.data
    assert.equal(validate().last_numeric_observed_at_raw, undefined)
    data.last_numeric_observed_at_raw = first
    assert.equal(validate().last_numeric_observed_at_raw, first)
    for (const value of [null, '2026-08-09 02:00:00', '2026-08-08 23:00:00']) {
        data.last_numeric_observed_at_raw = value
        assert.throws(validate, { kind: 'invalid_response' })
    }
    data.stations[0].history.null_values = 2
    data.last_numeric_observed_at_raw = null
    assert.equal(validate().last_numeric_observed_at_raw, null)
    data.last_numeric_observed_at_raw = first
    assert.throws(validate, { kind: 'invalid_response' })
})

test('a failed category cannot publish a zero or an item even with full coverage', async () => {
    for (const failed of ['grocery', 'pharmacy']) {
        const api = analysisApi(async (_, options) => {
            const response = responseFor(JSON.parse(options.body), { poi: 'READY' })
            const poi = response.blocks.poi
            poi.availability_by_category = Object.fromEntries(Object.keys(poi.data.counts_by_category).map(key =>
                [key, key === failed ? { status: 'ERROR', code: 'CATEGORY_FAILED', message: 'Failure' }
                    : { status: 'READY', code: null, message: 'Ready' }]))
            return new Response(JSON.stringify(response))
        })
        await assert.rejects(api.fetchPlaceAnalysis(input), { kind: 'invalid_response' })
    }
})

test('found count is independent of list length; malformed or error counts are rejected', async () => {
    const fixture = responseFor(input, { poi: 'READY' })
    const poi = fixture.blocks.poi
    Object.assign(poi.data.items[0], { id: 'official-stop:1', category: 'official_stop', source: 'official-stops' })
    poi.data.count = null
    poi.data.counts_by_category = { grocery: 0, pharmacy: 0, official_stop: null, park: 0 }
    poi.completeness.by_category.official_stop.status = 'PARTIAL'
    poi.availability_by_category = Object.fromEntries(['grocery', 'pharmacy', 'official_stop', 'park']
        .map(category => [category, { status: 'READY', code: null, message: 'Fixture' }]))
    poi.data.official_stop_summary = { found_count: 7, source_without_coordinates: 2 }

    let response = fixture
    const api = analysisApi(async () => new Response(JSON.stringify(response)))
    const result = await api.fetchPlaceAnalysis(input)
    assert.equal(result.blocks.poi.data.official_stop_summary.found_count, 7)
    assert.equal(result.blocks.poi.data.items.length, 1)
    for (const summary of [
        { found_count: -1, source_without_coordinates: 2 },
        { found_count: 0, source_without_coordinates: 2 },
        { found_count: 1.5, source_without_coordinates: 2 },
        { found_count: 7, source_without_coordinates: -2 },
        { found_count: 7 },
    ]) {
        response = structuredClone(fixture)
        response.blocks.poi.data.official_stop_summary = summary
        await assert.rejects(api.fetchPlaceAnalysis(input))
    }
    response = structuredClone(fixture)
    response.blocks.poi.availability_by_category.official_stop = {
        status: 'ERROR', code: 'CATEGORY_CALCULATION_FAILED', message: 'Fixture failure',
    }
    await assert.rejects(api.fetchPlaceAnalysis(input))
})

test('infrastructure counts identities across categories, rejects duplicate purposes and invalid snapshots', async () => {
    const response = infrastructureResponse()
    const fetch = data => analysisApi(async () => new Response(JSON.stringify(data))).fetchPlaceAnalysis(input)
    assert.equal((await fetch(response)).blocks.poi.data.count, 4)
    const legacy = structuredClone(response)
    const block = legacy.blocks.poi
    block.method_version = 'poi-v5-infrastructure'
    for (const map of [block.data.counts_by_category, block.data.dataset_by_category, block.coverage.by_category,
        block.completeness.by_category, block.availability_by_category]) delete map.mfc
    assert.equal((await fetch(legacy)).blocks.poi.data.count, 4)
    for (const breakContract of [
        b => b.data.count++,
        b => b.data.items.push(b.data.items[0]),
        b => b.data.items[0].dataset_import_id++,
        b => b.data.items[0].subtype = 'bank',
        b => delete b.coverage.by_category.sport,
        b => delete b.data.counts_by_category.mfc,
        b => b.coverage.by_category.food.status = 'PARTIAL',
        b => b.availability_by_category.finance = { status: 'ERROR', code: 'FAILED', message: 'Unavailable' },
    ]) {
        const broken = structuredClone(response)
        breakContract(broken.blocks.poi)
        await assert.rejects(fetch(broken), error => error.kind === 'invalid_response')
    }
})

test('dining errors remain isolated from the POI block', async () => {
    const place = { lon: 92.85, lat: 56.01, id: 1, name: 'Тест', kind: 'кафе', cuisine: 'русская', price: 250, distance_m: 0 }
    for (const places of [[place], [place, place], [{ ...place, price: null }], [{ ...place, distance_m: 501 }]]) {
        const api = analysisApi(async (_, options) => {
            const response = responseFor(JSON.parse(options.body), { poi: 'READY' })
            response.blocks.poi.dining = { status: 'READY', data: { snapshot: 7, version: 'test',
                coverage: 'UNKNOWN', completeness: 'UNKNOWN', observed_at: null, places } }
            return new Response(JSON.stringify(response))
        })
        const poi = (await api.fetchPlaceAnalysis(input)).blocks.poi
        assert.equal(poi.status, 'READY')
        assert.equal(poi.dining.status, places.length === 1 && places[0] === place ? 'READY' : 'ERROR')
    }
})
