import { test, expect } from '@playwright/test'
import { openMapLayers, showAnalysisSheet, showSatelliteInLayers, startPointSelection } from './support/map-controls.mjs'

// Opt-in real test HTTP. The stand proxies /api to the accepted A10.2 test
// process; tile URLs stay same-origin. Screenshots are evidence only and say
// nothing about working activation or Nginx/FPM.
const card = page => page.locator('[data-analysis-block="satellite"]')
const ndviLayer = 'pa-satellite-ndvi-raster'
const tciLayer = 'pa-satellite-true-color-raster'

async function pickPoint(page) {
    await expect.poll(() => page.evaluate(() => !!window.__smokeMapIn('.pa-map')?.isStyleLoaded())).toBe(true)
    await expect(page.locator('.pa-map-status')).toHaveCount(0)
    await page.getByRole('button', { name: 'Точка на карте', exact: true }).focus()
    await page.keyboard.press('Enter')
    await expect(page.locator('.pa-map')).toBeFocused()
    await page.keyboard.press('Enter')
    await page.getByRole('button', { name: 'Использовать точку', exact: true }).press('Enter')
}
async function openSatellite(page) {
    await showAnalysisSheet(page)
    await page.getByRole('tab', { name: 'Спутник', exact: true }).click()
    await expect(page.getByRole('heading', { name: 'Растительность', exact: true })).toBeVisible()
    await expect(page.getByLabel('Дата снимка', { exact: true })).toBeVisible()
}
function visibility(page, layer) {
    return page.evaluate(layer => window.__smokeMapIn('.pa-map')?.getLayoutProperty(layer, 'visibility'), layer)
}
function sourceTiles(page, layer) {
    return page.evaluate(layer => {
        const map = window.__smokeMapIn('.pa-map')
        const source = map?.getLayer(layer)?.source
        return source ? map.getSource(source)?.serialize()?.tiles?.[0] : undefined
    }, layer)
}
async function settleMap(page) {
    await expect.poll(() => page.evaluate(() => {
        const map = window.__smokeMapIn('.pa-map')
        return !!map && map.loaded() && !map.isMoving()
    })).toBe(true)
}

test('real A10.2 catalog, two dates, TCI/NDVI, legend, zoom and quick changes', async ({ page }, testInfo) => {
    const calls = [], tiles = []
    page.on('request', request => {
        const url = new URL(request.url())
        if (url.pathname === '/api/v1/place-analysis') calls.push(request.postDataJSON())
        const match = url.pathname.match(/\/api\/v1\/satellite\/[a-f0-9]{64}\/(\d{4}-\d{2}-\d{2})\/(true-color|ndvi)\/(\d+)\/(\d+)\/(\d+)\.png$/)
        if (match) tiles.push({ date: match[1], layer: match[2], z: Number(match[3]), x: Number(match[4]), y: Number(match[5]) })
    })
    await page.goto('/')
    await pickPoint(page)
    await openSatellite(page)
    await expect(card(page)).toHaveCount(0)
    const options = page.getByLabel('Дата снимка', { exact: true }).locator('option')
    await expect.poll(() => options.count()).toBeGreaterThan(2)
    const dates = await options.evaluateAll(values => values.slice(1).map(option => option.value))
    expect(dates).toEqual(expect.arrayContaining(['2024-08-15', '2025-06-23']))
    await expect(page.getByLabel('Дата снимка')).toHaveValue('')
    await page.getByLabel('Дата снимка', { exact: true }).selectOption('2024-08-15')
    await expect(page.locator('[data-satellite-coverage]')).toBeVisible()
    await expect.poll(() => sourceTiles(page, tciLayer)).toContain('/2024-08-15/true-color/')
    await expect(page.locator('[data-satellite-coverage] dt')).toHaveText('Пригодные данные NDVI')
    await page.getByRole('button', { name: 'NDVI', exact: true }).click()
    await showSatelliteInLayers(page)
    await openMapLayers(page)
    const legend = page.getByRole('complementary', { name: 'Слои карты', exact: true })
        .getByRole('region', { name: 'Легенда NDVI', exact: true })
    await expect(legend.getByText('Неизвестно / исключено маской')).toBeVisible()
    await expect(legend.getByText('Легенда NDVI', { exact: true })).toBeVisible()
    await page.getByRole('button', { name: 'Слои карты', exact: true }).click()
    await expect.poll(() => visibility(page, ndviLayer)).toBe('visible')
    await expect.poll(() => visibility(page, tciLayer)).toBe('none')
    await expect.poll(() => tiles.length).toBeGreaterThan(0)
    expect(tiles.every(tile => tile.z <= 13)).toBe(true)
    expect(tiles.some(tile => tile.z === 13)).toBe(true)
    expect(await page.evaluate(() => window.__smokeMapIn('.pa-map').getZoom())).toBeGreaterThan(13)
    await settleMap(page)
    await page.screenshot({ path: testInfo.outputPath('ndvi-2024-08-15.png') })

    await page.getByRole('button', { name: 'Снимок', exact: true }).click()
    await expect.poll(() => visibility(page, tciLayer)).toBe('visible')
    await expect.poll(() => visibility(page, ndviLayer)).toBe('none')
    await settleMap(page)
    await page.screenshot({ path: testInfo.outputPath('true-color-2024-08-15.png') })

    await page.getByLabel('Дата снимка', { exact: true }).selectOption('2025-06-23')
    await expect(page.locator('[data-satellite-coverage]')).toBeVisible()
    await expect.poll(() => sourceTiles(page, 'pa-satellite-true-color-raster')).toContain('/2025-06-23/true-color/')
    await settleMap(page)
    await page.screenshot({ path: testInfo.outputPath('true-color-2025-06-23.png') })

    const before = calls.length
    await page.getByLabel('Дата снимка', { exact: true }).selectOption('2024-08-15')
    await page.getByLabel('Дата снимка', { exact: true }).selectOption('2025-06-23')
    await expect(page.locator('[data-satellite-coverage]')).toBeVisible()
    await expect(page.getByLabel('Дата снимка', { exact: true })).toHaveValue('2025-06-23')
    expect(calls.length).toBeGreaterThan(before)
    expect(calls.at(-1).blocks).toEqual(['satellite'])
    await expect.poll(() => sourceTiles(page, 'pa-satellite-true-color-raster')).toContain('/2025-06-23/true-color/')

    await startPointSelection(page)
    await expect(page.locator('.pa-map')).toBeFocused()
    await page.evaluate(() => window.__smokeMapIn('.pa-map').jumpTo({ center: [92.87, 56.03], zoom: 15.15 }))
    const target = await page.evaluate(() => {
        const center = window.__smokeMapIn('.pa-map').getCenter()
        return { lon: center.lng, lat: center.lat }
    })
    await page.keyboard.press('Enter')
    await expect(page.getByRole('dialog', { name: 'Подтвердите точку' })).toBeVisible()
    await page.getByRole('button', { name: 'Использовать точку', exact: true }).click()
    await expect.poll(() => calls.some(call => call.place.kind === 'point' && Math.abs(call.place.lon - target.lon) < 1e-6 && Math.abs(call.place.lat - target.lat) < 1e-6)).toBe(true)
    await openSatellite(page)
    await expect(page.getByLabel('Дата снимка')).toHaveValue('')
    await page.getByLabel('Дата снимка').selectOption('2024-08-15')
    await expect(page.locator('[data-satellite-coverage]')).toBeVisible()
})

test('real API and a controlled satellite refusal stay independent and retry', async ({ page }) => {
    const requests = []
    let fail = true
    await page.route('**/api/v1/place-analysis', async route => {
        const request = route.request().postDataJSON()
        requests.push(request)
        if (fail && request.blocks[0] === 'satellite' && request.date === '2024-08-15') {
            return route.fulfill({ status: 503, json: { code: 'SERVICE_UNAVAILABLE', message: 'Controlled satellite refusal' } })
        }
        return route.continue()
    })
    await page.goto('/')
    await pickPoint(page)
    await openSatellite(page)
    await page.getByLabel('Дата снимка', { exact: true }).selectOption('2024-08-15')
    await expect(page.locator('.pa-alert--retry').getByRole('status')).toHaveText('Ошибка загрузки блока')
    await expect(page.getByRole('button', { name: 'Повторить загрузку растительности', exact: true })).toBeVisible()
    await page.getByRole('tab', { name: 'Обзор', exact: true }).click()
    await expect(page.locator('[data-analysis-block="air"]')).toBeVisible()
    await expect(page.locator('[data-analysis-block="poi"]')).toBeVisible()
    await page.getByRole('tab', { name: 'Спутник', exact: true }).click()
    const beforeRetry = requests.length
    fail = false
    await page.getByRole('button', { name: 'Повторить загрузку растительности', exact: true }).click()
    await expect(page.locator('[data-satellite-coverage]')).toBeVisible()
    await page.getByRole('button', { name: 'NDVI', exact: true }).click()
    await showSatelliteInLayers(page)
    await expect.poll(() => visibility(page, ndviLayer)).toBe('visible')
    expect(requests.slice(beforeRetry)).toEqual([expect.objectContaining({ blocks: ['satellite'], date: '2024-08-15' })])
})

test('each real scene displays its own circle mean, usable fraction and raster', async ({ page }) => {
    await page.goto('/')
    await pickPoint(page)
    await openSatellite(page)
    const field = page.getByLabel('Дата снимка', { exact: true })
    for (const date of ['2024-08-15', '2025-06-23']) {
        const response = page.waitForResponse(reply => reply.url().endsWith('/api/v1/place-analysis')
            && reply.request().postDataJSON().date === date)
        await field.selectOption(date)
        const { selected } = (await (await response).json()).blocks.satellite.data
        expect(selected).toMatchObject({ date, status: 'READY' })
        expect(Number.isFinite(selected.mean_ndvi)).toBe(true)
        const fraction = selected.coverage.usable_fraction
        expect(fraction).toBeGreaterThan(0)
        expect(fraction).toBeLessThanOrEqual(1)
        await expect(page.locator('.pa-sat-mean dd')).toHaveText(selected.mean_ndvi.toFixed(2).replace('.', ','))
        const percent = fraction.toLocaleString('ru-RU', { style: 'percent', maximumFractionDigits: 1 })
        await expect(page.locator('[data-satellite-coverage] dd')).toContainText(percent)
        await expect.poll(() => sourceTiles(page, tciLayer)).toContain('/' + date + '/true-color/')
        await page.getByRole('button', { name: 'NDVI', exact: true }).click()
        await expect.poll(() => sourceTiles(page, ndviLayer)).toContain('/' + date + '/ndvi/')
        await expect(page.getByLabel('Дата Б', { exact: true })).toHaveCount(0)
    }
})
