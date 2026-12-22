import { enableVegetation, openMapLayers, openMapSettings, showSatelliteInLayers } from './support/map-controls.mjs'
import { expect, test } from '@playwright/test'
import { GeoJSONVT } from '@maplibre/geojson-vt'
import { fromGeojsonVt } from '@maplibre/vt-pbf'
import { responseFor } from '../frontend/fixtures/place-analysis.mjs'

test.beforeEach(async ({ page }) => enableVegetation(page))

const terrainTiles = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/**'
const terrainPng = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAQAAAAEACAIAAADTED8xAAAB/klEQVR42u3TQQ0AAAgDsUlHClL3xwJNquCSy2zgLQkwABgADAAGAAOAAcAAYAAwABgADAAGAAOAAcAAYAAwABgADAAGAAOAAcAAYAAwABgADAAGAAOAAcAAYAAwABgADAAGAAOAAcAAYAAwABgADAAGAAOAAcAAYAAwABgADIABVMAAYAAwABgADAAGAAOAAcAAYAAwABgADAAGAAOAAcAAYAAwABgADAAGAAOAAcAAYAAwABgADAAGAAOAAcAAYAAwABgADAAGAAOAAcAAYAAwABgADAAGAAOAAcAAYAAwAAYAA4ABwABgADAAGAAMAAYAA4ABwABgADAAGAAMAAYAA4ABwABgADAAGAAMAAYAA4ABwABgADAAGAAMAAYAA4ABwABgADAAGAAMAAYAA4ABwABgADAAGAAMAAYAA4ABMIAEGAAMAAYAA4ABwABgADAAGAAMAAYAA4ABwABgADAAGAAMAAYAA4ABwABgADAAGAAMAAYAA4ABwABgADAAGAAMAAYAA4ABwABgADAAGAAMAAYAA4ABwABgADAAGAAMAAbAAGAAMAAYAAwABgADgAHAAGAAMAAYAAwABgADgAHAAGAAMAAYAAwABgADgAHAAGAAMAAYAAwABgADgAHAAGAAMAAYAAwABgADgAHAAGAAMAAYAAwABgADgAHgKPTkEOHbz54BAAAAAElFTkSuQmCC', 'base64') // 160 m, encoded as Terrarium RGB.
const satellitePng = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64')
const imageryPng = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGO4pOsGAAMaAUYOwgtKAAAAAElFTkSuQmCC', 'base64')
const terrainReply = { contentType: 'image/png', headers: { 'access-control-allow-origin': '*' }, body: terrainPng }

function readMap(page) {
    return page.evaluate(() => {
        const map = window.__smokeMapIn('.pa-map')
        return {
            center: map.getCenter().toArray(),
            zoom: map.getZoom(),
            pitch: map.getPitch(),
            elevation: map.queryTerrainElevation(map.getCenter()),
            terrain: map.getTerrain()?.source ?? null,
            exaggeration: map.getTerrain()?.exaggeration ?? null,
            hasTerrainSource: !!map.getSource('pa-terrain'),
            circle: map.getSource('pa-radius')?.serialize().data,
        }
    })
}

async function openAnalysis(page, withStation = false) {
    const analysisRequests = []
    await page.route('**/api/v1/place-analysis', route => {
        const request = route.request().postDataJSON()
        analysisRequests.push(request)
        const response = responseFor(request, { poi: 'READY', satellite: 'READY', ...(withStation ? { air: 'READY' } : {}) })
        if (withStation && response.blocks.air) {
            response.blocks.air.data.stations = [{
                id: '1001', name: 'Синтетическая станция', source: 'air.krasn.ru/project/9', status: 'UNKNOWN',
                lon: 92.851, lat: 56.011, crs: 'EPSG:4326', distance_m: 100,
                coordinate_reason: 'A11_OPERATOR_MAP_INTERPRETATION',
                coordinate_provenance: { raw_file: 'raw/air-project9-api.json', source_id: '1001' },
                selected: false, group: 'unlocated', latest: null,
                history: { status: 'UNAVAILABLE', reason: 'SOURCE_ROW_MISSING', first_observed_at_raw: null,
                    last_observed_at_raw: null, row_count: 0, null_values: 0, missing_hour_bins: 3 },
            }]
            response.blocks.air.data.counts.unlocated = 1
        }
        return route.fulfill({ json: response })
    })
    await page.route('**/api/v1/satellite/**', route => route.fulfill({ contentType: 'image/png', body: satellitePng }))
    await page.goto('/')
    await openMapSettings(page)
    const mode = page.getByRole('group', { name: 'Режим карты' })
    const flat = mode.getByRole('button', { name: '2D', exact: true })
    const relief = mode.getByRole('button', { name: '3D', exact: true })
    await expect(flat).toHaveAttribute('aria-pressed', 'true')
    await expect(relief).toBeEnabled()

    await page.getByRole('button', { name: 'Точка на карте', exact: true }).press('Enter')
    await page.locator('.pa-map').press('Enter')
    await page.getByRole('button', { name: 'Использовать точку', exact: true }).press('Enter')
    const marker = page.locator('.pa-map-marker[data-poi-id="osm:node:1"]')
    await expect(marker).toBeVisible()
    await expect.poll(() => analysisRequests.length).toBe(4)
    expect(analysisRequests.at(-1)).toMatchObject({ blocks: ['satellite'], date: '2024-08-15' })
    await openMapSettings(page)
    return { mode, flat, relief, marker, analysisRequests }
}

async function openVegetationWithMarkers(page, withStation = false) {
    await openMapLayers(page)
    await page.getByRole('button', { name: 'Закрепить — Объекты рядом' }).press('Enter')
    if (withStation) await page.getByRole('button', { name: 'Закрепить — Станции воздуха' }).press('Enter')
    await openMapSettings(page)
    await page.getByRole('tab', { name: 'NDVI — Растительность', exact: true }).press('Enter')
}

test('3D loads terrain on demand and fits the selected place while preserving analysis', async ({ page }) => {
    const requests = []
    await page.route(terrainTiles, route => {
        requests.push(route.request().url())
        return route.fulfill(terrainReply)
    })
    const { mode, flat, relief, marker, analysisRequests } = await openAnalysis(page)
    await openVegetationWithMarkers(page)
    const date = page.getByLabel('Дата снимка', { exact: true })
    await date.selectOption('2024-05-07')
    await expect(page.locator('[data-satellite-coverage]')).toBeVisible()
    const scope = page.getByLabel('Область на карте')
    await scope.selectOption('circle')
    await showSatelliteInLayers(page)
    await page.evaluate(() => {
        const map = window.__smokeMapIn('.pa-map')
        const { lng, lat } = map.getCenter()
        map.jumpTo({ center: [lng + .001, lat], zoom: 14.4 })
    })
    const requestCount = analysisRequests.length
    const initial = await readMap(page)
    expect(initial).toMatchObject({ pitch: 0, terrain: null, hasTerrainSource: false })
    expect(requests).toHaveLength(0)
    expect(initial.circle.geometry.type).toBe('Polygon')

    const controlBounds = await mode.boundingBox()
    const zoomControls = await page.locator('.pa-map-zoom').boundingBox()
    expect(controlBounds.x + controlBounds.width <= zoomControls.x
        || controlBounds.y >= zoomControls.y + zoomControls.height).toBe(true)
    await relief.press('Space')
    await expect(relief).toHaveAttribute('aria-pressed', 'true')
    await expect(relief).toBeFocused()
    await expect.poll(async () => (await readMap(page)).elevation).toBeCloseTo(240, 6)
    const tilted = await readMap(page)
    expect(tilted).toMatchObject({ terrain: 'pa-terrain', exaggeration: 1.5, hasTerrainSource: true, circle: initial.circle })
    expect(tilted.pitch).toBeCloseTo(55, 8)
    expect(tilted.center).not.toEqual(initial.center)
    expect(await page.evaluate(() => {
        const map = window.__smokeMapIn('.pa-map')
        const circle = map.getSource('pa-radius').serialize().data.geometry.coordinates[0]
        const { clientWidth, clientHeight } = map.getContainer()
        return circle.every(coordinate => {
            const { x, y } = map.project(coordinate)
            return x >= 0 && x <= clientWidth && y >= 0 && y <= clientHeight
        })
    })).toBe(true)
    expect(requests.length).toBeGreaterThan(0)
    await expect(page.getByRole('link', { name: 'Рельеф AWS Terrain Tiles' })).toHaveCount(1)
    await expect(marker).toBeVisible()
    await expect(date).toHaveValue('2024-05-07')
    await expect(scope).toHaveValue('circle')

    // Returning to 2D keeps the position the user reached while exploring in 3D.
    await page.evaluate(() => window.__smokeMapIn('.pa-map').jumpTo({ center: [92.852, 56.011], zoom: 15 }))
    const explored = await readMap(page)
    await flat.press('Enter')
    await expect(flat).toHaveAttribute('aria-pressed', 'true')
    const restored = await readMap(page)
    expect(restored).toMatchObject({ pitch: 0, terrain: null, hasTerrainSource: false, circle: initial.circle })
    expect(restored.center).toEqual(explored.center)
    expect(restored.zoom).toBeCloseTo(explored.zoom, 8)
    await expect(page.getByRole('link', { name: 'Рельеф AWS Terrain Tiles' })).toHaveCount(0)
    await expect(marker).toBeVisible()
    await expect(date).toHaveValue('2024-05-07')
    await expect(scope).toHaveValue('circle')
    expect(analysisRequests).toHaveLength(requestCount)
})

test('satellite basemap refreshes attribution and preserves terrain and analysis layers', async ({ page }) => {
    test.setTimeout(60_000)
    const viewports = []
    await page.route('**/api/v1/basemap/imagery/viewport', route => {
        viewports.push(route.request().postDataJSON())
        return route.fulfill({ json: {
            provider: 'google', max_zoom: 19, tile_size: 256,
            attribution: viewports.length === 1 ? 'Map data © Google, First area' : 'Map data © Google, Second area',
        } })
    })
    await page.route('**/api/v1/basemap/imagery/*/*/*', route => route.fulfill({ contentType: 'image/png', body: imageryPng }))
    await page.route(terrainTiles, route => route.fulfill(terrainReply))
    const { relief, marker, analysisRequests } = await openAnalysis(page)
    await openVegetationWithMarkers(page)
    const date = page.getByLabel('Дата снимка', { exact: true })
    await date.selectOption('2024-05-07')
    await expect(page.locator('[data-satellite-coverage]')).toBeVisible()
    const scope = page.getByLabel('Область на карте')
    await scope.selectOption('circle')
    await showSatelliteInLayers(page)
    const requestCount = analysisRequests.length

    const basemap = page.getByRole('group', { name: 'Подложка карты' })
    const vectorButton = basemap.getByRole('button', { name: 'Карта', exact: true })
    const imageryButton = basemap.getByRole('button', { name: 'Спутниковый фон', exact: true })
    const credit = page.locator('.pa-imagery-credit')
    const vectorCredit = page.locator('.pa-map .maplibregl-ctrl-attrib-inner')
    await expect(vectorCredit).toBeVisible()
    await expect(vectorCredit).toHaveText(/(?:^| \| )© OpenMapTiles · © OpenStreetMap(?: \| |$)/)
    await expect(vectorCredit.getByRole('link', { name: 'OpenMapTiles' })).toHaveAttribute('href', 'https://openmaptiles.org/')
    await expect(vectorCredit.getByRole('link', { name: 'OpenStreetMap' })).toHaveAttribute('href', 'https://www.openstreetmap.org/copyright')
    const before = await readMap(page)
    expect(viewports).toHaveLength(0)
    await expect(vectorButton).toHaveAttribute('aria-pressed', 'true')
    await imageryButton.press('Space')
    await expect(credit).toContainText('Map data © Google, First area')
    await expect(credit.getByRole('img', { name: 'Google Maps' })).toBeVisible()
    expect(await readMap(page)).toEqual(before)
    const order = await page.evaluate(() => {
        const map = window.__smokeMapIn('.pa-map')
        return {
            order: map.getStyle().layers.map(layer => layer.id),
            vector: map.getLayoutProperty('offline', 'visibility'),
        }
    })
    expect(order.vector).toBe('none')
    expect(order.order.indexOf('pa-imagery-basemap')).toBeLessThan(order.order.indexOf('pa-satellite-ndvi-raster'))
    expect(order.order.indexOf('pa-imagery-basemap')).toBeLessThan(order.order.indexOf('pa-radius-casing'))
    expect(order.order.indexOf('pa-radius-casing')).toBeLessThan(order.order.indexOf('pa-radius-line'))
    const radiusPaint = await page.evaluate(() => {
        const map = window.__smokeMapIn('.pa-map')
        return {
            casing: map.getPaintProperty('pa-radius-casing', 'line-color'),
            line: map.getPaintProperty('pa-radius-line', 'line-color'),
        }
    })
    expect(radiusPaint).toEqual({ casing: '#fff', line: '#245b45' })
    await expect(page.locator('.maplibregl-ctrl-scale')).toHaveText(/\d+\s+(м|км)/)

    const imageryOutsideCircle = () => page.evaluate(() => new Promise(resolve => {
        const map = window.__smokeMapIn('.pa-map')
        map.once('render', () => {
            const canvas = map.getCanvas(), gl = canvas.getContext('webgl2')
            const pixel = new Uint8Array(4)
            gl.readPixels(Math.floor(canvas.width * .08), Math.floor(canvas.height * .5), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel)
            resolve([...pixel])
        })
        map.triggerRepaint()
    }))
    await expect.poll(imageryOutsideCircle, { timeout: 20_000 }).toEqual([210, 45, 70, 255])

    await relief.press('Enter')
    await expect.poll(async () => (await readMap(page)).elevation).toBeCloseTo(240, 6)
    await page.evaluate(() => {
        window.__smokeMapIn('.pa-map').jumpTo({ center: [92.851, 56.011], zoom: 15, bearing: 30 })
    })
    await expect(credit).toContainText('Map data © Google, Second area')
    await expect.poll(imageryOutsideCircle, { timeout: 20_000 }).toEqual([210, 45, 70, 255])
    expect(viewports.length).toBeGreaterThan(1)
    await expect.poll(() => viewports.at(-1)?.zoom).toBe(15)
    const tilted = await readMap(page)
    await vectorButton.press('Enter')
    await expect(credit).toHaveCount(0)
    await expect(vectorButton).toHaveAttribute('aria-pressed', 'true')
    expect(await readMap(page)).toEqual(tilted)
    expect(await page.evaluate(() => {
        const map = window.__smokeMapIn('.pa-map')
        return !map.getLayer('pa-imagery-basemap') && map.getLayoutProperty('offline', 'visibility') === 'visible'
    })).toBe(true)
    await expect(date).toHaveValue('2024-05-07')
    await expect(scope).toHaveValue('circle')
    await expect(marker).toBeAttached()
    expect(analysisRequests).toHaveLength(requestCount)
})

test('satellite basemap restores the vector map after a failure and retries with clean Google satellite tiles', async ({ page }) => {
    let available = false
    const tileRequests = []
    await page.route('**/api/v1/basemap/imagery/viewport', route => route.fulfill(available
        ? { json: { provider: 'google_direct' } } : { status: 503, json: { code: 'IMAGERY_UNAVAILABLE' } }))
    await page.route(/^https:\/\/mt1\.google\.com\/vt\//, route => {
        tileRequests.push(route.request().url())
        return route.fulfill({
            contentType: 'image/png', headers: { 'access-control-allow-origin': '*' }, body: satellitePng,
        })
    })
    const { marker, analysisRequests } = await openAnalysis(page)
    const before = await readMap(page)
    const basemap = page.getByRole('group', { name: 'Подложка карты' })
    await basemap.getByRole('button', { name: 'Спутниковый фон', exact: true }).press('Enter')
    const alert = page.getByRole('alert').filter({ hasText: 'Спутниковая подложка недоступна' })
    await expect(alert).toBeVisible()
    await expect(basemap.getByRole('button', { name: 'Карта', exact: true })).toHaveAttribute('aria-pressed', 'true')
    expect(await readMap(page)).toEqual(before)

    available = true
    await alert.getByRole('button', { name: 'Повторить' }).press('Enter')
    const credit = page.locator('.pa-imagery-credit')
    await expect(credit.getByRole('img', { name: 'Google Maps' })).toBeVisible()
    await expect(credit).toContainText('© Google')
    await expect(page.getByText('Дата съёмки не указана', { exact: true })).toBeVisible()
    expect(tileRequests).not.toHaveLength(0)
    expect(tileRequests[0]).toMatch(/^https:\/\/mt1\.google\.com\/vt\/lyrs=s&hl=ru&x=\d+&y=\d+&z=\d+$/)
    const firstZoom = Number(tileRequests[0].match(/&z=(\d+)$/)[1])
    await page.evaluate(() => window.__smokeMapIn('.pa-map').jumpTo({ zoom: 18 }))
    await expect.poll(() => tileRequests.some(url => Number(url.match(/&z=(\d+)$/)?.[1]) > Math.max(14, firstZoom))).toBe(true)
    await expect(alert).toHaveCount(0)
    await page.evaluate(zoom => window.__smokeMapIn('.pa-map').jumpTo({ zoom }), before.zoom)
    expect(await readMap(page)).toEqual(before)
    await expect(marker).toBeAttached()
    expect(analysisRequests).toHaveLength(4)
})

for (const [mode, failure] of [['2D', '503'], ['3D', '503'], ['2D', 'stall']]) {
    test(`imagery ${mode} recovers from ${failure} after a successful start and movement`, async ({ page }) => {
        test.setTimeout(60_000)
        let fail = false, failedRequests = 0
        const held = []
        await page.route('**/api/v1/basemap/imagery/viewport', route => route.fulfill({ json: { provider: 'google_direct' } }))
        await page.route(/^https:\/\/mt1\.google\.com\/vt\//, route => {
            if (fail) {
                failedRequests++
                if (failure === 'stall') { held.push(route); return }
                return route.fulfill({ status: 503, headers: { 'access-control-allow-origin': '*' }, body: '' })
            }
            return route.fulfill({ contentType: 'image/png', headers: { 'access-control-allow-origin': '*' }, body: imageryPng })
        })
        await page.route(terrainTiles, route => route.fulfill(terrainReply))
        const { relief, marker, analysisRequests } = await openAnalysis(page, true)
        const station = page.locator('.pa-map-station[data-station-id="1001"]')
        await expect(station).toBeAttached()
        await openVegetationWithMarkers(page, true)
        const date = page.getByLabel('Дата снимка', { exact: true })
        await date.selectOption('2024-05-07')
        await expect(page.locator('[data-satellite-coverage]')).toBeVisible()
        const scope = page.getByLabel('Область на карте')
        await scope.selectOption('circle')
        await showSatelliteInLayers(page)
        if (mode === '3D') {
            await relief.press('Enter')
            await expect.poll(async () => (await readMap(page)).elevation).toBeCloseTo(240, 6)
        }
        const basemap = page.getByRole('group', { name: 'Подложка карты' })
        await basemap.getByRole('button', { name: 'Спутниковый фон', exact: true }).press('Enter')
        await expect(page.locator('.pa-imagery-credit')).toBeVisible()
        await expect.poll(() => page.evaluate(() => window.__smokeMapIn('.pa-map').areTilesLoaded())).toBe(true)
        const oldSource = await page.evaluate(() => window.__smokeMapIn('.pa-map').getLayer('pa-imagery-basemap').source)
        const overlays = () => page.evaluate(() => {
            const map = window.__smokeMapIn('.pa-map')
            return map.getStyle().layers.filter(layer => layer.id.startsWith('pa-') && layer.id !== 'pa-imagery-basemap')
        })
        const beforeLayers = await overlays()
        const requestCount = analysisRequests.length
        fail = true
        await page.evaluate(() => window.__smokeMapIn('.pa-map').jumpTo({ center: [93.4, 56.1], zoom: 14, bearing: 35 }))
        await expect.poll(() => failedRequests).toBeGreaterThan(0)
        const moved = await readMap(page)
        const alert = page.getByRole('alert').filter({ hasText: 'Спутниковая подложка недоступна' })
        await expect(alert).toBeVisible({ timeout: 12_000 })
        await expect(basemap.getByRole('button', { name: 'Карта', exact: true })).toHaveAttribute('aria-pressed', 'true')
        expect(await page.evaluate(() => window.__smokeMapIn('.pa-map').getLayoutProperty('offline', 'visibility'))).toBe('visible')
        expect(await readMap(page)).toEqual(moved)
        expect(await overlays()).toEqual(beforeLayers)
        await expect(marker).toBeAttached()
        await expect(station).toBeAttached()
        await expect(date).toHaveValue('2024-05-07')
        await expect(scope).toHaveValue('circle')
        fail = false
        await alert.getByRole('button', { name: 'Повторить' }).press('Enter')
        await expect(page.locator('.pa-imagery-credit')).toBeVisible()
        await expect(alert).toHaveCount(0)
        // Deliver obsolete source errors after a successful retry, through the real integration.
        await page.evaluate(sourceId => window.__smokeMapIn('.pa-map').fire('error', {
            sourceId, error: new Error('Synthetic late imagery failure'),
        }), oldSource)
        for (const route of held) await route.abort().catch(() => {})
        await page.waitForTimeout(8500)
        await expect(page.locator('.pa-imagery-credit')).toBeVisible()
        await expect(alert).toHaveCount(0)
        expect(await readMap(page)).toEqual(moved)
        expect(await overlays()).toEqual(beforeLayers)
        await expect(station).toBeAttached()
        expect(await page.evaluate(() => window.__smokeMapIn('.pa-map').getBearing())).toBeCloseTo(35, 8)
        expect(analysisRequests).toHaveLength(requestCount)
    })
}

test('individual imagery tile errors preserve satellite during startup and movement', async ({ page }) => {
    test.setTimeout(45_000)
    let failNext = true
    await page.route('**/api/v1/basemap/imagery/viewport', route => route.fulfill({ json: { provider: 'google_direct' } }))
    await page.route(/^https:\/\/mt1\.google\.com\/vt\//, route => {
        const failed = failNext
        failNext = false
        return route.fulfill({ status: failed ? 503 : 200, contentType: 'image/png',
            headers: { 'access-control-allow-origin': '*' }, body: failed ? '' : imageryPng })
    })
    const { analysisRequests } = await openAnalysis(page)
    const errors = await page.evaluateHandle(() => {
        const errors = []
        window.__smokeMapIn('.pa-map').on('error', event => {
            if (event.sourceId?.startsWith('pa-imagery-basemap-')) errors.push(event.sourceId)
        })
        return errors
    })
    const errorCount = () => errors.evaluate(errors => errors.length)
    await page.getByRole('button', { name: 'Спутниковый фон', exact: true }).press('Enter')
    await expect.poll(errorCount).toBe(1)
    await expect(page.locator('.pa-imagery-credit')).toBeVisible()
    await page.waitForTimeout(8500)
    await expect(page.locator('.pa-imagery-credit')).toBeVisible()
    failNext = true
    await page.evaluate(() => window.__smokeMapIn('.pa-map').jumpTo({ center: [93.4, 56.1], zoom: 14 }))
    const moved = await readMap(page)
    await expect.poll(errorCount).toBe(2)
    await page.waitForTimeout(8500)
    await expect(page.locator('.pa-imagery-credit')).toBeVisible()
    await expect(page.getByRole('alert').filter({ hasText: 'Спутниковая подложка недоступна' })).toHaveCount(0)
    expect(await readMap(page)).toEqual(moved)
    expect(analysisRequests).toHaveLength(4)
})

test('initial imagery tile failure restores vector and retries', async ({ page }) => {
    let available = false
    await page.route('**/api/v1/basemap/imagery/viewport', route => route.fulfill({ json: { provider: 'google_direct' } }))
    await page.route(/^https:\/\/mt1\.google\.com\/vt\//, route => route.fulfill({
        status: available ? 200 : 503, contentType: 'image/png',
        headers: { 'access-control-allow-origin': '*' }, body: available ? imageryPng : '',
    }))
    const { analysisRequests } = await openAnalysis(page)
    const before = await readMap(page)
    await page.getByRole('button', { name: 'Спутниковый фон', exact: true }).press('Enter')
    const alert = page.getByRole('alert').filter({ hasText: 'Спутниковая подложка недоступна' })
    await expect(alert).toBeVisible({ timeout: 12_000 })
    expect(await readMap(page)).toEqual(before)
    available = true
    await alert.getByRole('button', { name: 'Повторить' }).press('Enter')
    await expect(page.locator('.pa-imagery-credit')).toBeVisible()
    expect(await readMap(page)).toEqual(before)
    expect(analysisRequests).toHaveLength(4)
})

test('building categories color 3D roofs and walls and keep unknown heights flat', async ({ page }) => {
    const footprint = (category, west, height) => ({
        type: 'Feature',
        properties: { category, height_m: height, base_m: height === null ? null : 0 },
        geometry: { type: 'Polygon', coordinates: [[[west, 56.0108], [west + .0002, 56.0108],
            [west + .0002, 56.0111], [west, 56.0111], [west, 56.0108]]] },
    })
    const features = [footprint('residential', 92.851, 18), footprint('education', 92.8515, null), footprint('unknown', 92.852, 12)]
    await page.route(terrainTiles, route => route.fulfill(terrainReply))
    await page.route('**/api/v1/basemap/imagery/viewport', route => route.fulfill({ json: { provider: 'google_direct' } }))
    await page.route(/^https:\/\/mt1\.google\.com\/vt\//, route =>
        route.fulfill({ ...terrainReply, body: imageryPng }))
    await page.route('**/api/v1/place-analysis/buildings', route => route.fulfill({ json: {
        scope: route.request().postDataJSON().scope, snapshot_id: 7, total: 3, found: 3, coverage: 'COVERED',
        counts: { residential: 1, education: 1, unknown: 1 }, map_limited: false,
        geometry: { type: 'FeatureCollection', features },
    } }))
    const { flat, relief } = await openAnalysis(page)
    await openMapLayers(page)
    const checkbox = page.getByRole('checkbox', { name: 'Категории и статистика зданий' })
    await checkbox.check()
    const buildingDetails = page.getByRole('button', { name: 'Статистика зданий в радиусе' })
    await buildingDetails.press('Enter')
    await expect(page.getByRole('region', { name: 'Статистика по зданиям' })).toContainText('Всего в наборе: 3')
    await buildingDetails.press('Space')
    await expect(checkbox).toBeChecked()
    await openMapSettings(page)
    const layer = 'pa-categorized-buildings-3d'
    const categories = id => page.evaluate(id => {
        const map = window.__smokeMapIn('.pa-map')
        return [...new Set(map.queryRenderedFeatures({ layers: [id] }).map(item => item.properties.category))].sort()
    }, id)
    const zoomToFootprints = () => page.evaluate(() => {
        window.__smokeMapIn('.pa-map').jumpTo({ center: [92.8513, 56.011], zoom: 16 })
    })
    await zoomToFootprints()
    await expect.poll(() => categories('pa-categorized-buildings')).toEqual(['education'])
    await expect.poll(() => categories(layer)).toEqual([])
    await openMapLayers(page)
    const expand = async () => {
        if (!await page.locator('.pa-building-filter[open]').count()) await page.locator('.pa-building-filter summary').click()
    }
    await expand()
    const homes = page.getByRole('checkbox', { name: 'Жилые', exact: true })
    await expect(homes).not.toBeChecked()
    await homes.check()
    const unknown = page.getByRole('checkbox', { name: 'Без категории' })
    await unknown.check()
    await expect.poll(() => categories('pa-categorized-buildings')).toEqual(['education', 'residential', 'unknown'])
    await unknown.uncheck()
    await openMapSettings(page)
    await relief.click()
    await zoomToFootprints()
    await expect.poll(() => categories(layer)).toEqual(['residential', 'unknown'])
    await expect.poll(() => categories('pa-categorized-buildings')).toEqual(['education'])
    const color = await page.evaluate(id => window.__smokeMapIn('.pa-map').getPaintProperty(id, 'fill-extrusion-color'), layer)
    expect(color).toEqual(expect.arrayContaining(['residential', '#88715c']))
    expect(color.at(-1)).not.toBe('#717780')
    await openMapLayers(page)
    await expand()
    await unknown.check()
    await expect.poll(() => page.evaluate(id => window.__smokeMapIn('.pa-map').getPaintProperty(id, 'fill-extrusion-color'), layer)).toContain('#717780')
    await unknown.uncheck()
    await openMapSettings(page)
    await page.getByRole('button', { name: 'Спутниковый фон', exact: true }).click()
    await expect(page.locator('.pa-imagery-credit')).toBeVisible()
    await expect.poll(() => categories(layer)).toEqual(['residential', 'unknown'])
    expect(await page.evaluate(id => {
        const ids = window.__smokeMapIn('.pa-map').getStyle().layers.map(layer => layer.id)
        return ids.indexOf('pa-imagery-basemap') < ids.indexOf(id)
    }, layer)).toBe(true)
    await openMapLayers(page)
    await checkbox.uncheck()
    await expect.poll(() => categories(layer)).toEqual([])
    await checkbox.check()
    await expect.poll(() => categories(layer)).toEqual(['residential', 'unknown'])
    await openMapSettings(page)
    await flat.click()
    await expect.poll(() => categories(layer)).toEqual([])
    await expect.poll(() => categories('pa-categorized-buildings')).toEqual(['education', 'residential'])
})

test('3D buildings follow the map theme and render on both basemaps', async ({ page }) => {
    const footprints = [
        ['complete', { render_height: 30, render_min_height: 6 }],
        ['hidden boolean', { render_height: 34, render_min_height: 0, hide_3d: true }],
        ['hidden integer', { render_height: 36, render_min_height: 0, hide_3d: 1 }],
        ['unknown base', { render_height: 26 }],
        ['inverted heights', { render_height: 16, render_min_height: 19 }],
    ].map(([name, heights], i) => {
        const west = 92.8509 + i * .00044, east = west + .00025
        const south = 56.0108, north = 56.0111
        return {
            type: 'Feature',
            properties: { name, ...heights },
            geometry: { type: 'Polygon', coordinates: [[[west, south], [east, south], [east, north], [west, north], [west, south]]] },
        }
    })
    const buildings = new GeoJSONVT({ type: 'FeatureCollection', features: footprints }, { maxZoom: 14 })
    await page.route('**/smoke-buildings/**/*.mvt', route => {
        const [, z, x, y] = new URL(route.request().url()).pathname.match(/\/(\d+)\/(\d+)\/(\d+)\.mvt$/)
        const tile = buildings.getTile(Number(z), Number(x), Number(y))
        return route.fulfill({
            contentType: 'application/vnd.mapbox-vector-tile',
            body: Buffer.from(fromGeojsonVt(tile ? { building: tile } : {})),
        })
    })
    await page.route(terrainTiles, route => route.fulfill(terrainReply))

    await page.route('**/api/v1/basemap/imagery/viewport', route => route.fulfill({ json: {
        provider: 'google', max_zoom: 19, tile_size: 256, attribution: 'Map data © Google',
    } }))
    await page.route('**/api/v1/basemap/imagery/*/*/*', route => route.fulfill({ contentType: 'image/png', body: imageryPng }))
    const { flat, relief, marker, analysisRequests } = await openAnalysis(page)
    await page.evaluate(() => {
        const map = window.__smokeMapIn('.pa-map')
        map.addSource('openmaptiles', {
            type: 'vector',
            tiles: [location.origin + '/smoke-buildings/{z}/{x}/{y}.mvt'],
            maxzoom: 14,
        })
        map.jumpTo({ center: [92.852, 56.011], zoom: 14.4 })
    })
    const initial = await readMap(page)
    const layer = () => page.evaluate(() => {
        const map = window.__smokeMapIn('.pa-map')
        return map.getStyle().layers.find(layer => layer.id === 'pa-buildings-3d') ?? null
    })
    // Opening 3D frames the whole analysis area. Zoom in separately to inspect buildings.
    const zoomToFootprints = () => page.evaluate(() => {
        window.__smokeMapIn('.pa-map').jumpTo({ center: [92.852, 56.011], zoom: 15.7 })
    })
    const drawn = () => page.evaluate(() => {
        const map = window.__smokeMapIn('.pa-map')
        return [...new Set(map.queryRenderedFeatures({ layers: ['pa-buildings-3d'] }).map(feature => feature.properties.name))]
    })
    await openMapLayers(page)
    const note = page.getByText('При приближении видны здания с приблизительными высотами.', { exact: true })
    expect(await layer()).toBeNull()
    await expect(note).toHaveCount(0)
    await openMapSettings(page)
    await relief.press('Space')
    await expect(note).toBeVisible()
    await openMapLayers(page)
    await expect(note).toBeHidden()
    await openMapSettings(page)
    await expect.poll(async () => (await readMap(page)).elevation).toBeCloseTo(240, 6)
    // Fitting the analysis area can land on either side of zoom 15.
    // The visibility cutoff is checked below at explicit zoom levels.
    expect(await layer()).toMatchObject({
        type: 'fill-extrusion', source: 'openmaptiles', 'source-layer': 'building', minzoom: 15,
    })

    await zoomToFootprints()
    await expect.poll(() => page.evaluate(() => {
        const features = window.__smokeMapIn('.pa-map').querySourceFeatures('openmaptiles', { sourceLayer: 'building' })
        return new Set(features.map(feature => feature.properties.name)).size
    })).toBe(footprints.length)
    await expect.poll(drawn).toEqual(['complete'])
    const beforeTheme = await readMap(page)
    const color = (await layer()).paint['fill-extrusion-color']
    await page.getByLabel('Тема подложки карты').selectOption('dark')
    await expect.poll(async () => (await layer()).paint['fill-extrusion-color']).not.toBe(color)
    expect(await readMap(page)).toEqual(beforeTheme)
    await expect.poll(drawn).toEqual(['complete'])
    await expect(marker).toBeAttached()

    await page.evaluate(() => window.__smokeMapIn('.pa-map').setZoom(14.5))
    await expect.poll(async () => (await layer()).layout.visibility).toBe('none')
    await expect.poll(drawn).toEqual([])
    await page.evaluate(() => window.__smokeMapIn('.pa-map').setZoom(15.7))
    await expect.poll(async () => (await layer()).layout.visibility).toBe('visible')
    await expect.poll(drawn).toEqual(['complete'])

    const basemap = page.getByRole('group', { name: 'Подложка карты' })
    const credit = page.locator('.pa-imagery-credit')
    const beforeSatellite = await readMap(page)
    await basemap.getByRole('button', { name: 'Спутниковый фон', exact: true }).press('Enter')
    await expect(credit).toBeVisible()
    await expect(note).toBeVisible()
    await openMapLayers(page)
    await expect(note).toBeHidden()
    await openMapSettings(page)
    await expect.poll(drawn).toEqual(['complete'])
    expect(await readMap(page)).toEqual(beforeSatellite)

    const expectBuildingsAboveImagery = async () => {
        const layers = await page.evaluate(() => window.__smokeMapIn('.pa-map').getStyle().layers.map(layer => layer.id))
        expect(layers).toContain('pa-imagery-basemap')
        expect(layers.indexOf('pa-buildings-3d')).toBeGreaterThan(layers.indexOf('pa-imagery-basemap'))
    }
    await expectBuildingsAboveImagery()
    await flat.press('Enter')
    expect(await layer()).toBeNull()
    await relief.press('Enter')
    await expect.poll(async () => (await readMap(page)).elevation).toBeCloseTo(240, 6)
    await zoomToFootprints()
    await expect.poll(drawn).toEqual(['complete'])
    await expectBuildingsAboveImagery()

    await basemap.getByRole('button', { name: 'Карта', exact: true }).press('Enter')
    await expect(credit).toHaveCount(0)
    await expect(note).toBeVisible()
    await openMapLayers(page)
    await expect(note).toBeHidden()
    await openMapSettings(page)
    await expect.poll(drawn).toEqual(['complete'])

    await flat.press('Enter')
    expect(await layer()).toBeNull()
    await expect(note).toHaveCount(0)
    expect((await readMap(page)).circle).toEqual(initial.circle)
    expect(analysisRequests).toHaveLength(4)
})

test('individual terrain tile failures keep 3D during startup and camera movement', async ({ page }) => {
    let failNextTile = true
    const { promise: initialReplies, resolve: releaseInitialReplies } = Promise.withResolvers()
    await page.route(terrainTiles, async route => {
        if (failNextTile) {
            failNextTile = false
            return route.fulfill({ status: 503, headers: terrainReply.headers, body: '' })
        }
        await initialReplies
        return route.fulfill(terrainReply)
    })
    const { relief, marker, analysisRequests } = await openAnalysis(page)
    const circle = (await readMap(page)).circle
    const terrainErrors = await page.evaluateHandle(() => {
        const errors = []
        window.__smokeMapIn('.pa-map').on('error', event => {
            if (event.sourceId === 'pa-terrain') errors.push(event.error.message)
        })
        return errors
    })
    const errorCount = () => terrainErrors.evaluate(errors => errors.length)

    try {
        await relief.click()
        await expect.poll(errorCount).toBe(1)
        await expect(relief).toHaveAttribute('aria-pressed', 'true')
    } finally {
        releaseInitialReplies()
    }
    await expect.poll(async () => (await readMap(page)).elevation).toBeCloseTo(240, 6)
    await expect.poll(() => page.evaluate(() => window.__smokeMapIn('.pa-map').areTilesLoaded())).toBe(true)

    failNextTile = true
    await page.evaluate(() => window.__smokeMapIn('.pa-map').jumpTo({
        center: [92.975, 56.075], zoom: 14, bearing: 75, pitch: 55,
    }))
    await expect.poll(errorCount).toBe(2)
    await expect.poll(() => page.evaluate(() => window.__smokeMapIn('.pa-map').areTilesLoaded())).toBe(true)
    await expect(relief).toHaveAttribute('aria-pressed', 'true')
    await expect(page.getByText('Рельеф недоступен.', { exact: false })).toHaveCount(0)
    const afterMove = await readMap(page)
    expect(afterMove).toMatchObject({ terrain: 'pa-terrain', circle })
    expect(afterMove.pitch).toBeCloseTo(55, 8)
    expect(await page.evaluate(() => window.__smokeMapIn('.pa-map').getBearing())).toBeCloseTo(75, 8)
    await expect(marker).toBeAttached()
    expect(analysisRequests).toHaveLength(4)
})

for (const status of [404, 503]) {
    test(`terrain ${status} returns to 2D and can be retried independently`, async ({ page }) => {
        let available = false
        let attempted = 0
        await page.route(terrainTiles, route => {
            attempted++
            return route.fulfill(available ? terrainReply : {
                status, headers: { 'access-control-allow-origin': '*' }, body: '',
            })
        })
        const { flat, relief, marker, analysisRequests } = await openAnalysis(page)
        const initial = await readMap(page)
        await relief.click()
        const message = page.getByText('Рельеф недоступен. Карта переключена в 2D.', { exact: true })
        await expect(message).toBeVisible({ timeout: 12_000 })
        await expect(flat).toHaveAttribute('aria-pressed', 'true')
        const restored = await readMap(page)
        expect(restored).toMatchObject({ pitch: 0, terrain: null, hasTerrainSource: false, circle: initial.circle })
        expect(restored.center).toEqual(initial.center)
        expect(restored.zoom).toBeCloseTo(initial.zoom, 8)
        expect(attempted).toBeGreaterThan(0)
        await expect(marker).toBeVisible()

        available = true
        await relief.click()
        await expect(message).toHaveCount(0)
        await expect(relief).toHaveAttribute('aria-pressed', 'true')
        await expect.poll(async () => (await readMap(page)).elevation).toBeCloseTo(240, 6)
        expect(analysisRequests).toHaveLength(4)
    })
}

test('building shadows render on the regular 3D map by day only', async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-06-21T05:00:00Z'))
    await page.route(terrainTiles, route => route.fulfill(terrainReply))
    await page.route('**/api/v1/basemap/imagery/viewport', route => route.fulfill({ json: {
        provider: 'google', max_zoom: 19, tile_size: 256, attribution: 'Map data © Google',
    } }))
    await page.route('**/api/v1/basemap/imagery/*/*/*', route => route.fulfill({ contentType: 'image/png', body: imageryPng }))
    await page.route('**/api/v1/place-analysis/buildings', route => route.fulfill({ json: {
        scope: 'viewport', snapshot_id: 7, total: 2, found: 2, coverage: 'COVERED', counts: { residential: 2 }, map_limited: false,
        geometry: { type: 'FeatureCollection', features: [18, null].map(height => ({
            type: 'Feature', properties: { category: 'residential', height_m: height, base_m: height === null ? null : 0 },
            geometry: { type: 'Polygon', coordinates: [[[92.86, 56.01], [92.8602, 56.01],
                [92.8602, 56.0102], [92.86, 56.0102], [92.86, 56.01]]] },
        })) },
    } }))
    await page.goto('/')
    await expect.poll(() => page.evaluate(() => !!window.__smokeMapIn('.pa-map')?.getSource('pa-building-shadows'))).toBe(true)
    await page.evaluate(() => {
        const map = window.__smokeMapIn('.pa-map')
        const query = map.querySourceFeatures.bind(map)
        map.addSource('openmaptiles', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } })
        map.querySourceFeatures = (id, opts) => id === 'openmaptiles' && opts?.sourceLayer === 'building'
            ? [{ render_height: 60, render_min_height: 0 }, { render_height: 30, render_min_height: 0, hide_3d: 1 },
                { render_height: 30 }].map(properties => ({
                type: 'Feature', properties, geometry: { type: 'Polygon',
                    coordinates: [[[92.85,56.01],[92.8502,56.01],[92.8502,56.0102],[92.85,56.0102],[92.85,56.01]]] },
            })) : query(id, opts)
        map.jumpTo({ zoom: 16 })
    })
    await page.getByRole('button', { name: 'Вид карты', exact: true }).press('Enter')
    const shadows = page.getByRole('checkbox', { name: 'Тени от зданий' })
    const projected = () => page.evaluate(async () =>
        (await window.__smokeMapIn('.pa-map').getSource('pa-building-shadows').getData()).features)
    const count = async () => (await projected()).length
    await expect.poll(count).toBe(0)
    await expect(shadows).toHaveCount(0)
    await page.getByRole('button', { name: '3D', exact: true }).press('Enter')
    await shadows.check()
    await expect.poll(count).toBe(5)
    expect(await page.evaluate(() => window.__smokeMapIn('.pa-map').getPaintProperty('pa-building-shadows', 'fill-layer-opacity'))).toBe(.28)
    const summer = await projected()
    const date = page.getByLabel('Дата моделирования теней')
    await expect(date).toHaveValue('2026-06-21')
    await expect(page.getByText('Восход ≈', { exact: false })).toBeVisible()
    await date.fill('2026-12-11')
    await expect.poll(projected).not.toEqual(summer)
    await page.getByLabel('Время моделирования теней').fill('15:00')
    await expect.poll(count).toBe(5)
    await page.getByRole('slider', { name: 'Шкала времени теней' }).press('End')
    await expect(page.getByLabel('Время моделирования теней')).toHaveValue('23:59')
    await expect(page.getByText('В это время солнце за горизонтом.')).toBeVisible()
    await expect.poll(count).toBe(0)
    await page.getByLabel('Время моделирования теней').fill('12:00')
    await expect.poll(count).toBe(5)
    await openMapLayers(page)
    const categories = page.getByRole('checkbox', { name: 'Категории и статистика зданий' })
    await categories.check()
    await expect.poll(async () => (await projected())[0]?.geometry.coordinates[0][0][0]).toBeGreaterThan(92.855)
    await expect.poll(count).toBe(5)
    await categories.uncheck()
    await expect.poll(async () => (await projected())[0]?.geometry.coordinates[0][0][0]).toBeLessThan(92.855)

    await openMapSettings(page)
    await page.getByRole('button', { name: 'Спутниковый фон', exact: true }).press('Enter')
    await expect(page.locator('.pa-imagery-credit')).toContainText('Map data © Google')
    await expect(shadows).toHaveCount(0)
    await expect.poll(count).toBe(0)
    await page.getByRole('button', { name: 'Карта', exact: true }).press('Enter')
    await expect(shadows).toBeChecked()
    await expect.poll(count).toBeGreaterThan(0)

    await page.getByRole('button', { name: '2D', exact: true }).press('Enter')
    await expect(shadows).toHaveCount(0)
    await expect.poll(count).toBe(0)
})
