import { switchAddressMode } from './support/geocoding.mjs'
import { openMapLayers, showAnalysisSheet, showSatelliteInLayers } from './support/map-controls.mjs'
import { fixtures as geocodingFixtures, preview as geocodingPreview } from './support/geocoding.mjs'
import { test, expect } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { airSnapshot, recommendLatest, responseFor } from '../frontend/fixtures/place-analysis.mjs'


const satelliteTile = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64')

async function choosePoint(page) {
    await expect.poll(() => page.evaluate(() => !!window.__smokeMapIn('.pa-map')?.isStyleLoaded())).toBe(true)
    const button = page.getByRole('button', { name: 'Точка на карте', exact: true })
    await button.focus(); await page.keyboard.press('Enter')
    await expect(page.locator('.pa-map')).toBeFocused()
    await page.keyboard.press('Enter')
    const analyze = page.getByRole('button', { name: 'Использовать точку', exact: true })
    await expect(analyze).toBeFocused(); await page.keyboard.press('Enter')
}
function fixture(route, statuses = {}) {
    return route.fulfill({ json: responseFor(route.request().postDataJSON(), statuses) })
}
const card = (page, key) => page.locator(`[data-analysis-block="${key}"]`)

async function setSystemColorScheme(page, colorScheme) {
    await page.emulateMedia({ colorScheme })
    await expect(page.locator('html')).toHaveAttribute('data-site-theme', colorScheme)
}

async function expectReadableText(locator, { pseudo = null, minSize = 13 } = {}) {
    await expect(locator).toBeVisible()
    const { contrast, fontSize } = await locator.evaluate((element, pseudo) => {
        const canvas = document.createElement('canvas')
        canvas.width = canvas.height = 1
        const context = canvas.getContext('2d', { willReadFrequently: true })
        const backgrounds = []
        for (let ancestor = element; ancestor; ancestor = ancestor.parentElement) {
            backgrounds.unshift(getComputedStyle(ancestor).backgroundColor)
        }
        for (const background of backgrounds) {
            context.fillStyle = background
            context.fillRect(0, 0, 1, 1)
        }
        const luminance = () => {
            const [r, g, b] = Array.from(context.getImageData(0, 0, 1, 1).data).slice(0, 3).map(channel => {
                const srgb = channel / 255
                return srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4
            })
            return 0.2126 * r + 0.7152 * g + 0.0722 * b
        }
        const background = luminance()
        const style = getComputedStyle(element, pseudo)
        context.globalAlpha = Number(style.opacity)
        context.fillStyle = style.color
        context.fillRect(0, 0, 1, 1)
        const foreground = luminance()
        return {
            contrast: (Math.max(foreground, background) + 0.05) / (Math.min(foreground, background) + 0.05),
            fontSize: parseFloat(style.fontSize),
        }
    }, pseudo)
    expect(contrast, `Text contrast for ${locator}`).toBeGreaterThanOrEqual(4.5)
    expect(fontSize, `Text size for ${locator}`).toBeGreaterThanOrEqual(minSize)
}

async function mockMappedStation(page, address) {
    const { summary } = airFixture()
    const station = summary.stations[0]
    Object.assign(station, {
        lon: 92.85, lat: 56.01, crs: 'EPSG:4326', distance_m: 0,
        coordinate_reason: 'A11_OPERATOR_MAP_INTERPRETATION',
        coordinate_provenance: { raw_file: 'raw/air-project9-api.json', source_id: station.id },
    })
    await page.route('**/api/v1/place-analysis', route => {
        const input = route.request().postDataJSON()
        if (!address) return route.fulfill({ json: analysisWithAir(input, summary) })
        const response = analysisWithAir({ ...input, place: { kind: 'point', ...address.point } }, summary)
        return route.fulfill({ json: { ...response, analysis_version: 2, place: address } })
    })
}

test('address analysis pins the station legend until manually unpinned', async ({ page }) => {
    const geo = await geocodingFixtures(page)
    await mockMappedStation(page, geo.selected.place)
    await page.goto('/analysis')
    await switchAddressMode(page)
    await geocodingPreview(page)
    await page.getByRole('button', { name: 'Подтвердить адрес', exact: true }).click()
    const legend = page.locator('#pa-pinned-legend .pa-air-key')
    await expect(legend).toBeVisible()
    await legend.getByRole('button', { name: 'Открепить легенду станций' }).click()
    await page.getByRole('tab', { name: 'Что рядом', exact: true }).press('Enter')
    await expect(page.locator('.pa-map-station')).toHaveCount(0)
    await airTab(page).press('Enter')
    await expect(page.locator('.pa-map-station')).toHaveCount(1)
    await expect(legend).toHaveCount(0)
})

test('satellite opacity and POI category filters leave independent map markers in place', async ({ page }) => {
    await mockMappedStation(page)
    await page.goto('/analysis')
    await choosePoint(page)

    const poi = page.locator('.pa-map-marker[data-poi-id="osm:node:1"]')
    const stationMarker = page.locator('.pa-map-station')
    await expect(poi).toHaveCount(1)
    await expect(stationMarker).toHaveCount(1)
    await poi.evaluate(element => { element.dataset.markerProbe = 'poi' })
    await stationMarker.evaluate(element => { element.dataset.markerProbe = 'station' })
    const pinned = page.locator('#pa-pinned-legend')
    await expect(pinned.locator('.pa-air-key')).toBeVisible()
    await expect(page.locator('#pa-layers-body')).toBeHidden()

    await showSatelliteInLayers(page)
    await openMapLayers(page)
    const layersToggle = page.getByRole('button', { name: 'Слои карты', exact: true })
    const legendToggle = page.getByRole('button', { name: 'Условные обозначения' })
    await expect(legendToggle).toHaveAttribute('aria-expanded', 'false')
    await legendToggle.click()
    await expect(page.getByRole('button', { name: 'Открепить легенду станций' })).toHaveAttribute('aria-pressed', 'true')
    await layersToggle.click()
    await expect(pinned).toContainText('Нет данных')
    await expect(pinned.locator('.pa-air-key__labels span')).toHaveText(['0', '5', '15', '50', '90', '140+'])
    await expect(pinned.locator('.pa-air-key__scale')).toBeVisible()
    await expect(pinned.locator('.pa-air-key')).toBeInViewport({ ratio: 1 })
    await pinned.getByRole('button', { name: 'Открепить легенду станций' }).click()
    await expect(pinned.locator('.pa-air-key')).toHaveCount(0)
    await layersToggle.click()
    await page.getByRole('button', { name: 'Закрепить легенду станций' }).click()
    await page.getByLabel('Непрозрачность спутникового слоя').press('ArrowLeft')
    await expect(page.locator('.pa-opacity output')).toHaveText('35%')
    await expect(poi).toHaveAttribute('data-marker-probe', 'poi')
    await expect(stationMarker).toHaveAttribute('data-marker-probe', 'station')

    await page.getByRole('tab', { name: 'Что рядом', exact: true }).press('Enter')
    await page.getByRole('combobox', { name: 'Категории объектов' }).selectOption({ label: 'Аптеки (1)' })
    await expect(poi).toHaveCount(1)
    await expect(stationMarker).toHaveCount(0)
    await expect(page.locator('.pa-air-key')).toHaveCount(0)
    await poi.press('Enter')
    await expect(page.locator('.pa-objects [data-poi-id="osm:node:1"] > button')).toHaveAttribute('aria-pressed', 'true')
})

test('layers follow tabs again after temporary visibility changes', async ({ page }) => {
    await mockMappedStation(page)
    await page.route('**/api/v1/satellite/**/*.png', route => route.fulfill({ body: satelliteTile, contentType: 'image/png' }))
    await page.goto('/')
    await choosePoint(page)
    await openMapLayers(page)
    const tab = name => page.getByRole('tab', { name, exact: true }).press('Enter')
    const layer = key => page.locator(`[data-layer-key="${key}"] input[type=checkbox]`).first()
    const station = page.locator('.pa-map-station')
    const poi = page.locator('.pa-map-marker[data-poi-id="osm:node:1"]')
    await tab('Что рядом')
    await expect(poi).toHaveCount(1)
    await expect(station).toHaveCount(0)
    await tab('Растительность (NDVI)')
    await expect(layer('satellite')).toBeChecked()
    await expect(poi).toHaveCount(0)
    await layer('objects').press('Space')
    await expect(poi).toHaveCount(1)
    await tab('Воздух')
    await expect(station).toHaveCount(1)
    await expect(poi).toHaveCount(0)
    await expect(layer('satellite')).not.toBeChecked()
    await layer('stations').press('Space')
    await tab('Растительность (NDVI)')
    await layer('satellite').press('Space')
    await page.getByLabel('Дата снимка', { exact: true }).selectOption('2024-05-07')
    await expect(page.locator('[data-satellite-coverage]')).toBeVisible()
    await expect(layer('satellite')).not.toBeChecked()
    await tab('Воздух')
    await expect(station).toHaveCount(1)
    await expect(poi).toHaveCount(0)
    await tab('Растительность (NDVI)')
    await expect(station).toHaveCount(0)
    await expect(layer('satellite')).toBeChecked()
})

test('analysis guides explain air and NDVI without reloading results', async ({ page }, testInfo) => {
    if (testInfo.project.name === 'phone-320') await page.setViewportSize({ width: 320, height: 500 })
    const calls = []
    await page.route('**/api/v1/place-analysis', route => {
        calls.push(route.request().postDataJSON().blocks[0])
        return fixture(route, { poi: 'READY' })
    })
    await page.goto('/analysis'); await choosePoint(page)
    await expect(card(page, 'poi').getByRole('status')).toHaveText('Готово')
    await expect.poll(() => calls.length).toBe(3)
    await expect(page.getByText('Как это работает', { exact: true })).toHaveCount(0)
    for (const [tab, title, explanation] of [
        ['Воздух', 'Как читать график воздуха', 'Почему станция может быть только в списке?'],
        ['Растительность (NDVI)', 'Как читать снимок и NDVI', 'NDVI сам по себе не показывает долю растительности'],
    ]) {
        await page.getByRole('tab', { name: tab, exact: true }).click()
        const guide = page.locator('.pa-guide summary')
        const heading = page.getByRole('heading', { name: title, exact: true })
        await expect(heading).not.toBeVisible()
        await guide.focus(); await page.keyboard.press('Enter')
        await expect(heading).toBeVisible()
        await expect(page.getByText(explanation, { exact: tab === 'Воздух' })).toBeVisible()
        await expect(page.locator('.pa-guide figure')).toBeVisible()
        if (tab === 'Воздух') {
            await expect(page.locator('.pa-guide')).toContainText('частицы до 2,5 мкм')
            await expect(page.locator('.pa-guide')).toContainText('частицы до 10 мкм')
            await expect(page.locator('.pa-guide')).toContainText('на общей шкале')
        }
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
        await page.keyboard.press('Space')
        await expect(heading).not.toBeVisible()
    }
    await page.getByRole('tab', { name: 'Обзор', exact: true }).click()
    await expect(card(page, 'poi').getByRole('status')).toHaveText('Готово')
    expect(calls).toHaveLength(3)
})

test('API blocks arrive and retry independently; real POI selection and server contour are preserved', async ({ page }) => {
    const calls = []; let airRoute; let firstResponse
    const errors = []; page.on('pageerror', e => errors.push(e.message))
    await page.route('**/api/v1/place-analysis', async route => {
        const request = route.request().postDataJSON(); calls.push(request)
        expect(route.request().method()).toBe('POST')
        if (request.blocks[0] === 'air' && !airRoute) { airRoute = route; return }
        if (request.blocks[0] === 'poi') firstResponse = responseFor(request, { poi: 'READY' })
        return fixture(route, { poi: 'READY' })
    })
    await page.goto('/analysis')
    await showAnalysisSheet(page)
    await expect(page.getByRole('heading', { name: 'Анализ территории', exact: true })).toBeVisible()
    const search = page.getByRole('banner').getByRole('combobox', { name: 'Поиск адреса' })
    for (const colorScheme of ['light', 'dark']) {
        await setSystemColorScheme(page, colorScheme)
        await expectReadableText(search, { pseudo: '::placeholder', minSize: 14 })
    }
    await expect(page.locator('.pa-map-marker, .pa-map-station')).toHaveCount(0)
    await choosePoint(page)
    await expect(page.locator('header .pa-search-point')).toHaveText('Точка на карте')
    await expect(card(page, 'poi').getByRole('status')).toHaveText('Готово')
    await expect(card(page, 'air').getByRole('status')).toHaveText('Загрузка…')
    await expect.poll(() => calls.length).toBe(3)
    expect(calls.every(r => r.place.kind === 'point' && !('address_id' in r.place))).toBe(true)
    await expect.poll(() => page.evaluate(() => window.__smokeMapIn('.pa-map')?.getSource('pa-radius')?.serialize().data)).toEqual({ type: 'Feature', properties: {}, geometry: firstResponse.analysis_area })
    await expect(page.locator('.pa-map-station')).toHaveCount(0)
    await expect.poll(() => page.evaluate(() => window.__smokeMapIn('.pa-map')?.getStyle().layers.some(layer => layer.type === 'raster' && layer.id.startsWith('pa-satellite-')))).toBe(false)
    await expect.poll(() => page.evaluate(() => Object.keys(window.__smokeMapIn('.pa-map')?.getStyle().sources ?? {}).some(id => id.startsWith('pa-satellite-')))).toBe(false)
    await airRoute.fulfill({ status: 503, json: { code: 'SERVICE_UNAVAILABLE', message: 'PRIVATE_CANARY' } })
    const overviewError = card(page, 'air').getByRole('status')
    const airErrorText = 'Не удалось загрузить данные о воздухе'
    const airTab = page.getByRole('tab', { name: 'Воздух', exact: true })
    await expect(overviewError).toHaveText(airErrorText)
    await expect(airTab.getByText('Сбой', { exact: true })).toBeVisible()
    await expect(airTab).toHaveAccessibleDescription('Сбой')
    await expect(page.getByRole('tab', { name: 'Что рядом', exact: true }).locator('.pa-problem-tag')).toHaveCount(0)
    for (const colorScheme of ['light', 'dark']) {
        await setSystemColorScheme(page, colorScheme)
        await expect(search).toHaveValue('')
        await expectReadableText(search, { pseudo: '::placeholder', minSize: 14 })
        await expectReadableText(overviewError)
        await airTab.click()
        await expectReadableText(page.locator('#pa-panel-air').getByText(airErrorText, { exact: true }))
        await page.getByRole('tab', { name: 'Обзор', exact: true }).click()
    }
    await airTab.click()
    await page.getByRole('button', { name: 'Повторить загрузку воздуха', exact: true }).click()
    await expect(airTab).toHaveAccessibleDescription('Недоступно')
    await page.getByRole('tab', { name: 'Обзор', exact: true }).click()
    await expect(card(page, 'air').getByRole('status')).toHaveText('Данные недоступны')
    expect(calls.map(r => r.blocks[0]).filter(k => k === 'poi')).toHaveLength(1)
    await expect(card(page, 'poi').getByRole('status')).toHaveText('Готово')
    await page.getByRole('tab', { name: 'Что рядом', exact: true }).click()
    await page.getByRole('combobox', { name: 'Категории объектов' }).selectOption({ label: 'Аптеки (1)' })
    const row = page.getByRole('button', { name: 'Synthetic API pharmacy 0 м по прямой', exact: true })
    await row.click(); await expect(row).toHaveAttribute('aria-pressed', 'true')
    await expect(page.locator('.pa-map-marker[data-poi-id="osm:node:1"]')).toHaveAttribute('aria-pressed', 'true')
    await page.getByRole('tab', { name: 'Обзор', exact: true }).click()
    await page.locator('.pa-map').scrollIntoViewIfNeeded()
    await page.locator('.pa-map-marker[data-poi-id="osm:node:1"]').click()
    await expect(page.getByRole('tab', { name: 'Что рядом', exact: true })).toHaveAttribute('aria-selected', 'true')
    await expect(row).toHaveAttribute('aria-pressed', 'true')
    await expect(page.getByText('PRIVATE_CANARY')).toHaveCount(0)
    expect(errors).toEqual([])
})

test('date change reloads only satellite; late replies are discarded and radius keeps a marked previous contour', async ({ page }) => {
    const routes = []; const calls = []
    await page.route('**/api/v1/place-analysis', route => { calls.push(route.request().postDataJSON()); routes.push(route) })
    await page.goto('/analysis'); await choosePoint(page)
    await expect.poll(() => calls.length).toBe(3)
    for (const route of routes.slice()) await fixture(route, { poi: 'READY', satellite: 'READY' })
    await page.getByRole('tab', { name: 'Растительность (NDVI)', exact: true }).click()
    await expect(page.getByLabel('Дата снимка')).toHaveValue('2024-08-15')
    await expect.poll(() => calls.length).toBe(4)
    expect(calls[3]).toMatchObject({ blocks: ['satellite'], date: '2024-08-15' })
    await fixture(routes[3], { satellite: 'READY' })
    await expect(card(page, 'satellite')).toHaveCount(0)
    await page.getByLabel('Дата снимка', { exact: true }).selectOption('2024-05-07')
    await expect(page.getByText('Загрузка спутниковых данных…')).toBeVisible()
    await expect.poll(() => calls.length).toBe(5)
    expect(calls[4].blocks).toEqual(['satellite']); expect(calls[4].date).toBe('2024-05-07')
    await fixture(routes[4], { satellite: 'READY' })
    await expect(page.locator('[data-satellite-coverage]')).toBeVisible()
    await page.getByRole('tab', { name: 'Обзор', exact: true }).click()
    await expect(card(page, 'poi').getByRole('status')).toHaveText('Готово')
    await expect(card(page, 'air').getByRole('status')).toHaveText('Данные недоступны')
    await expect(card(page, 'satellite').getByRole('status')).toHaveText('Наблюдение готово')
    const result = card(page, 'satellite').locator('.pa-overview-reading')
    await expect(result.locator('strong')).toHaveText('0,31')
    await expect(result.locator('time')).toHaveAttribute('datetime', '2024-05-07')
    await expect(result).toContainText(/Радиус 500 м · Данные для 87,5\s*% круга/)
    expect(calls).toHaveLength(5)
    const radius = page.getByRole('spinbutton', { name: 'Радиус анализа:' })
    await expect(radius).toBeHidden()
    await page.getByRole('button', { name: 'Радиус 500 м', exact: true }).press('Enter')
    await page.keyboard.press('Tab')
    await expect(radius).toBeFocused()
    await radius.fill('1000')
    await radius.press('Tab')
    const slider = page.getByRole('slider', { name: 'Радиус анализа', exact: true })
    await expect(slider).toBeFocused()
    const controls = await page.locator('#pa-radius-options').boundingBox()
    expect(controls.x).toBeGreaterThanOrEqual(0)
    expect(controls.x + controls.width).toBeLessThanOrEqual(page.viewportSize().width)
    await slider.press('Escape')
    await expect(radius).toBeHidden()
    await expect(page.getByRole('button', { name: 'Радиус 1000 м', exact: true })).toBeFocused()
    await expect(page.locator('.pa-map-marker')).toHaveCount(0)
    await expect(card(page, 'poi').getByRole('status')).toHaveText('Загрузка…')
    await expect(page.locator('.pa-map-radius-label')).toHaveText('500 м · предыдущий')
    await expect(page.getByText('На карте прежний контур · 500 м', { exact: true })).toBeVisible()
    await expect.poll(() => calls.length).toBe(7)
    const poiIndex = calls.findIndex(call => call.radius_m === 1000 && call.blocks[0] === 'poi')
    const satelliteIndex = calls.findIndex(call => call.radius_m === 1000 && call.blocks[0] === 'satellite')
    expect(poiIndex).toBeGreaterThanOrEqual(5)
    expect(satelliteIndex).toBeGreaterThanOrEqual(5)
    await expect(card(page, 'air').getByRole('status')).toHaveText('Данные недоступны')
    await fixture(routes[poiIndex], { poi: 'READY' })
    await expect(page.locator('.pa-map-radius-label')).toHaveText('1000 м')
    await expect(page.getByRole('button', { name: 'Радиус 1000 м', exact: true })).toBeVisible()
    await expect(card(page, 'poi').getByRole('status')).toHaveText('Готово')
    await expect(card(page, 'satellite')).toContainText('NDVI 0,31 для 500 м')
    expect(calls[satelliteIndex]).toMatchObject({ blocks: ['satellite'], date: '2024-05-07', radius_m: 1000 })
    await fixture(routes[satelliteIndex], { satellite: 'READY' })
    await expect(card(page, 'satellite').getByRole('status')).toHaveText('Наблюдение готово')
    await expect.poll(() => page.evaluate(() => window.__smokeMapIn('.pa-map')?.getSource('pa-radius')?.serialize().data)).toEqual({ type: 'Feature', properties: {}, geometry: responseFor(calls[poiIndex]).analysis_area })
})

test('unavailable providers never display demo objects or measurements; malformed response is retryable', async ({ page }) => {
    let poiCalls = 0
    await page.route('**/api/v1/place-analysis', route => {
        const request = route.request().postDataJSON()
        if (request.blocks[0] === 'poi' && ++poiCalls === 1) {
            const r = responseFor(request); r.place.point.lon += .1
            return route.fulfill({ json: r })
        }
        return fixture(route)
    })
    await page.goto('/analysis'); await choosePoint(page)
    await expect(card(page, 'poi').getByRole('status')).toHaveText('Получен несогласованный ответ')
    await card(page, 'poi').locator('#pa-load-poi').click()
    await expect(card(page, 'poi').getByRole('status')).toHaveText('Данные недоступны')
    for (const tab of ['Что рядом', 'Растительность (NDVI)', 'Воздух']) {
        await page.getByRole('tab', { name: tab, exact: true }).click()
        await expect(page.locator('.pa-map-marker, .pa-map-station, .pa-history')).toHaveCount(0)
        await expect(page.getByText('PM2,5 18,6', { exact: false })).toHaveCount(0)
    }
    await expect(page.getByText('Данные о станциях и наблюдениях пока недоступны.')).toBeVisible()
    await expect(page.getByText('Synthetic air provider unavailable')).toHaveCount(0)
})

const source = 'air.krasn.ru/project/9'
const historyPath = (version, id) => `/api/v1/air/snapshots/${version}/stations/${id}/history`
const hour = n => new Date(Date.UTC(2026, 7, 9, n)).toISOString().slice(0, 19).replace('T', ' ')
const displayedHour = n => {
    const [date, time] = hour(n).split(' ')
    return `${date.split('-').reverse().join('.')}, ${time.slice(0, 5)}`
}
function airFixture(version = airSnapshot.snapshot_version, firstValue = 0,
    values = [[firstValue, null, undefined, 12], [undefined, 42, undefined, undefined]]) {
    const lastRow = Math.max(...values.map(readings => readings.findLastIndex(value => value !== undefined)))
    const metadata = { ...airSnapshot, snapshot_version: version, last_observed_at_raw: hour(lastRow),
        window_raw: { begin_inclusive: hour(0), end_exclusive: hour(values[0].length) } }
    const histories = values.map((readings, index) => ({
        ...metadata, station_id: String(1001 + index), source,
        rows: readings.map((value, i) => ({
            observed_at_raw: hour(i), observed_at_utc: null, value: value ?? null, row_present: value !== undefined,
            missing_reason: value === undefined ? 'SOURCE_ROW_MISSING' : value === null ? 'SOURCE_VALUE_NULL_OR_ABSENT' : null,
            qc: 'UNKNOWN', qc_reason: value === undefined ? 'SOURCE_ROW_MISSING' : 'SOURCE_QC_NOT_PROVIDED',
        })),
    }))
    const stations = histories.map(({ station_id: id, rows }, index) => {
        const present = rows.filter(row => row.row_present)
        const latest = present.at(-1)
        return {
            id, name: index === 0 ? 'Станция Альфа' : 'Станция Бета', source, status: 'UNKNOWN',
            lon: null, lat: null, crs: null, distance_m: null, coordinate_reason: 'SOURCE_DATUM_CRS_UNCONFIRMED',
            selected: false, group: 'unlocated', latest,
            history: { status: 'AVAILABLE', reason: null, first_observed_at_raw: present[0].observed_at_raw,
                last_observed_at_raw: latest.observed_at_raw, row_count: present.length,
                null_values: present.filter(row => row.value === null).length, missing_hour_bins: rows.length - present.length },
        }
    })
    return { summary: { ...metadata, stations, counts: { selected: 0, unlocated: stations.length }, missing_selected_ids: [] }, histories }
}

function analysisWithAir(request, summary) {
    const response = responseFor(request, { poi: 'READY', air: 'READY', satellite: 'READY' })
    if (response.blocks.air) response.blocks.air.data = summary
    return response
}

const airTab = page => page.getByRole('tab', { name: 'Воздух', exact: true })
const airSeries = page => page.getByRole('region', { name: 'История PM2,5' })

test('overview charts keep missing hours and show NDVI shares independently of map layers', async ({ page }, info) => {
    await page.emulateMedia({ colorScheme: ['phone-320', 'short-desktop'].includes(info.project.name) ? 'dark' : 'light' })
    const values = Array.from({ length: 48 }, (_, i) => i === 15 ? null : 10 + Math.sin(i) * 2 + i % 4)
    const { summary, histories } = airFixture(airSnapshot.snapshot_version, 0, [values])
    Object.assign(summary.stations[0], { lon: 92.878, lat: 56.028, distance_m: 1600, crs: 'EPSG:4326',
        coordinate_reason: 'A11_OPERATOR_MAP_INTERPRETATION', recent_rows: histories[0].rows,
        coordinate_provenance: { raw_file: 'raw/air-project9-api.json', source_id: '1001' } })
    await page.route('**/api/v1/satellite/**', route => route.fulfill({ contentType: 'image/png', body: satelliteTile }))
    await page.route('**/api/v1/place-analysis', route => {
        const response = analysisWithAir(route.request().postDataJSON(), summary)
        const data = response.blocks.satellite?.data
        if (data) {
            recommendLatest(data)
            data.releases.find(r => r.date === data.recommended.date).coverage.ndvi_band_pixels = [40, 360, 800, 200, 200]
        }
        return route.fulfill({ json: response })
    })
    await page.goto('/')
    await choosePoint(page)
    await showAnalysisSheet(page, 'full')
    const air = card(page, 'air'), vegetation = card(page, 'satellite')
    await expect(air.locator('.pa-air-trend')).toContainText('48 ч')
    expect((await air.locator('.pa-air-trend path[vector-effect]').getAttribute('d')).match(/M/g)).toHaveLength(2)
    await expect(vegetation.locator('.pa-ndvi-thumbnail image').first()).toBeAttached()
    await expect(vegetation.locator('.pa-ndvi-shares b')).toHaveText(['25 %', '50 %', '25 %'])
    await page.evaluate(() => document.fonts.ready)
    expect(await page.evaluate(() => Array.from(document.fonts).some(face =>
        face.family.includes('Golos Text') && face.status === 'loaded'))).toBe(true)
    for (const item of [air, vegetation]) {
        const metric = item.locator('.pa-overview-reading strong')
        await expect(metric).toHaveCSS('font-family', /Golos Text/)
        await expect(metric).toHaveCSS('font-weight', '600')
        expect(await item.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
    }
})

test('nearest station reading opens Air; an off-screen station can be shown again', async ({ page }, info) => {
    if (info.project.name === 'phone-320') await page.setViewportSize({ width: 320, height: 500 })
    const { summary, histories } = airFixture(airSnapshot.snapshot_version, 0, [[0], [12], [11], [8]])
    for (const [index, station] of summary.stations.entries()) {
        Object.assign(station, { name: `Станция ${index + 1}`, lon: 92.878 + index * .006, lat: 56.028,
            crs: 'EPSG:4326', distance_m: 1600 + index * 100,
            coordinate_reason: 'A11_OPERATOR_MAP_INTERPRETATION',
            coordinate_provenance: { raw_file: 'raw/air-project9-api.json', source_id: station.id } })
    }
    summary.stations.reverse()
    const nearest = histories[0]
    await page.route('**/api/v1/place-analysis', route =>
        route.fulfill({ json: analysisWithAir(route.request().postDataJSON(), summary) }))
    await page.route(`**${historyPath(nearest.snapshot_version, nearest.station_id)}`, route => route.fulfill({ json: nearest }))
    await page.goto('/')
    await choosePoint(page)
    const overview = card(page, 'air')
    await expect(overview.locator('.pa-air-nearest')).toContainText('Станция 1 · 1,6 км по прямой')
    await expect(overview.locator('.pa-air-nearest__reading')).toHaveText('PM2,5 0 мкг/м³')
    await expect(overview.locator('time')).toHaveText(displayedHour(0))
    await expect(overview.locator('.pa-air-nearest')).toContainText('Ближайшая станция')
    await expect(overview.getByRole('button', { name: 'Открыть воздух' })).toBeVisible()
    await overview.click({ position: { x: 12, y: 16 } })
    await expect(airTab(page)).toHaveAttribute('aria-selected', 'true')
    const list = page.getByRole('list', { name: 'Станции мониторинга воздуха' })
    await expect(page.locator('.pa-air-nearest')).toHaveCount(0)
    await expect(list.getByRole('button', { name: 'Станция 1', exact: true })).toContainText('Ближайшая')
    await page.evaluate(() => window.__smokeMapIn('.pa-map').jumpTo({ center: [92.97, 56.05], zoom: 16 }))
    const locateNearest = page.getByRole('button', { name: 'Показать ближайшую станцию', exact: true })
    await expect(locateNearest).toBeVisible()
    await locateNearest.press('Enter')
    await expect(locateNearest).toHaveCount(0)
    const nearestMarker = stationMarker(page, nearest.station_id)
    await expect(nearestMarker.locator('.pa-map-station__icon')).toBeInViewport()
    await expect.poll(() => nearestMarker.evaluate(marker => {
        const box = marker.getBoundingClientRect()
        return marker.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2))
    })).toBe(true)
    if (page.viewportSize().width <= 820) {
        const legend = page.locator('#pa-pinned-legend .pa-air-key')
        await expect(legend).toBeVisible()
        const bounds = await legend.boundingBox()
        expect((await nearestMarker.boundingBox()).y).toBeGreaterThan(bounds.y + bounds.height)
    }
    await showAnalysisSheet(page)
    await expect(list.getByRole('button', { name: 'Станция 1', exact: true })).toHaveAttribute('aria-pressed', 'false')
    const search = page.getByRole('searchbox', { name: 'Поиск станции' })
    await search.fill('станция 1')
    await expect(list.getByRole('button')).toHaveCount(1)
    await search.clear()
    await expect(list.getByRole('button')).toHaveCount(4)
    expect(await list.evaluate(element => element.scrollHeight - element.clientHeight)).toBeLessThanOrEqual(1)
    await list.getByRole('button', { name: 'Станция 1', exact: true }).click()
    await expect(airSeries(page)).toBeVisible()
    await stationButton(page, 'Сменить станцию').click()
    await search.fill('станция 2')
    await expect(list.getByRole('button')).toHaveCount(1)
    await expect(page.locator('[data-history-station]')).toHaveText('График станции «Станция 1»')
    await search.press('Escape')
    await expect(page.locator('[data-history-station]')).toHaveCount(0)
    await expect(stationButton(page, 'Сменить станцию')).toBeFocused()
    const changeStation = await stationButton(page, 'Сменить станцию').boundingBox()
    const selectedStation = await list.getByRole('button', { name: 'Станция 1', exact: true }).boundingBox()
    expect(selectedStation.y - changeStation.y - changeStation.height).toBeGreaterThanOrEqual(6)
    const locate = page.getByRole('button', { name: 'Показать станцию' })
    await expect(locate).toHaveCount(0)
    await page.evaluate(() => window.__smokeMapIn('.pa-map').jumpTo({ center: [92.97, 56.05], zoom: 16 }))
    await expect(locate).toBeVisible()
    await locate.press('Enter')
    await expect(locate).toHaveCount(0)
    await showAnalysisSheet(page)
    await expect(list.getByRole('button', { name: 'Станция 1', exact: true })).toHaveAttribute('aria-pressed', 'true')
})
const stationButton = (page, name) => page.getByRole('button', { name, exact: true })
async function chooseStation(page, name) {
    if (!await stationButton(page, name).isVisible()) await stationButton(page, 'Сменить станцию').click()
    await stationButton(page, name).click()
}
const stationMarker = (page, id) => page.locator(`.pa-map-station[data-station-id="${id}"]`)
const airRange = page => airSeries(page).getByRole('combobox', { name: 'Период графика PM2,5' })
const hourlyValues = page => airSeries(page).getByText('Таблица значений')

async function openPointAir(page) {
    await page.goto('/')
    await choosePoint(page)
    await airTab(page).click()
    await expect(page.getByRole('list', { name: 'Станции мониторинга воздуха' })).toBeVisible()
}

test('exact address and keyboard station choice show zero and two distinct gaps', async ({ page }) => {
    const calls = []
    const geo = await geocodingFixtures(page)
    const { summary, histories: [history] } = airFixture()
    let historyCalls = 0
    await page.route(`**${historyPath(history.snapshot_version, history.station_id)}`, route => {
        historyCalls++
        expect(route.request().method()).toBe('GET')
        return route.fulfill({ json: history })
    })
    await page.route('**/api/v1/place-analysis', route => {
        const request = route.request().postDataJSON(); calls.push(request)
        const response = analysisWithAir({ ...request, place: { kind: 'point', ...geo.selected.place.point } }, summary)
        response.analysis_version = 2; response.place = geo.selected.place
        return route.fulfill({ json: response })
    })
    await page.goto('/analysis')
    await switchAddressMode(page)
    await geocodingPreview(page)
    await page.getByRole('button', { name: 'Подтвердить адрес', exact: true }).click()
    await expect.poll(() => calls.length).toBe(4)
    await expect(card(page, 'poi').getByRole('status')).toHaveText('Готово')
    expect(calls.every(r => r.place.kind === 'address' && r.analysis_version === 2 && r.place.selection_token === geo.selected.selection_token && !('lon' in r.place))).toBe(true)
    await airTab(page).click()
    const alpha = stationButton(page, 'Станция Альфа')
    await expect(alpha).toHaveAttribute('aria-pressed', 'false')
    expect(historyCalls).toBe(0)
    await expect(page.locator('.pa-map-station')).toHaveCount(0)
    await expect(page.getByText(/ближайшая/i)).toHaveCount(0)
    await page.keyboard.press('Tab')
    if (page.viewportSize().width <= 820) {
        await expect(page.getByRole('button', { name: /^Действия для места:/ })).toBeFocused()
        await page.keyboard.press('Tab')
    }
    await expect(page.locator('.pa-guide summary')).toBeFocused()
    await page.keyboard.press('Tab')
    await expect(page.locator('#pa-load-air')).toBeFocused()
    await page.keyboard.press('Tab')
    await expect(page.getByRole('searchbox', { name: 'Поиск станции' })).toBeFocused()
    await page.keyboard.press('Tab')
    await expect(page.locator('.pa-station-columns button').first()).toBeFocused()
    await page.keyboard.press('Tab')
    await expect(page.locator('.pa-station-columns button').last()).toBeFocused()
    await page.keyboard.press('Tab')
    await expect(alpha).toBeFocused()
    await page.keyboard.press('Space')
    await expect(alpha).toHaveAttribute('aria-pressed', 'true')
    await expect(airSeries(page)).toBeVisible()
    await expect(page.getByText(/Часовой пояс исходных меток и контроль качества неизвестны/)).toHaveCount(0)
    const sourceLink = page.getByRole('link', { name: source, exact: true })
    await expect(sourceLink).toBeVisible()
    await expect(sourceLink).toHaveAttribute('href', 'https://air.krasn.ru/')
    await expect(sourceLink).toHaveAttribute('rel', 'noopener noreferrer')
    await expect(page.getByText('Архив: 09.08.2026', { exact: true })).toBeVisible()
    const latest = airSeries(page).locator('.pa-air-latest')
    await expect(latest.locator('strong')).toHaveText('12 мкг/м³')
    await expect(latest.locator('time')).toHaveAttribute('datetime', hour(3).replace(' ', 'T'))
    await expect(latest.locator('time')).toHaveText('Время по источнику: 9 августа 2026 · 03:00')
    await expect(airSeries(page).locator('.pa-air-coverage')).toHaveText('Доступно 4 из 48 ч · 2 пропуска')
    const published = page.locator('.pa-air-meta time')
    await expect(published).toHaveAttribute('datetime', history.last_success_at)
    await expect(published).toHaveText('04.11.2026, 07:00 (Красноярск)')
    await expect(published).toHaveAttribute('title', '04.11.2026, 00:00 UTC')
    await expect(page.locator('.pa-chart__bin').first().locator('.pa-air-dot:visible')).toHaveCount(1)
    await expect(page.locator('.pa-air-lines path')).toHaveAttribute('d', /^M[^L]+M[^L]+$/)
    await expect(page.locator('.pa-chart [data-missing-reason] .pa-air-dot:visible')).toHaveCount(0)
    if (page.viewportSize().width > 820) {
        const bins = page.locator('.pa-chart__bin')
        await bins.first().focus()
        await bins.first().press('ArrowRight')
        await expect(page.locator('.pa-chart__series .pa-chart__reading strong')).toHaveText('Пустое значение')
        await bins.nth(1).press('Tab')
        await expect(page.locator('.pa-chart__series .pa-chart__reading')).toHaveCount(0)
        for (const [index, label] of ['0 мкг/м³', 'Пустое значение', 'Пропущен час', '12 мкг/м³'].entries()) {
            await bins.nth(index).hover({ position: { x: 5, y: 12 } })
            const reading = page.locator('.pa-chart__series .pa-chart__reading')
            await expect(reading.locator('time')).toHaveText(`9 августа 2026 · ${hour(index).slice(11, 16)}`)
            await expect(reading.locator('time')).toHaveAttribute('datetime', hour(index).replace(' ', 'T'))
            await expect(reading.locator('strong')).toHaveText(label)
        }
    }
    await hourlyValues(page).click()
    for (const [index, value] of ['0', 'Пустое значение', 'Пропущен час'].entries()) {
        const time = displayedHour(index)
        const row = airSeries(page).getByRole('row').filter({ has: page.getByRole('cell', { name: time, exact: true }) })
        await expect(row.getByRole('cell')).toHaveText([time, value])
    }
    expect(calls).toHaveLength(4)
    expect(historyCalls).toBe(1)
    const layers = page.getByRole('button', { name: 'Слои карты', exact: true })
    await layers.press('Enter')
    await expect(page.getByText('Станции без координат доступны в списке.', { exact: false })).toBeVisible()
    await layers.press('Escape')
    await page.getByRole('tab', { name: 'Обзор', exact: true }).click()
    await expect(card(page, 'poi').getByRole('status')).toHaveText('Готово')
})

async function ignoreHistoryAbort(page) {
    await page.addInitScript(() => {
        const original = window.fetch.bind(window)
        window.fetch = async (input, options) => {
            if (typeof input !== 'string' || !input.startsWith('/api/v1/air/snapshots/')) return original(input, options)
            const response = await original(input, { ...options, signal: undefined })
            const json = response.json.bind(response)
            response.json = async () => {
                const body = await json()
                setTimeout(() => { document.documentElement.dataset.lastHistoryBody = input }, 0)
                return body
            }
            return response
        }
    })
}

test('late station response cannot replace the chosen station', async ({ page }) => {
    const { summary, histories: [alpha, beta] } = airFixture()
    Object.assign(summary.stations[1], {
        lon: 92.91, lat: 56.023, crs: 'EPSG:4326', coordinate_reason: 'A11_OPERATOR_MAP_INTERPRETATION',
        coordinate_provenance: { raw_file: 'raw/air-project9-api.json', source_id: beta.station_id },
    })
    await ignoreHistoryAbort(page)
    let delayed
    const alphaPath = historyPath(alpha.snapshot_version, alpha.station_id)
    await page.route(`**${alphaPath}`, route => { delayed = route })
    await page.route(`**${historyPath(beta.snapshot_version, beta.station_id)}`, route => route.fulfill({ json: beta }))
    await page.route('**/api/v1/place-analysis', route => route.fulfill({ json: analysisWithAir(route.request().postDataJSON(), summary) }))
    await openPointAir(page)
    await expect(page.locator('.pa-map-station')).toHaveCount(1)
    await expect(stationMarker(page, alpha.station_id)).toHaveCount(0)
    await stationButton(page, 'Станция Альфа').click()
    await expect.poll(() => !!delayed).toBe(true)
    await chooseStation(page, 'Станция Бета')
    await expect(airSeries(page).locator('.pa-air-latest time')).toHaveAttribute('datetime', hour(1).replace(' ', 'T'))
    await hourlyValues(page).click()
    await expect(airSeries(page).getByRole('cell', { name: '42', exact: true })).toBeVisible()
    await delayed.fulfill({ json: alpha })
    await expect(page.locator('html')).toHaveAttribute('data-last-history-body', alphaPath)
    await expect(stationButton(page, 'Станция Бета')).toHaveAttribute('aria-pressed', 'true')
    await expect(stationMarker(page, beta.station_id)).toHaveAttribute('aria-pressed', 'true')
    await expect(airSeries(page).getByRole('cell', { name: '42', exact: true })).toBeVisible()
})

test('only an explicit station choice fits the circle and docking keeps the loaded chart', async ({ page }, testInfo) => {
    const { summary, histories } = airFixture()
    const [first, second] = [[92.91, 56.023], [92.79, 56.025]]
    const unlocated = { ...summary.stations[0], id: '1003', name: 'Станция без координат' }
    summary.stations.push(unlocated)
    summary.counts.unlocated = 3
    for (const [index, location] of [first, second].entries()) {
        const station = summary.stations[index]
        Object.assign(station, { lon: location[0], lat: location[1], crs: 'EPSG:4326', distance_m: index ? 4400 : 3500,
            coordinate_reason: 'A11_OPERATOR_MAP_INTERPRETATION',
            coordinate_provenance: { raw_file: 'raw/air-project9-api.json', source_id: station.id } })
    }
    histories.push({ ...histories[0], station_id: unlocated.id })
    const historyRequests = []
    for (const history of histories) {
        await page.route(`**${historyPath(history.snapshot_version, history.station_id)}`, route => {
            historyRequests.push(history.station_id)
            return route.fulfill({ json: history })
        })
    }
    let airRoute, circle
    await page.route('**/api/v1/place-analysis', route => {
        const request = route.request().postDataJSON()
        const response = analysisWithAir(request, summary)
        circle = response.analysis_bounds
        if (request.blocks[0] === 'air') { airRoute = route; return }
        return route.fulfill({ json: response })
    })
    await page.goto('/')
    await expect.poll(() => page.evaluate(() => !!window.__smokeMapIn('.pa-map')?.isStyleLoaded())).toBe(true)
    await page.evaluate(() => {
        const map = window.__smokeMapIn('.pa-map')
        const original = map.fitBounds.bind(map)
        map.fitBounds = (bounds, options) => {
            const result = original(bounds, options)
            const canvas = map.getCanvas()
            window.lastFit = {
                bounds: bounds.toArray().flat(),
                size: { width: canvas.clientWidth, height: canvas.clientHeight },
            }
            return result
        }
    })
    const fit = () => page.evaluate(() => window.lastFit?.bounds)
    const fittedSize = () => page.evaluate(() => window.lastFit?.size)
    const camera = () => page.evaluate(() => {
        const map = window.__smokeMapIn('.pa-map')
        return [...map.getCenter().toArray(), map.getZoom()]
    })
    const viewport = page.locator('.pa-map')
    const mapHeight = () => viewport.evaluate(element => element.clientHeight)
    await choosePoint(page)
    await expect.poll(() => fit()).toEqual(circle)
    const initialCamera = await camera()
    await expect.poll(() => !!airRoute).toBe(true)
    await airRoute.fulfill({ json: analysisWithAir(airRoute.request().postDataJSON(), summary) })
    await expect(page.locator('.pa-map-station')).toHaveCount(2)
    expect(await camera()).toEqual(initialCamera)
    await openMapLayers(page)
    const toggleStations = page.locator('[data-layer-key="stations"] input[type=checkbox]')
    await toggleStations.uncheck()
    await expect(page.locator('.pa-map-station')).toHaveCount(0)
    await toggleStations.check()
    await expect(page.locator('.pa-map-station')).toHaveCount(2)
    await page.getByRole('button', { name: 'Слои карты', exact: true }).click()
    expect(await camera()).toEqual(initialCamera)

    await airTab(page).click()
    await expect(page.locator('.pa-station small')).toHaveText(['3,5 км по прямой', '4,4 км по прямой', '—Расстояние неизвестно'])
    await expect(page.locator('.pa-station.is-nearest')).toContainText('Ближайшая')
    await page.locator('.pa-station-columns button').first().click()
    await expect(page.locator('.pa-station strong').first()).toHaveText('Станция Бета')
    await expect(page.locator('.pa-station small').last()).toContainText('Расстояние неизвестно')
    await stationButton(page, 'Станция Альфа').focus()
    await expect(stationMarker(page, '1001')).toHaveClass(/is-highlighted/)
    await stationButton(page, 'Станция Альфа').click()
    await expect.poll(() => fit()).toEqual([circle[0], circle[1], first[0], first[1]])
    await expect(page.locator('#pa-panel [data-station-distance]')).toHaveText('· 3,5 км от выбранной точки')
    await expect(airSeries(page)).toBeVisible()
    await chooseStation(page, 'Станция Бета')
    await expect(page.locator('.pa-map-station.is-selected .pa-map-station__name')).toHaveText('Станция Бета · 4,4 км по прямой')
    const secondFit = [second[0], circle[1], circle[2], second[1]]
    await expect.poll(() => fit()).toEqual(secondFit)
    await expect(airSeries(page)).toBeVisible()
    await page.getByRole('button', { name: 'К области анализа' }).press('Enter')
    await expect.poll(() => fit()).toEqual(circle)
    await expect(stationButton(page, 'Станция Бета')).toHaveAttribute('aria-pressed', 'true')
    expect(historyRequests).toEqual(['1001', '1002'])
    await chooseStation(page, 'Станция Бета')
    await expect.poll(() => fit()).toEqual(secondFit)

    const height = await mapHeight()
    if (page.viewportSize().width <= 820) {
        const selectedCamera = await camera()
        await showAnalysisSheet(page, 'full')
        await expect(airSeries(page)).toBeVisible()
        await expect(page.locator('#pa-panel [data-station-distance]')).toHaveText('· 4,4 км от выбранной точки')
        expect(await mapHeight()).toBe(height)
        expect(await camera()).toEqual(selectedCamera)
        expect(historyRequests).toEqual(['1001', '1002'])
        await chooseStation(page, 'Станция без координат')
        await expect(airSeries(page)).toBeVisible()
        expect(await camera()).toEqual(selectedCamera)
        expect(historyRequests).toEqual(['1001', '1002', '1003'])
        return
    }
    await page.getByRole('button', { name: 'Открыть график внизу' }).click()
    const dock = page.locator('#pa-air-dock')
    await expect(dock.locator('.pa-history')).toBeVisible()
    await expect(dock.locator('[data-station-distance]')).toHaveText('· 4,4 км от выбранной точки')
    const plot = dock.locator('.pa-chart__plot')
    await expect(plot).toBeInViewport({ ratio: 0.99 })
    expect(await dock.evaluate(element => {
        const header = element.querySelector('.pa-station-detail__header').getBoundingClientRect()
        const scrollArea = element.querySelector('.pa-station-detail__body').getBoundingClientRect()
        return header.bottom <= scrollArea.top
    })).toBe(true)
    await dock.locator('.pa-chart__bin').nth(1).hover({ position: { x: 5, y: 12 } })
    await expect(dock.locator('.pa-chart__reading strong')).toHaveText('42 мкг/м³')
    const bars = dock.locator('.pa-chart__bars')
    const plotBounds = await bars.boundingBox()
    for (const [x, y] of [[plotBounds.x + 3, plotBounds.y + 3], [
        plotBounds.x + plotBounds.width - 3, plotBounds.y + plotBounds.height - 3,
    ]]) {
        await page.mouse.move(x, y)
        const reading = dock.locator('.pa-chart__reading')
        await expect(reading).toBeVisible()
        const tip = await reading.boundingBox()
        expect(tip.x).toBeGreaterThanOrEqual(plotBounds.x - 1)
        expect(tip.y).toBeGreaterThanOrEqual(plotBounds.y - 1)
        expect(tip.x + tip.width).toBeLessThanOrEqual(plotBounds.x + plotBounds.width + 1)
        expect(tip.y + tip.height).toBeLessThanOrEqual(plotBounds.y + plotBounds.height + 1)
        expect(Math.min(Math.abs(tip.x - x), Math.abs(tip.x + tip.width - x))).toBeLessThan(11)
        expect(Math.min(Math.abs(tip.y - y), Math.abs(tip.y + tip.height - y))).toBeLessThan(11)
    }
    await expect(page.locator('#pa-panel .pa-history')).toHaveCount(0)
    await expect(stationButton(page, 'Станция Бета')).toHaveAttribute('aria-pressed', 'true')
    await expect(page.getByRole('button', { name: 'Вернуть в боковую панель' })).toBeFocused()
    expect(historyRequests).toEqual(['1001', '1002'])
    const dockDivider = page.getByRole('separator', { name: 'Высота панели графика' })
    const initialDockHeight = Number(await dockDivider.getAttribute('aria-valuenow'))
    const initialPlotHeight = await plot.evaluate(element => element.clientHeight)
    await dockDivider.press('ArrowDown')
    await expect(dockDivider).toHaveAttribute('aria-valuenow', String(initialDockHeight - 16))
    await expect.poll(() => plot.evaluate(element => element.clientHeight)).toBeLessThan(initialPlotHeight)
    await dockDivider.press('Home')
    await expect(dockDivider).toHaveAttribute('aria-valuenow', await dockDivider.getAttribute('aria-valuemin'))
    await dockDivider.press('End')
    await expect(dockDivider).toHaveAttribute('aria-valuenow', await dockDivider.getAttribute('aria-valuemax'))
    const dockMax = Number(await dockDivider.getAttribute('aria-valuenow'))
    const dockMin = Number(await dockDivider.getAttribute('aria-valuemin'))
    const dragTarget = Math.max(dockMin, Math.min(initialDockHeight, dockMax - 32))
    await dockDivider.scrollIntoViewIfNeeded()
    const dockHandle = await dockDivider.boundingBox()
    const startX = dockHandle.x + dockHandle.width / 2
    const startY = dockHandle.y + dockHandle.height / 2
    await page.mouse.move(startX, startY)
    await page.mouse.down()
    const direction = testInfo.project.name.includes('desktop') ? 1 : -1
    await page.mouse.move(startX, startY + (dockMax - dragTarget) * direction, { steps: 4 })
    await page.mouse.up()
    await expect(dockDivider).toHaveAttribute('aria-valuenow', String(dragTarget))
    const divider = page.getByRole('separator', { name: 'Ширина панели анализа' })
    if (testInfo.project.name.includes('desktop')) {
        await expect.poll(mapHeight).toBeLessThan(height)
        const initialWidth = Number(await divider.getAttribute('aria-valuenow'))
        await divider.press('ArrowRight')
        await expect(divider).toHaveAttribute('aria-valuenow', String(initialWidth + 16))
        await divider.press('Home')
        await expect(divider).toHaveAttribute('aria-valuenow', '320')
        const box = await divider.boundingBox()
        await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
        await page.mouse.down()
        await page.mouse.move(box.x + box.width / 2 + 90, box.y + box.height / 2, { steps: 4 })
        await page.mouse.up()
        await expect(divider).toHaveAttribute('aria-valuenow', '410')
    } else {
        await expect(divider).toHaveCount(0)
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    }
    await expect.poll(() => fit()).toEqual(secondFit)
    const contextFits = () => page.evaluate(([bounds, station]) => {
        const map = window.__smokeMapIn('.pa-map')
        const canvas = map.getCanvas().getBoundingClientRect()
        const layers = document.querySelector('.pa-layers').getBoundingClientRect()
        const [west, south, east, north] = bounds
        return [[west, south], [east, north], station].every(point => {
            const p = map.project(point)
            const x = canvas.left + p.x, y = canvas.top + p.y
            return p.x >= 12 && p.x <= canvas.width - 12 && p.y >= 12 && p.y <= canvas.height - 12
                && (x < layers.left || x > layers.right || y < layers.top || y > layers.bottom)
        })
    }, [circle, second])
    await expect.poll(contextFits).toBe(true)
    await page.getByRole('button', { name: 'Вернуть в боковую панель' }).click()
    await expect(page.locator('#pa-panel .pa-history')).toBeVisible()
    await expect(dock).toBeHidden()
    await expect(page.getByRole('button', { name: 'Открыть график внизу' })).toBeFocused()
    expect(historyRequests).toEqual(['1001', '1002'])

    await expect.poll(mapHeight).toBe(height)
    const restoredWidth = await viewport.evaluate(element => element.clientWidth)
    // The container can reach its final size before ResizeObserver resizes and refits the map.
    await expect.poll(fittedSize).toEqual({ width: restoredWidth, height })
    expect(await fit()).toEqual(secondFit)
    await expect.poll(contextFits).toBe(true)
    const selectedCamera = await camera()
    await chooseStation(page, 'Станция без координат')
    await expect(airSeries(page)).toBeVisible()
    expect(await camera()).toEqual(selectedCamera)
    expect(historyRequests).toEqual(['1001', '1002', '1003'])
})

test('late old version cannot replace history after a summary refresh', async ({ page }) => {
    const old = airFixture(), next = airFixture('a'.repeat(64), 18)
    const alphaPath = historyPath(old.summary.snapshot_version, '1001')
    let delayed, current = old
    await ignoreHistoryAbort(page)
    await page.route(`**${alphaPath}`, route => { delayed = route })
    await page.route(`**${historyPath(next.summary.snapshot_version, '1001')}`, route => route.fulfill({ json: next.histories[0] }))
    await page.route('**/api/v1/place-analysis', route => route.fulfill({ json: analysisWithAir(route.request().postDataJSON(), current.summary) }))
    await openPointAir(page)
    await stationButton(page, 'Станция Альфа').click()
    await expect.poll(() => !!delayed).toBe(true)
    current = next
    await page.locator('#pa-load-air').click()
    await expect(airSeries(page)).toBeVisible()
    await hourlyValues(page).click()
    await expect(airSeries(page).getByRole('cell', { name: '18', exact: true })).toBeVisible()
    await delayed.fulfill({ json: old.histories[0] })
    await expect(page.locator('html')).toHaveAttribute('data-last-history-body', alphaPath)
    await expect(airSeries(page).getByRole('cell', { name: '18', exact: true })).toBeVisible()
})

test('409 refreshes only the summary and a history failure retries only the GET', async ({ page }) => {
    const old = airFixture(), next = airFixture('a'.repeat(64), 18)
    const calls = []
    let current = old, newHistoryCalls = 0
    await page.route(`**${historyPath(old.summary.snapshot_version, '1001')}`, route => route.fulfill({
        status: 409, json: { code: 'AIR_SNAPSHOT_CHANGED' },
    }))
    await page.route(`**${historyPath(next.summary.snapshot_version, '1001')}`, route => ++newHistoryCalls === 1
        ? route.fulfill({ status: 503, json: { code: 'AIR_SOURCE_UNAVAILABLE' } })
        : route.fulfill({ json: next.histories[0] }))
    await page.route('**/api/v1/place-analysis', route => {
        const request = route.request().postDataJSON()
        calls.push(request.blocks[0])
        return route.fulfill({ json: analysisWithAir(request, current.summary) })
    })
    await openPointAir(page)
    await page.getByRole('tab', { name: 'Растительность (NDVI)', exact: true }).click()
    await page.getByLabel('Дата снимка', { exact: true }).selectOption('2024-05-07')
    await expect(page.locator('[data-satellite-coverage]')).toBeVisible()
    await airTab(page).click()
    current = next
    await stationButton(page, 'Станция Альфа').click()
    const retry = stationButton(page, 'Повторить загрузку истории')
    await expect(retry).toBeVisible()
    expect(calls).toHaveLength(6)
    expect(calls[5]).toBe('air')
    await retry.click()
    await expect(airSeries(page)).toBeVisible()
    expect(newHistoryCalls).toBe(2)
    expect(calls).toHaveLength(6)
    await page.getByRole('tab', { name: 'Обзор', exact: true }).click()
    await expect(card(page, 'poi').getByRole('status')).toHaveText('Готово')
    await expect(card(page, 'satellite').getByRole('status')).toHaveText('Наблюдение готово')
})

test('a second 409 keeps the chosen range and dock until a manual summary refresh', async ({ page, viewport }) => {
    const releases = [airFixture(), airFixture('b'.repeat(64)), airFixture('c'.repeat(64))]
    let summaries = 0
    await page.route('**/api/v1/place-analysis', route => {
        const input = route.request().postDataJSON()
        if (input.blocks[0] === 'air') summaries++
        return route.fulfill({ json: analysisWithAir(input, releases[Math.min(summaries, 3) - 1]?.summary) })
    })
    for (const [index, release] of releases.entries()) {
        const version = release.summary.snapshot_version
        await page.route(`**${historyPath(version, '1002')}`, route => route.fulfill(index < 2
            ? { status: 409, json: { code: 'AIR_SNAPSHOT_CHANGED' } }
            : { json: release.histories[1] }))
    }
    await page.route(`**${historyPath(releases[0].summary.snapshot_version, '1001')}`,
        route => route.fulfill({ json: releases[0].histories[0] }))
    await openPointAir(page)
    await stationButton(page, 'Станция Альфа').click()
    await airRange(page).selectOption('archive')
    if (viewport.width > 820) await page.locator('#pa-air-dock-toggle').click()
    await chooseStation(page, 'Станция Бета')
    const panel = page.locator(viewport.width > 820 ? '#pa-air-dock' : '#pa-panel-air')
    await expect(panel.locator('.pa-air-status')).toContainText('Нажмите «Обновить»')
    await expect(airSeries(page)).toHaveCount(0)
    expect(summaries).toBe(2)
    await page.locator('#pa-load-air').click()
    await expect(airRange(page)).toHaveValue('archive')
    await expect(panel.locator('.pa-air-latest strong')).toHaveText('42 мкг/м³')
    expect(summaries).toBe(3)
})

test.describe('one hour for all stations', () => {
    test.use({ hasTouch: true })

    test('mouse, keyboard and touch share one hour and keep the map and analysis state', async ({ page }, testInfo) => {
        if (testInfo.project.name === 'phone-320') await page.setViewportSize({ width: 320, height: 500 })
        const old = airFixture(airSnapshot.snapshot_version, 0, [[0, 91, undefined, 12], [undefined, 42, null, undefined], [7, 8, 9, 10]])
        const next = airFixture('a'.repeat(64), 18, [[18, 13, 14, 88], [8, 42, null, 23], [7, 8, 9, 11]])
        let current = old, delayed, newHourAttempts = 0
        const analysisCalls = [], hourCalls = []
        for (const fixture of [old, next]) {
            fixture.summary.stations[2].name = 'Станция без координат'
            for (const [index, station] of fixture.summary.stations.slice(0, 2).entries()) {
                Object.assign(station, { lon: 92.90 + index * 0.007, lat: 56.024, crs: 'EPSG:4326',
                    coordinate_reason: 'A11_OPERATOR_MAP_INTERPRETATION',
                    coordinate_provenance: { raw_file: 'raw/air-project9-api.json', source_id: station.id } })
            }
            for (const history of fixture.histories) {
                await page.route(`**${historyPath(history.snapshot_version, history.station_id)}`, route => route.fulfill({ json: history }))
            }
        }
        const hourPayload = (fixture, index) => {
            const { stations, counts, missing_selected_ids, ...metadata } = fixture.summary
            return { ...metadata, observed_at_raw: hour(index), source,
                rows: fixture.histories.map(history => ({ ...history.rows[index], station_id: history.station_id })) }
        }
        await ignoreHistoryAbort(page)
        await page.route('**/api/v1/air/snapshots/*/hour?*', route => {
            const url = new URL(route.request().url())
            const version = url.pathname.split('/')[5]
            const index = [0, 1, 2, 3].find(i => hour(i) === url.searchParams.get('observed_at_raw'))
            hourCalls.push([version, index])
            if (version === old.summary.snapshot_version && index === 1) { delayed = route; return }
            if (version === old.summary.snapshot_version && index === 3) {
                return route.fulfill({ status: 409, json: { code: 'AIR_SNAPSHOT_CHANGED' } })
            }
            if (version === next.summary.snapshot_version && index === 0 && ++newHourAttempts === 1) {
                return route.fulfill({ status: 503, json: { code: 'AIR_SOURCE_UNAVAILABLE' } })
            }
            return route.fulfill({ json: hourPayload(version === old.summary.snapshot_version ? old : next, index) })
        })
        await page.route('**/api/v1/place-analysis', route => {
            const request = route.request().postDataJSON()
            analysisCalls.push(request)
            return route.fulfill({ json: analysisWithAir(request, current.summary) })
        })
        await page.route('**/api/v1/satellite/**/*.png', route => route.abort())

        await openPointAir(page)
        await page.getByRole('tab', { name: 'Растительность (NDVI)', exact: true }).click()
        await page.getByLabel('Дата снимка', { exact: true }).selectOption('2024-05-07')
        await expect(page.locator('[data-satellite-coverage]')).toBeVisible()
        await airTab(page).click()
        await showSatelliteInLayers(page)
        await stationButton(page, 'Станция Альфа').click()
        await expect(airSeries(page)).toBeVisible()
        const hourButtons = page.getByRole('group', { name: 'Выбор часа PM2,5' }).getByRole('button')
        const legend = page.getByRole('region', { name: 'Выбранный час PM2,5' })
        const selectedReading = name => stationButton(page, name).locator('.pa-station__hour')
        const markerReading = id => stationMarker(page, id).locator('.pa-map-station__hour')
        const camera = () => page.evaluate(() => {
            const map = window.__smokeMapIn('.pa-map')
            return [...map.getCenter().toArray(), map.getZoom(), ...map.getBounds().toArray().flat()]
                .map(value => Number(value.toFixed(8)))
        })
        await expect(page.locator('.pa-map-station')).toHaveCount(2)
        await page.evaluate(() => {
            const map = window.__smokeMapIn('.pa-map')
            map.setZoom(map.getZoom() - 0.35)
            map.panBy([36, 20], { duration: 0 })
        })
        const originalCamera = await camera()
        const initialAnalysisCalls = analysisCalls.length
        const radius = await page.locator('#pa-radius-number').inputValue()

        await hourButtons.nth(0).hover()
        await expect(page.locator('.pa-chart__reading')).toBeVisible()
        expect(hourCalls).toHaveLength(0)
        await hourButtons.nth(0).click()
        await expect(legend.locator('time')).toHaveText('9 августа 2026 · 00:00')
        await expect(markerReading('1001')).toHaveText('0')
        await expect(stationMarker(page, '1001')).toHaveAttribute('data-pm-band', 'good')
        await expect(stationMarker(page, '1001')).toHaveAccessibleName(/PM2,5 · 0 мкг\/м³/)
        await expect(markerReading('1002')).toHaveText('—')
        await expect(legend).not.toContainText(/часовой пояс неизвестен|∅ пустое значение/)
        await stationButton(page, 'Сменить станцию').click()
        await expect(selectedReading('Станция без координат')).toHaveText('7 мкг/м³')
        await expect(stationMarker(page, '1003')).toHaveCount(0)
        const rasterAlert = page.locator('.pa-map-alert')
        await expect(rasterAlert).toBeVisible()
        await expect(page.locator('.pa-map-shell .pa-air-hour-panel')).toHaveCount(0)
        await expect(legend).toBeVisible()

        await hourButtons.nth(0).press('ArrowRight')
        await expect(hourButtons.nth(1)).toBeFocused()
        await hourButtons.nth(1).press('Enter')
        await expect.poll(() => !!delayed).toBe(true)
        await expect(legend.getByRole('status')).toHaveText('Загрузка значений за час…')
        await expect(markerReading('1001')).toBeHidden()

        await hourButtons.nth(2).tap()
        await expect(hourButtons.nth(2)).toHaveAttribute('aria-pressed', 'true')
        await expect(legend.locator('time')).toHaveText('9 августа 2026 · 02:00')
        await expect(markerReading('1001')).toHaveText('—')
        await expect(stationMarker(page, '1001')).toHaveAttribute('data-pm-band', 'unknown')
        await expect(stationMarker(page, '1001')).toHaveCSS('background-color', 'rgb(203, 209, 214)')
        await expect(stationButton(page, 'Станция Альфа').locator('.pa-station-dot')).toHaveCSS('background-color', 'rgb(203, 209, 214)')
        await expect(markerReading('1002')).toHaveText('∅')
        await expect(selectedReading('Станция Альфа')).toHaveText('Нет данных')
        await expect(selectedReading('Станция Бета')).toHaveText('Нет данных')
        expect(analysisCalls).toHaveLength(initialAnalysisCalls)
        expect(await camera()).toEqual(originalCamera)

        current = next
        await hourButtons.nth(3).click()
        await expect(legend.locator('time')).toHaveText('9 августа 2026 · 03:00')
        await expect(markerReading('1001')).toHaveText('88')
        await expect(stationMarker(page, '1001')).toHaveAttribute('data-pm-band', 'poor')
        const path = new URL(delayed.request().url())
        await delayed.fulfill({ json: hourPayload(old, 1) })
        await expect(page.locator('html')).toHaveAttribute('data-last-history-body', path.pathname + path.search)
        await expect(markerReading('1001')).toHaveText('88')

        await hourButtons.nth(0).click()
        await expect(legend.getByRole('status')).toHaveText('Не удалось загрузить значения за час.')
        await expect(markerReading('1001')).toBeHidden()
        await legend.getByRole('button', { name: 'Повторить', exact: true }).click()
        await expect(markerReading('1001')).toHaveText('18')
        expect(hourCalls).toEqual([[old.summary.snapshot_version, 0], [old.summary.snapshot_version, 1],
            [old.summary.snapshot_version, 2], [old.summary.snapshot_version, 3], [next.summary.snapshot_version, 3],
            [next.summary.snapshot_version, 0], [next.summary.snapshot_version, 0]])
        expect(analysisCalls).toHaveLength(initialAnalysisCalls + 1)
        expect(analysisCalls.at(-1).blocks).toEqual(['air'])
        expect(analysisCalls.at(-1).place).toEqual(analysisCalls[0].place)
        expect(await page.locator('#pa-radius-number').inputValue()).toBe(radius)
        expect(await camera()).toEqual(originalCamera)

        await legend.getByRole('button', { name: 'Снять выбор часа' }).click()
        await expect(legend).toHaveCount(0)
        await expect(page.getByRole('region', { name: 'Показания станций' })).toBeFocused()
        await expect(markerReading('1001')).toBeHidden()
        await page.getByRole('tab', { name: 'Растительность (NDVI)', exact: true }).click()
        await expect(page.getByLabel('Дата снимка', { exact: true })).toHaveValue('2024-05-07')
        await expect(page.locator('[data-satellite-coverage]')).toBeVisible()
        await page.getByRole('tab', { name: 'Обзор', exact: true }).click()
        await expect(card(page, 'poi').getByRole('status')).toHaveText('Готово')
    })
})

test('station markers default to the last numeric hour and restore it after a manual choice', async ({ page }, testInfo) => {
    if (testInfo.project.name === 'phone-320') await page.setViewportSize({ width: 320, height: 500 })
    const observed = airFixture(airSnapshot.snapshot_version, 0, [[18.6, 0, null], [7, undefined, null], [null, null, null]])
    const empty = airFixture('a'.repeat(64), 0, [[null, null, null], [null, null, null], [null, null, null]])
    for (const fixture of [observed, empty]) {
        fixture.summary.stations[2].name = 'Станция Гамма'
        for (const [index, station] of fixture.summary.stations.entries()) {
            Object.assign(station, { lon: 92.90 + index * 0.007, lat: 56.024, crs: 'EPSG:4326',
                coordinate_reason: 'A11_OPERATOR_MAP_INTERPRETATION',
                coordinate_provenance: { raw_file: 'raw/air-project9-api.json', source_id: station.id } })
        }
    }
    observed.summary.last_numeric_observed_at_raw = hour(1)
    empty.summary.last_numeric_observed_at_raw = null
    let current = observed, historyCalls = 0, summaryUnavailable = false
    const hourCalls = []
    await page.route('**/api/v1/place-analysis', route => {
        const input = route.request().postDataJSON()
        if (summaryUnavailable && input.blocks.includes('air')) {
            return route.fulfill({ status: 503, json: { code: 'SERVICE_UNAVAILABLE' } })
        }
        return route.fulfill({ json: analysisWithAir(input, current.summary) })
    })
    await page.route(`**${historyPath(observed.summary.snapshot_version, '1001')}`, route => {
        historyCalls++
        return route.fulfill({ json: observed.histories[0] })
    })
    await page.route(`**${historyPath(empty.summary.snapshot_version, '1001')}`, route => route.fulfill({ json: empty.histories[0] }))
    await page.route('**/api/v1/air/snapshots/*/hour?*', route => {
        const url = new URL(route.request().url())
        const version = url.pathname.split('/').at(-2)
        const selected = url.searchParams.get('observed_at_raw')
        hourCalls.push([version, selected])
        expect(version).toBe(observed.summary.snapshot_version)
        const { station_id, rows, ...metadata } = observed.histories[0]
        return route.fulfill({ json: { ...metadata, observed_at_raw: selected,
            rows: observed.histories.map(history => ({
                ...history.rows.find(row => row.observed_at_raw === selected), station_id: history.station_id,
            })),
        } })
    })

    await page.goto('/')
    await choosePoint(page)
    await expect(page.locator('.pa-map-shell time')).toHaveCount(0)
    const marker = stationMarker(page, '1001')
    await expect(marker.locator('.pa-map-station__icon')).toBeVisible()
    await expect(marker.locator('.pa-map-station__hour')).toHaveText('0')
    await expect(marker).toHaveAccessibleName(/PM2,5 · 0 мкг\/м³/)
    await expect(stationMarker(page, '1002')).toHaveText('—')
    await expect(stationMarker(page, '1003')).toHaveText('∅')
    expect(historyCalls).toBe(0)

    await airTab(page).click()
    const readings = page.getByRole('region', { name: 'Показания станций' })
    await expect(readings.locator('time')).toHaveText('9 августа 2026 · 01:00')
    await expect(readings.locator('strong')).toHaveText('PM2,5 на карте')
    await expect(readings).not.toContainText('Актуальность неизвестна.')
    const layersToggle = page.getByRole('button', { name: 'Слои карты', exact: true })
    await layersToggle.click()
    await page.getByRole('button', { name: 'Условные обозначения' }).click()
    const legend = page.getByRole('region', { name: 'Легенда станций воздуха' })
    await expect(legend).toContainText('PM2,5 · мкг/м³')
    await expect(legend.locator('.pa-air-key__labels')).toHaveText(await page.locator('.pa-station-scale .pa-air-key__labels').textContent())
    await layersToggle.click()

    await expect(stationButton(page, 'Станция Альфа').locator('.pa-station__hour')).toHaveText('0 мкг/м³')
    await expect(stationButton(page, 'Станция Бета').locator('.pa-station__hour')).toHaveText('Нет данных')
    await expect(stationButton(page, 'Станция Гамма').locator('.pa-station__hour')).toHaveText('Нет данных')
    const byReading = page.locator('.pa-station-columns button').last()
    await byReading.click()
    await expect(byReading).toHaveAccessibleName('PM2,5, по убыванию')
    await expect(page.locator('.pa-station strong').first()).toHaveText('Станция Альфа')
    await byReading.click()
    await expect(byReading).toHaveAccessibleName('PM2,5, по возрастанию')
    await expect(page.locator('.pa-station strong').first()).toHaveText('Станция Альфа')
    const alphaReading = stationButton(page, 'Станция Альфа').locator('.pa-station__hour')
    const betaReading = stationButton(page, 'Станция Бета').locator('.pa-station__hour')
    const [alphaBox, betaBox, timeBox] = await Promise.all([alphaReading.boundingBox(), betaReading.boundingBox(), readings.boundingBox()])
    expect(alphaBox.x + alphaBox.width).toBeCloseTo(betaBox.x + betaBox.width, 0)
    expect(timeBox.y + timeBox.height).toBeLessThan(alphaBox.y)
    await alphaReading.click()
    await expect(airSeries(page)).toBeVisible()
    await expect(readings.locator('time')).toHaveText('9 августа 2026 · 01:00')
    const hours = page.getByRole('group', { name: 'Выбор часа PM2,5' }).getByRole('button')
    await expect(hours.nth(1)).toHaveAttribute('aria-pressed', 'true')
    await hours.first().click()
    const manual = page.getByRole('region', { name: 'Выбранный час PM2,5' })
    await expect(manual.locator('time')).toHaveText('9 августа 2026 · 00:00')
    await expect(marker.locator('.pa-map-station__hour')).toHaveText('18,6')
    await expect(marker.locator('.pa-map-station__name')).toHaveText('Станция Альфа · Расстояние неизвестно')
    await expect(manual.locator('strong')).toHaveText('Архив PM2,5 на карте')
    const hourLabel = marker.locator('.pa-map-station__hour')
    for (const scheme of ['light', 'dark']) {
        await setSystemColorScheme(page, scheme)
        await expect(hourLabel).toHaveCSS('font-size', '15px')
        await expectReadableText(hourLabel, { minSize: 14 })
    }
    await manual.getByRole('button', { name: 'Вернуться к последнему часу' }).click()
    await expect(readings.locator('time')).toHaveText('9 августа 2026 · 01:00')
    await expect(marker.locator('.pa-map-station__hour')).toHaveText('0')
    expect(hourCalls).toEqual([1, 0, 1].map(index => [observed.summary.snapshot_version, hour(index)]))

    summaryUnavailable = true
    await stationButton(page, 'Обновить').click()
    await expect(page.getByText('Показаны данные предыдущей загрузки. Они могли устареть.')).toBeVisible()
    await expect(readings.locator('time')).toHaveText('9 августа 2026 · 01:00')
    await expect(marker.locator('.pa-map-station__hour')).toHaveText('0')

    summaryUnavailable = false
    current = empty
    await stationButton(page, 'Повторить загрузку воздуха').click()
    await expect(readings.getByRole('status')).toHaveText('В выпуске нет числовых наблюдений.')
    await expect(readings.locator('time')).toHaveCount(0)
    await expect(marker.locator('.pa-map-station__hour')).toBeHidden()
    await expect(marker.locator('.pa-map-station__icon')).toBeVisible()
    expect(hourCalls).toHaveLength(3)
})

test('station history compares both particle concentrations on one hourly scale', async ({ page }, testInfo) => {
    if (testInfo.project.name === 'phone-320') await page.setViewportSize({ width: 320, height: 500 })
    const { summary, histories: [history] } = airFixture()
    const pm10 = [30, null, null, 0]
    history.pm10_rows = history.rows.map((row, index) => ({
        ...row, value: pm10[index], missing_reason: pm10[index] === null ? row.missing_reason : null,
    }))
    await page.route(`**${historyPath(history.snapshot_version, history.station_id)}`, route => route.fulfill({ json: history }))
    await page.route('**/api/v1/place-analysis', route =>
        route.fulfill({ json: analysisWithAir(route.request().postDataJSON(), summary) }))
    await page.route('**/api/v1/air/snapshots/*/hour?*', route => {
        const selected = new URL(route.request().url()).searchParams.get('observed_at_raw')
        const { station_id, rows, pm10_rows, ...metadata } = history
        return route.fulfill({ json: { ...metadata, observed_at_raw: selected, rows: [
            { ...rows.find(row => row.observed_at_raw === selected), station_id },
            { ...rows.find(row => row.observed_at_raw === selected), station_id: '1002', value: null,
                row_present: false, missing_reason: 'SOURCE_ROW_MISSING', qc_reason: 'SOURCE_ROW_MISSING' },
        ] } })
    })
    await openPointAir(page)
    await stationButton(page, 'Станция Альфа').click()
    const metrics = page.getByRole('group', { name: 'Показатель графика' })
    await metrics.getByRole('button', { name: 'PM10', exact: true }).click()
    await expect(page.getByRole('heading', { name: 'История PM10' })).toBeVisible()
    await expect(page.getByRole('group', { name: 'Выбор часа PM10' }).getByRole('button').first()).toHaveAccessibleName(/30 мкг/)
    await metrics.getByRole('button', { name: 'Вместе' }).click()
    const compare = page.getByRole('group', { name: 'Выбор часа PM2,5 и PM10' })
    await expect(page.locator('.pa-air-coverage')).toHaveText('Доступно 4 из 48 ч · PM2,5 2 пропуска · PM10 2 пропуска')
    await expect(compare.getByRole('button').first()).toHaveAccessibleName(/PM2,5 ·? ?0 мкг.*PM10.*30 мкг/)
    await expect(compare.getByRole('button').first().locator('.pa-air-dot:visible')).toHaveCount(2)
    await expect(compare.getByRole('button').first().locator('.pa-air-dot.is-pm10')).toHaveCSS('height', /.+px/)
    for (const colorScheme of ['light', 'dark']) {
        await setSystemColorScheme(page, colorScheme)
        for (const label of ['.pa-air-meta .pa-note', '.pa-air-coverage', '.pa-air-series-key span', '.pa-chart__unit', '.pa-chart__labels span']) {
            await expectReadableText(page.locator(label).first())
        }
    }
    await expect(page.locator('.pa-chart__scale').getByText('30', { exact: true })).toHaveCount(1)
    await expect(compare.getByRole('button').nth(2)).toHaveAccessibleName(/Пропущен час.*Пропущен час/)
    await compare.getByRole('button').first().click()
    const mapHour = page.getByRole('region', { name: 'Выбранный час PM2,5' }).locator('time')
    await expect(mapHour).toHaveText('9 августа 2026 · 00:00')
    if (page.viewportSize().width <= 820) {
        const picker = page.getByRole('group', { name: 'Почасовые показания станции' })
        const reading = picker.getByRole('status')
        const previous = picker.getByRole('button', { name: 'Предыдущий час' })
        const next = picker.getByRole('button', { name: 'Следующий час' })
        const [pickerBox, plotBox, previousBox, nextBox] = await Promise.all(
            [picker, page.locator('.pa-chart__series'), previous, next].map(locator => locator.boundingBox()),
        )
        expect(pickerBox.y + pickerBox.height).toBeLessThanOrEqual(plotBox.y)
        expect(previousBox.height).toBeGreaterThanOrEqual(44)
        expect(nextBox.height).toBeGreaterThanOrEqual(44)
        await expect(previous).toBeDisabled()
        await expect(reading).toContainText('PM2,5 0 мкг/м³')
        await expect(reading).toContainText('PM10 30 мкг/м³')
        await next.click()
        await expect(reading.locator('time')).toHaveText('9 августа 2026 · 01:00')
        await expect(reading).toContainText('Пустое значение')
        await expect(mapHour).toHaveText('9 августа 2026 · 01:00')
        await next.press('Enter')
        await expect(reading).toContainText('Пропущен час')
        await next.press('Enter')
        await expect(reading.locator('time')).toHaveText('9 августа 2026 · 03:00')
        await expect(next).toBeDisabled()
        await expect(next).toBeFocused()
        await previous.press('Enter')
        await expect(reading.locator('time')).toHaveText('9 августа 2026 · 02:00')
        await expect(compare.getByRole('button').nth(2)).toHaveAttribute('aria-pressed', 'true')

        await picker.getByRole('button', { name: 'К таблице значений' }).click()
        await expect(hourlyValues(page)).toBeFocused()
        await expect(airSeries(page).getByRole('row', { name: /30/ }).first()).toBeVisible()
    }
    await metrics.getByRole('button', { name: 'PM2,5', exact: true }).click()
    await expect(airSeries(page)).toBeVisible()
})

test('archive ranges preserve station history across panels and count numeric hours', async ({ page }, testInfo) => {
    const readings = Array(72).fill(12)
    readings.splice(69, 3, 0, null, undefined)
    const empty = Array(72).fill(undefined)
    empty[70] = null
    const { summary, histories } = airFixture(airSnapshot.snapshot_version, 0, [readings, empty])
    const historyRequests = []
    for (const history of histories) {
        await page.route(`**${historyPath(history.snapshot_version, history.station_id)}`, route => {
            historyRequests.push(history.station_id)
            return route.fulfill({ json: history })
        })
    }
    await page.route('**/api/v1/place-analysis', route => route.fulfill({ json: analysisWithAir(route.request().postDataJSON(), summary) }))

    await openPointAir(page)
    const alpha = stationButton(page, 'Станция Альфа')
    await alpha.click()
    const side = page.locator('#pa-panel-air')
    const range = airRange(page)
    const bins = page.locator('.pa-chart__bin')
    const latest = page.locator('.pa-air-latest')
    await expect(side.locator('.pa-air-latest strong')).toHaveText('0 мкг/м³')
    await expect(side.locator('.pa-air-hour-panel [role=status]')).toHaveText('Общий час не указан.')
    await expect(latest.locator('time')).toHaveAttribute('datetime', hour(69).replace(' ', 'T'))
    await expect(page.getByText('Архив: 09.08 — 11.08.2026', { exact: true })).toBeVisible()
    await expect(range).toHaveValue('recent')
    await expect(airSeries(page).getByText('10.08, 00:00 — 11.08, 23:00', { exact: true })).toBeVisible()
    await expect(airSeries(page).getByText('2 пропуска')).toBeVisible()
    await expect(bins).toHaveCount(48)
    await expect(bins.nth(46)).toHaveAttribute('data-missing-reason', 'SOURCE_VALUE_NULL_OR_ABSENT')
    await expect(bins.nth(47)).toHaveAttribute('data-missing-reason', 'SOURCE_ROW_MISSING')
    await hourlyValues(page).click()
    await expect(airSeries(page).getByRole('row')).toHaveCount(49)

    await range.selectOption({ label: 'До 7 дней' })
    await expect(airSeries(page).getByText('Доступно 72 из 168 ч · 2 пропуска')).toBeVisible()
    await expect(bins).toHaveCount(72)
    await expect(airSeries(page).getByRole('row')).toHaveCount(73)
    await hourlyValues(page).click()
    const mobile = page.viewportSize().width <= 820
    if (mobile) await showAnalysisSheet(page, 'full')
    else await page.getByRole('button', { name: 'Открыть график внизу' }).click()
    const dock = mobile ? side : page.locator('#pa-air-dock')
    if (testInfo.project.name === 'short-desktop') {
        await page.setViewportSize({ width: 2280, height: 900 })
        await expect.poll(() => dock.evaluate(element => {
            const header = element.querySelector('.pa-station-detail__header').getBoundingClientRect()
            const body = element.querySelector('.pa-station-detail__body')
            const overview = element.querySelector('.pa-history__overview')
            const chart = element.querySelector('.pa-chart').getBoundingClientRect()
            const plot = element.querySelector('.pa-chart__series').getBoundingClientRect()
            const labels = element.querySelector('.pa-chart__labels').getBoundingClientRect()
            const summary = element.querySelector('.pa-air-latest').getBoundingClientRect()
            const metadata = element.querySelector('.pa-air-meta').getBoundingClientRect()
            const panel = element.getBoundingClientRect()
            const { paddingLeft, paddingRight } = getComputedStyle(element)
            const expectedChartWidth = overview.offsetWidth - 224 - parseFloat(getComputedStyle(overview).columnGap)

            return Math.abs(header.left - panel.left - parseFloat(paddingLeft)) < 1
                && Math.abs(panel.right - header.right - parseFloat(paddingRight)) < 1
                && Math.abs(chart.width - expectedChartWidth) < 1
                && summary.left > chart.right && metadata.top >= chart.bottom
                && plot.height >= 180 && labels.bottom <= body.getBoundingClientRect().bottom
        })).toBe(true)
        await expect(dock.locator('.pa-chart__tick').first()).toBeVisible()
    }
    await expect(dock.locator('.pa-air-latest strong')).toHaveText('0 мкг/м³')
    await expect(range).toHaveValue('archive')
    if (mobile) await bins.first().click()
    await range.selectOption({ label: '48 часов' })
    await expect(bins).toHaveCount(48)
    if (mobile) {
        const picker = dock.getByRole('group', { name: 'Почасовые показания станции' })
        await expect(picker.getByRole('status')).toHaveText('Выбранный час вне периода графика')
        await expect(picker.getByRole('button', { name: 'Предыдущий час' })).toBeDisabled()
        await picker.getByRole('button', { name: 'Следующий час' }).click()
        await expect(picker.getByRole('status').locator('time')).toHaveText('10 августа 2026 · 00:00')
        await expect(bins.first()).toHaveAttribute('aria-pressed', 'true')
    }
    await expect(alpha).toHaveAttribute('aria-pressed', 'true')
    for (const panel of mobile ? [side] : [dock, side]) {
        if (!mobile && panel === side) await page.getByRole('button', { name: 'Вернуть в боковую панель' }).click()
        const coverage = panel.getByText('2 пропуска')
        await coverage.scrollIntoViewIfNeeded()
        await expect(coverage).toBeInViewport()
        expect(await panel.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true)
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    expect(historyRequests).toEqual(['1001'])

    await chooseStation(page, 'Станция Бета')
    await expect(latest).toContainText('У станции нет числовых значений в архиве.')
    await expect(latest.locator('time')).toHaveCount(0)
    await expect(airSeries(page).getByText('48 пропусков')).toBeVisible()
    await expect(bins).toHaveCount(48)
    await expect(bins.locator('.pa-air-dot:visible')).toHaveCount(0)
    await hourlyValues(page).click()
    await expect(airSeries(page).getByRole('row', { name: `${displayedHour(70)} Пустое значение` })).toBeVisible()
    await expect(airSeries(page).getByRole('row', { name: `${displayedHour(71)} Пропущен час` })).toBeVisible()
    expect(historyRequests).toEqual(['1001', '1002'])
})

test('station month keeps missing cells and returns to a shared map hour without reloading on view changes', async ({ page }) => {
    const { summary, histories: [history] } = airFixture()
    const path = historyPath(history.snapshot_version, history.station_id)
    summary.last_numeric_observed_at_raw = hour(3)
    const rows = Array.from({ length: 720 }, (_, i) => ({
        ...history.rows[i === 0 ? 0 : i < 3 ? 1 : 2], observed_at_raw: hour(i - 720),
        missing_reason: [null, 'SOURCE_VALUE_NULL', 'SOURCE_FIELD_MISSING'][i] ?? (i ? 'SOURCE_ROW_MISSING' : null),
    }))
    const month = { ...history, window_raw: { begin_inclusive: hour(-720), end_exclusive: hour(0) },
        last_observed_at_raw: hour(-718), rows, pm10_rows: rows.map(row => ({ ...row })) }
    const requests = []
    await page.route('**/api/v1/place-analysis', route =>
        route.fulfill({ json: analysisWithAir(route.request().postDataJSON(), summary) }))
    await page.route(url => url.pathname === path, route => {
        const period = new URL(route.request().url()).searchParams.get('period')
        requests.push(period)
        if (period && requests.length === 2) return route.fulfill({ status: 503, json: { code: 'AIR_ARCHIVE_UNAVAILABLE' } })
        return route.fulfill({ json: period === '30d-hourly' ? month : history })
    })
    await openPointAir(page)
    await stationButton(page, 'Станция Альфа').click()
    await showAnalysisSheet(page, 'full')
    await airRange(page).selectOption('month')
    await expect(page.getByText('Почасовой архив недоступен. Выберите другой период.')).toBeVisible()
    await stationButton(page, '48 часов').click()
    await expect(page.locator('.pa-chart__bin')).toHaveCount(4)
    await airRange(page).selectOption('month')
    const cells = page.locator('.pa-heat [data-hour]')
    await expect(cells).toHaveCount(720)
    const heatmap = page.locator('.pa-heat__scroll')
    expect(await heatmap.evaluate(element => {
        const date = element.querySelector('tbody th button')
        const firstHour = element.querySelector('tbody td button')
        return date.scrollWidth <= date.clientWidth && date.scrollHeight <= date.clientHeight
            && date.offsetHeight === firstHour.offsetHeight
    })).toBe(true)
    if (page.viewportSize().width <= 820) {
        expect(await heatmap.evaluate(element => {
            const date = element.querySelector('tbody th')
            const left = date.getBoundingClientRect().left
            element.scrollLeft = element.scrollWidth
            const pinned = element.scrollLeft > 0 && Math.abs(date.getBoundingClientRect().left - left) < 1
            element.scrollLeft = 0
            return pinned
        })).toBe(true)
    }
    const first = page.locator(`[data-hour="${hour(-720)}"]`)
    await expect(first).toHaveAccessibleName(/0 мкг/)
    await first.hover()
    const tooltip = page.locator('.pa-heat__reading')
    await expect(tooltip).toBeInViewport({ ratio: 1 })
    const cell = await first.boundingBox()
    const hint = await tooltip.boundingBox()
    expect(Math.abs(cell.y - hint.y - hint.height)).toBeLessThan(12)
    await first.click()
    await expect(page.locator('.pa-heat__reading')).toContainText('10 июля 2026 · 00:00')
    await expect(page.getByText('Этот час доступен только на графике')).toBeVisible()
    await first.press('ArrowRight')
    await expect(page.locator('.pa-heat [data-hour]:focus')).toHaveAccessibleName(/Пустое значение источника/)
    await expect(tooltip).toContainText('Пустое значение источника')
    await page.keyboard.press('Escape')
    await expect(tooltip).toHaveCount(0)
    await page.keyboard.press('ArrowRight')
    await expect(page.locator('.pa-heat [data-hour]:focus')).toHaveAccessibleName(/Нет поля в источнике/)
    await page.getByRole('button', { name: 'График за 10.07.2026' }).click()
    await expect(page.locator('.pa-chart__bin')).toHaveCount(24)
    await page.getByRole('button', { name: /К тепловой карте/ }).click()
    const view = page.getByLabel('Вид графика')
    await view.selectOption('vertical')
    const bins = page.locator('.pa-chart__bin')
    await expect(bins).toHaveCount(720)
    expect((await bins.last().boundingBox()).y).toBeLessThan((await bins.first().boundingBox()).y)
    await page.getByRole('button', { name: 'Вместе' }).click()
    await view.selectOption('heat')
    await expect(cells).toHaveCount(720)
    await view.selectOption('horizontal')
    await expect(page.getByRole('button', { name: 'Вместе' })).toHaveAttribute('aria-pressed', 'true')
    await page.getByRole('button', { name: 'Вернуться к последнему часу' }).click()
    await expect(page.locator('.pa-air-hour-panel time')).toHaveText('9 августа 2026 · 03:00')
    if (page.viewportSize().width > 820) {
        await page.getByRole('button', { name: 'Открыть график внизу' }).click()
        for (const mode of ['vertical', 'horizontal', 'heat']) {
            await view.selectOption(mode)
            const graph = page.locator(mode === 'heat' ? '.pa-heat table' : '.pa-chart__plot')
            await expect(graph).toBeInViewport({ ratio: 0.99 })
            if (mode === 'heat') {
                expect(await heatmap.evaluate(el => el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight)).toBe(true)
            }
        }
        await airRange(page).selectOption({ label: '48 часов' })
        await view.selectOption('heat')
        await expect(cells).toHaveCount(4)
        expect((await cells.first().boundingBox()).height).toBeLessThanOrEqual(37)
    }
    expect(requests).toEqual([null, '30d-hourly', '30d-hourly'])
})

test('daily history opens on demand and distinguishes zero, gaps and incomplete days', async ({ page }, info) => {
    if (info.project.name === 'phone-320') await page.setViewportSize({ width: 320, height: 500 })
    const { summary, histories: [history] } = airFixture()
    const path = historyPath(history.snapshot_version, history.station_id)
    let hourlyRequests = 0
    let dailyRequests = 0
    await page.route('**/api/v1/place-analysis', route =>
        route.fulfill({ json: analysisWithAir(route.request().postDataJSON(), summary) }))
    await page.route(url => url.pathname === path && !url.search, route => {
        hourlyRequests++
        return route.fulfill({ json: history })
    })
    await page.route(url => url.pathname === path && url.searchParams.get('period') === '30d', route => {
        dailyRequests++
        if (dailyRequests === 1) return route.fulfill({ status: 503, json: { code: 'AIR_ARCHIVE_UNAVAILABLE' } })
        const days = Array.from({ length: 30 }, (_, index) => ({
            day: new Date(Date.UTC(2026, 6, 11 + index)).toISOString().slice(0, 10),
            pm2_5: index === 29 ? { hours: 18, value: 0 } : { hours: index === 28 ? 17 : 0, value: null },
            pm10: index === 29 ? { hours: 24, value: 12 } : { hours: 0, value: null },
        }))
        return route.fulfill({ json: {
            snapshot_version: history.snapshot_version, station_id: history.station_id,
            source: history.source, aggregation: 'daily', unit: 'µg/m³', minimum_hours: 18, days,
        } })
    })
    await openPointAir(page)
    await stationButton(page, 'Станция Альфа').click()
    await showAnalysisSheet(page, 'full')
    const range = page.getByLabel('Период графика PM2,5', { exact: true })
    await expect(range).toHaveValue('recent')
    expect(dailyRequests).toBe(0)
    await range.selectOption('daily')
    await expect(page.getByRole('region', { name: 'История по дням' }).getByText('Не удалось открыть историю за 30 дней.')).toBeVisible()
    await page.getByRole('button', { name: 'Повторить загрузку за 30 дней' }).click()
    const daily = page.getByRole('region', { name: 'Средние концентрации за сутки' })
    const detail = daily.getByRole('status')
    const day = daily.getByRole('slider', { name: 'Посмотреть день' })
    await expect(detail).toContainText(/0 мкг\/м³.*18 из 24/)
    await daily.locator('.pa-daily-air__column').nth(28).hover()
    await expect(detail).toContainText('8 августа 2026 · Недостаточно данных')
    await expect(day).toHaveValue('29')
    await day.hover()
    await expect(detail).toContainText('0 мкг/м³')
    await day.press('ArrowLeft')
    await expect(detail).toContainText(/Недостаточно данных.*17 из 24/)
    await day.press('Home')
    await expect(detail).toContainText(/Нет данных.*0 из 24/)
    await daily.getByLabel('Показатель за 30 дней').selectOption('pm10')
    await day.press('End')
    await expect(detail).toContainText('12 мкг/м³')
    await expect(detail).not.toContainText('24 из 24')
    if (page.viewportSize().width > 820) {
        await page.getByRole('button', { name: 'Открыть график внизу' }).click()
        await expect(daily.locator('.pa-daily-air__chart')).toBeInViewport({ ratio: 0.99 })
        await page.getByRole('button', { name: 'Вернуть в боковую панель' }).click()
    }
    await range.selectOption('recent')
    await expect(airSeries(page).getByRole('group', { name: 'Выбор часа PM2,5' })).toBeVisible()
    expect(hourlyRequests).toBe(1)
    expect(dailyRequests).toBe(2)
})

test('short screen can scroll through the graph and hourly values', async ({ page, viewport }) => {
    await page.setViewportSize(viewport.width > 820 ? { width: 1280, height: 560 } : { width: 320, height: 500 })
    const { summary, histories: [history] } = airFixture(airSnapshot.snapshot_version, 0, [Array(168).fill(12)])
    history.pm10_rows = history.rows.map(row => ({ ...row, value: 16 }))
    await page.route(`**${historyPath(history.snapshot_version, history.station_id)}`, route => route.fulfill({ json: history }))
    await page.route('**/api/v1/place-analysis', route => route.fulfill({ json: analysisWithAir(route.request().postDataJSON(), summary) }))
    await openPointAir(page)
    await stationButton(page, 'Станция Альфа').click()
    await expect(page.locator('.pa-chart')).toBeVisible()
    const values = hourlyValues(page)
    await values.scrollIntoViewIfNeeded()
    await values.click()
    const last = airSeries(page).getByRole('cell', { name: '12', exact: true }).last()
    await last.scrollIntoViewIfNeeded()
    await expect(last).toBeInViewport()
    const table = page.getByRole('region', { name: 'Почасовая таблица' })
    expect(await table.evaluate(element => element.scrollTop)).toBeGreaterThan(0)
    expect(await table.evaluate(element =>
        element.querySelector('thead').getBoundingClientRect().top - element.getBoundingClientRect().top)).toBeCloseTo(0, 0)
    const horizontalOverflow = await page.locator('.pa-panel__scroll').evaluate(panel =>
        panel.scrollWidth > panel.clientWidth || document.documentElement.scrollWidth > window.innerWidth)
    expect(horizontalOverflow).toBe(false)
    const mobile = viewport.width <= 820
    if (mobile) await showAnalysisSheet(page, 'full')
    else await page.getByRole('button', { name: 'Открыть график внизу' }).click()
    const chart = page.locator(mobile ? '#pa-panel-air' : '#pa-air-dock')
    await expect(chart.locator('[data-station-distance]')).toHaveText('Расстояние до выбранного места неизвестно')
    const plot = chart.locator('.pa-chart__plot')
    if (mobile) await plot.scrollIntoViewIfNeeded()
    await expect(plot).toBeInViewport({ ratio: 0.99 })
    await page.getByRole('button', { name: 'Вместе', exact: true }).click()
    await page.getByLabel('Период общего графика').selectOption('archive')
    await expect(chart.locator('.pa-chart__bin')).toHaveCount(168)
    await expect(chart.locator('.pa-air-coverage')).toHaveCount(0)
    for (const element of [chart.locator('.pa-chart__labels'), chart.locator('#pa-air-history'), chart.locator('.pa-air-latest')]) {
        if (mobile) await element.scrollIntoViewIfNeeded()
        await expect(element).toBeInViewport({ ratio: 0.99 })
    }
    if (!mobile) {
        expect(await page.evaluate(() => {
            const page = document.scrollingElement
            return [page.scrollTop, page.scrollHeight - page.clientHeight]
        })).toEqual([0, 0])
        const details = chart.locator('.pa-air-values')
        if (!await details.evaluate(el => el.open)) await details.locator('summary').click()
        const source = chart.getByRole('link', { name: /air.krasn.ru/i })
        await source.scrollIntoViewIfNeeded()
        await expect(source).toBeInViewport({ ratio: 1 })
        expect((await source.boundingBox()).y).toBeGreaterThanOrEqual(await table.evaluate(el => el.getBoundingClientRect().bottom))
    }
})

test('pinned A11 map and list open the same station weeks', async ({ page }) => {
    const directory = process.env.AIR_API_TEST_EXCHANGE
    test.skip(!directory, 'Requires captured PHP fixture exchange')
    const { summary, histories } = JSON.parse(readFileSync(`${directory}/a11.json`, 'utf8'))
    const air = summary.blocks.air.data
    // The API fixture request includes a selected station; the UI summary request starts without a selection.
    const data = { ...air, stations: air.stations.map(station => ({ ...station, selected: false, group: 'unlocated' })),
        counts: { selected: 0, unlocated: air.stations.length }, missing_selected_ids: [] }
    const positions = { '3846': [92.910795, 56.024966], '3858': [92.97329, 56.01204], '4228': [92.943622, 56.022003] }
    const requests = [], historyRequests = []
    let bounds
    await page.route('**/api/v1/satellite/**/*.png', route => route.fulfill({ contentType: 'image/png', body: satelliteTile }))
    await page.route('**/api/v1/place-analysis', route => {
        const request = route.request().postDataJSON()
        requests.push(request.blocks[0])
        const response = analysisWithAir(request, data)
        bounds = response.analysis_bounds
        return route.fulfill({ json: response })
    })
    for (const history of histories) {
        await page.route(`**${historyPath(history.snapshot_version, history.station_id)}`, route => {
            historyRequests.push(new URL(route.request().url()).pathname)
            return route.fulfill({ json: history })
        })
    }

    await page.goto('/analysis'); await choosePoint(page)
    await page.getByRole('tab', { name: 'Растительность (NDVI)', exact: true }).click()
    await expect(page.getByLabel('Дата снимка', { exact: true })).toHaveValue('2024-08-15')
    // All 1600 pixels of the August fixture are usable. Only partial coverage gets a label.
    await expect(page.locator('.pa-sat-mean dd')).toHaveText('0,44')
    await expect(page.locator('[data-satellite-coverage]')).toHaveCount(0)
    await expect(page.locator('.pa-map-station')).toHaveCount(0)
    await airTab(page).click()
    await expect(page.locator('.pa-map-station')).toHaveCount(3)
    expect(positions['3858'][0]).toBeGreaterThan(bounds[2])
    for (const history of histories) {
        const id = history.station_id
        const marker = stationMarker(page, id)
        await chooseStation(page, data.stations.find(station => station.id === id).name)
        await expect.poll(() => marker.evaluate((element, coords) => {
            const map = window.__smokeMapIn('.pa-map')
            const point = map.project(coords)
            const canvas = map.getCanvas().getBoundingClientRect()
            const box = element.getBoundingClientRect()
            return Math.hypot(box.x + box.width / 2 - canvas.x - point.x, box.y + box.height / 2 - canvas.y - point.y)
        }, positions[id])).toBeLessThan(2)
        await marker.click()
        await expect(airTab(page)).toHaveAttribute('aria-selected', 'true')
        await expect(marker).toHaveAttribute('aria-pressed', 'true')
        await expect(stationButton(page, data.stations.find(station => station.id === id).name)).toHaveAttribute('aria-pressed', 'true')
        await expect(page.locator('.pa-chart .pa-chart__bin')).toHaveCount(48)
        await airRange(page).selectOption('archive')
        await expect(page.locator('.pa-chart .pa-chart__bin')).toHaveCount(168)
        await airRange(page).selectOption('recent')
        expect(historyRequests.at(-1)).toBe(historyPath(air.snapshot_version, id))
    }

    const history = histories[0]
    const station = data.stations.find(item => item.id === history.station_id)
    await chooseStation(page, station.name)
    await expect(stationMarker(page, station.id)).toHaveAttribute('aria-pressed', 'true')
    await expect(page.getByText('Местоположение по данным источника', { exact: true })).toHaveCount(0)
    await expect(page.getByText('Архив: 09.08 — 15.08.2026', { exact: true })).toBeVisible()
    await airRange(page).selectOption('archive')
    await expect(page.locator('.pa-chart .pa-chart__bin')).toHaveCount(168)
    await hourlyValues(page).click()
    const zero = history.rows.find(row => row.value === 0)
    const [date, time] = zero.observed_at_raw.split(' ')
    const hourLabel = `${date.split('-').reverse().join('.')}, ${time.slice(0, 5)}`
    const zeroRow = airSeries(page).getByRole('row').filter({ has: page.getByRole('cell', { name: hourLabel, exact: true }) })
    await expect(zeroRow.getByRole('cell')).toHaveText([hourLabel, '0'])
    expect(historyRequests).toEqual([...histories, history].map(row => historyPath(air.snapshot_version, row.station_id)))
    await page.getByRole('tab', { name: 'Обзор', exact: true }).click()
    await expect(card(page, 'poi').getByRole('status')).toHaveText('Готово')
    await expect(card(page, 'satellite').getByRole('status')).toHaveText('Наблюдение готово')
    expect(requests.sort()).toEqual(['air', 'poi', 'satellite', 'satellite'])
})

for (const theme of ['light', 'dark']) {
    test(`wind is optional and independent of station readings (${theme})`, async ({ page }, info) => {
        if (info.project.name === 'phone-320') await page.setViewportSize({ width: 320, height: 500 })
        await page.emulateMedia({ colorScheme: theme })
        const mobile = page.viewportSize().width <= 820
        const { summary, histories } = airFixture()
        await page.route('**/api/v1/satellite/**/*.png', route => route.fulfill({ contentType: 'image/png', body: satelliteTile }))
        Object.assign(summary.stations[0], {
            lon: 92.86, lat: 56.015, crs: 'EPSG:4326', distance_m: 800, coordinate_reason: 'A11_OPERATOR_MAP_INTERPRETATION',
            coordinate_provenance: { raw_file: 'raw/air-project9-api.json', source_id: '1001' },
        })
        summary.last_numeric_observed_at_raw = hour(3)
        await page.route('**/api/v1/air/snapshots/*/hour?*', route => {
            const { station_id, rows, ...metadata } = histories[0]
            return route.fulfill({ json: {
                ...metadata, observed_at_raw: hour(3),
                rows: histories.map(history => ({ ...history.rows[3], station_id: history.station_id })),
            } })
        })
        for (const history of histories) {
            await page.route(`**${historyPath(history.snapshot_version, history.station_id)}`, route => route.fulfill({ json: history }))
        }
        await page.route('**/api/v1/place-analysis', route =>
            route.fulfill({ json: analysisWithAir(route.request().postDataJSON(), summary) }))
        let currentCalls = 0, roseCalls = 0, sideCalls = 0
        await page.route('**/api/v1/weather/current', route => {
            currentCalls++
            if (currentCalls === 2) return route.fulfill({ status: 503, json: { code: 'WEATHER_UNAVAILABLE' } })
            return route.fulfill({ json: {
                reference: { lon: 92.85, lat: 56.01 }, valid_at: '2026-11-29T01:00:00Z',
                temperature_c: -3, wind_speed_m_s: currentCalls === 3 ? 0 : 4,
                wind_direction_deg: currentCalls === 3 ? null : 0,
            } })
        })
        await page.route('**/api/v1/weather/wind-rose', route => {
            roseCalls++
            if (roseCalls === 1) return route.fulfill({ status: 503, json: { code: 'WEATHER_UNAVAILABLE' } })
            return route.fulfill({ json: {
                start_date: '2026-10-30', end_date: '2026-11-28', timezone: 'Asia/Krasnoyarsk', model: 'ECMWF IFS',
                expected_hours: 720, missing_hours: 20, calm_hours: 100, calm_share: 1 / 7,
                sectors: Array.from({ length: 8 }, (_, index) => ({
                    direction_deg: 45 * index, hours: index === 0 ? 600 : 0, share: index === 0 ? 6 / 7 : 0,
                })),
            } })
        })
        await page.route('**/api/v1/place-analysis/wind-station', route => {
            sideCalls++
            expect(route.request().postDataJSON()).toMatchObject({
                direction_from_deg: 0, station: { lon: 92.86, lat: 56.015 },
            })
            return route.fulfill({ json: { side: 'from' } })
        })
        await openPointAir(page)
        await expect(page.locator('html')).toHaveAttribute('data-site-theme', theme)
        const located = stationButton(page, 'Станция Альфа')
        const unlocated = stationButton(page, 'Станция Бета')
        await located.click()
        const layers = page.getByRole('button', { name: 'Слои карты', exact: true })
        const wind = page.getByRole('checkbox', { name: 'Ветер', exact: true })
        const stations = page.locator('[data-layer-key="stations"] input[type=checkbox]')
        const arrow = page.getByRole('button', { name: 'Текущий ветер в Красноярске', exact: true })
        const panel = page.getByRole('region', { name: 'Ветер в Красноярске', exact: true })
        const rose = panel.getByRole('button', { name: 'Роза ветров', exact: true })
        const line = () => page.evaluate(() => window.__smokeMapIn('.pa-map').getSource('pa-wind-station').serialize().data.type)

        if (!mobile) await page.evaluate(() => {
            const map = window.__smokeMapIn('.pa-map')
            const marker = map.project([92.86, 56.015])
            map.panBy([marker.x - map.getCanvas().clientWidth + 32, marker.y - 100], { duration: 0 })
        })
        await openMapLayers(page)
        await expect(wind).not.toBeChecked()
        expect([currentCalls, roseCalls, sideCalls]).toEqual([0, 0, 0])
        await wind.check()
        await layers.click()
        await expect(arrow).toHaveCount(1)
        await expect.poll(line).toBe('LineString')
        await expect(panel).toContainText('с севера')
        await expect(panel).toContainText('По текущей городской модели')
        await expect(stationMarker(page, '1001').locator('.pa-map-station__hour')).toHaveText('12')
        if (!mobile) await expect.poll(() => stationMarker(page, '1001').evaluate(marker => {
            const box = marker.getBoundingClientRect()
            return marker.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2))
        })).toBe(true)
        expect([currentCalls, roseCalls, sideCalls]).toEqual([1, 0, 1])

        await showAnalysisSheet(page, 'collapsed')
        await page.evaluate(() => window.__smokeMapIn('.pa-map').jumpTo({ center: [92.85, 56.01], bearing: 35, zoom: 13 }))
        await expect(arrow).toBeInViewport()
        await expect(arrow).toHaveCSS('transform', /matrix/)
        await expect.poll(() => arrow.evaluate(element => element.style.transform)).toContain('rotateZ(145deg)')
        await arrow.press('Enter')
        await expect(panel).toBeFocused()
        if (mobile) await expect(page.locator('#pa-panel')).toHaveAttribute('data-position', 'full')
        expect(roseCalls).toBe(0)
        await rose.press('Enter')
        await expect(panel.getByText('История ветра недоступна.')).toBeVisible()
        await panel.getByRole('button', { name: 'Повторить историю' }).click()
        await expect(panel).toContainText('30.10.2026 – 28.11.2026')
        await expect(panel).toContainText('Пропуски 20 из 720 ч')
        await expect(panel.locator('svg.pa-wind__chart path')).toHaveCount(1)

        const radius = page.getByRole('button', { name: 'Радиус 500 м' })
        await radius.click()
        const radiusInput = page.getByRole('spinbutton', { name: 'Радиус анализа:' })
        await radiusInput.fill('750')
        const objectsAtNewRadius = page.waitForResponse(response => {
            if (!response.url().endsWith('/api/v1/place-analysis')) return false
            const request = response.request().postDataJSON()
            return request.radius_m === 750 && request.blocks.includes('poi')
        })
        await radiusInput.press('Enter')
        await objectsAtNewRadius
        await radiusInput.press('Escape')
        await expect(panel).toContainText('30.10.2026 – 28.11.2026')
        expect([currentCalls, roseCalls, sideCalls]).toEqual([1, 2, 1])

        await stationButton(page, 'Сменить станцию').click()
        await unlocated.click()
        await expect(panel).not.toContainText('По текущей городской модели')
        await expect.poll(line).toBe('FeatureCollection')
        expect([currentCalls, roseCalls, sideCalls]).toEqual([1, 2, 1])
        await rose.press('Escape')
        await expect(rose).toBeFocused()
        await expect(rose).toHaveAttribute('aria-expanded', 'false')
        await stationButton(page, 'Сменить станцию').click()
        await located.click()

        await showAnalysisSheet(page, 'collapsed')
        await openMapLayers(page)
        await stations.uncheck()
        await expect.poll(line).toBe('FeatureCollection')
        await expect(arrow).toHaveCount(1)
        await stations.check()
        await expect.poll(line).toBe('LineString')
        await wind.uncheck()
        await expect(arrow).toHaveCount(0)
        await expect(stationMarker(page, '1001').locator('.pa-map-station__hour')).toHaveText('12')
        await expect.poll(line).toBe('FeatureCollection')
        await wind.check()
        await layers.click()
        if (mobile) await page.getByRole('button', { name: 'Ветер', exact: true }).click()
        await expect(panel.getByText('Текущая погода недоступна.')).toBeVisible()
        await expect.poll(line).toBe('LineString')
        await panel.getByRole('button', { name: 'Повторить погоду' }).click()
        await expect(panel.getByText('Штиль', { exact: true })).toBeVisible()
        await expect(arrow).toHaveCount(0)
        await expect.poll(line).toBe('LineString')
        await expect(stationMarker(page, '1001').locator('.pa-map-station__hour')).toHaveText('12')
        await showAnalysisSheet(page, 'full')
        await page.getByRole('tab', { name: 'Обзор', exact: true }).click()
        await expect(card(page, 'air').locator('.pa-air-tags')).toContainText('Штиль')
        await expect(panel).toHaveCount(0)
        expect([currentCalls, roseCalls]).toEqual([3, 2])
    })
}

test('wind timeouts expose independent retries in the weather panel', async ({ page }) => {
    const { summary } = airFixture()
    await page.route('**/api/v1/place-analysis', route =>
        route.fulfill({ json: analysisWithAir(route.request().postDataJSON(), summary) }))

    const stalled = new Map()
    const holdFirstWeatherRequest = (resource, json) => page.route(`**/api/v1/weather/${resource}`, route => {
        if (stalled.has(resource)) return route.fulfill({ json })
        stalled.set(resource, route)
    })
    await holdFirstWeatherRequest('current', {
        reference: { lon: 92.85, lat: 56.01 }, valid_at: '2026-12-04T00:00:00Z',
        temperature_c: -5, wind_speed_m_s: 0, wind_direction_deg: null,
    })
    await holdFirstWeatherRequest('wind-rose', {
        start_date: '2026-11-04', end_date: '2026-12-03', timezone: 'Asia/Krasnoyarsk', model: 'ECMWF IFS',
        expected_hours: 720, missing_hours: 0, calm_hours: 720, calm_share: 1,
        sectors: Array.from({ length: 8 }, (_, index) => ({ direction_deg: 45 * index, hours: 0, share: 0 })),
    })
    await page.clock.install()
    await openPointAir(page)
    await openMapLayers(page)
    await page.getByRole('checkbox', { name: 'Ветер', exact: true }).check()
    await page.getByRole('button', { name: 'Слои карты', exact: true }).click()
    if (page.viewportSize().width <= 820) await page.getByRole('button', { name: 'Ветер', exact: true }).click()
    const panel = page.getByRole('region', { name: 'Ветер в Красноярске', exact: true })
    await panel.getByRole('button', { name: 'Роза ветров', exact: true }).click()
    await expect(panel.getByText('Загружаем текущий ветер…')).toBeVisible()
    await expect(panel.getByText('Загружаем розу ветров…')).toBeVisible()
    await expect.poll(() => stalled.size).toBe(2)

    await page.clock.fastForward(8000)
    await expect(panel.getByText('Текущая погода недоступна.')).toBeVisible()
    await expect(panel.getByText('История ветра недоступна.')).toBeVisible()
    await panel.getByRole('button', { name: 'Повторить погоду' }).click()
    await expect(panel.getByText('Штиль', { exact: true })).toBeVisible()
    await expect(panel.getByText('История ветра недоступна.')).toBeVisible()
    await panel.getByRole('button', { name: 'Повторить историю' }).click()
    await expect(panel.getByText('30 суток · Красноярское время')).toBeVisible()
    await expect(panel.getByText('Штиль', { exact: true })).toBeVisible()
    for (const route of stalled.values()) await route.abort().catch(() => {})
})

test('results load only on selection and a missing chunk keeps the map available', async ({ page }) => {
    let chunks = 0
    await page.route('**/assets/PlaceAnalysisResults-*.js', route => {
        chunks++
        return route.abort()
    })
    await page.route('**/api/v1/place-analysis', route => fixture(route, { poi: 'READY', air: 'READY', satellite: 'READY' }))
    await page.goto('/')
    await showAnalysisSheet(page)
    await expect(page.getByRole('button', { name: 'Точка на карте', exact: true })).toBeVisible()
    expect(chunks).toBe(0)
    await choosePoint(page)
    await expect(page.getByText('Не удалось загрузить раздел. Обновите страницу.')).toBeVisible()
    expect(chunks).toBeGreaterThan(0)
    await expect(page.locator('.pa-map')).toBeAttached()
    await expect(page.getByRole('tab', { name: 'Обзор' })).toBeVisible()
})
