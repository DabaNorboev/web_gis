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
    await page.getByRole('button', { name: 'Показать растительность', exact: true }).click()
    const settings = page.getByRole('region', { name: 'Настройки PlaceLens', exact: true })
    await settings.getByRole('checkbox', { name: 'Показывать растительность (NDVI)', exact: true }).check()
    await page.getByRole('button', { name: 'Настройки', exact: true }).click()
    await page.getByRole('tab', { name: 'NDVI — Растительность', exact: true }).click()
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
    expect(dates.slice(0, 2)).toEqual(['2024-05-07', '2024-08-15'])
    await expect(page.getByLabel('Дата снимка')).toHaveValue(dates.sort().at(-1))
    await page.getByLabel('Дата снимка', { exact: true }).selectOption('2024-05-07')
    await expect(page.locator('[data-satellite-coverage]')).toBeVisible()
    await expect(page.getByText('снег на западных возвышенностях', { exact: false })).toBeVisible()
    await expect(page.locator('[data-satellite-coverage]')).toContainText('круга')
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
    await page.screenshot({ path: testInfo.outputPath('ndvi-2024-05-07.png') })

    await page.getByRole('button', { name: 'Снимок', exact: true }).click()
    await expect.poll(() => visibility(page, tciLayer)).toBe('visible')
    await expect.poll(() => visibility(page, ndviLayer)).toBe('none')
    await settleMap(page)
    await page.screenshot({ path: testInfo.outputPath('true-color-2024-05-07.png') })

    await page.getByLabel('Дата снимка', { exact: true }).selectOption('2026-06-06')
    await expect(page.locator('[data-satellite-coverage]')).toBeVisible()
    await expect(page.getByText('снег на западных возвышенностях', { exact: false })).toHaveCount(0)
    await expect.poll(() => sourceTiles(page, 'pa-satellite-true-color-raster')).toContain('/2026-06-06/true-color/')
    await settleMap(page)
    await page.screenshot({ path: testInfo.outputPath('true-color-2026-06-06.png') })

    const before = calls.length
    await page.getByLabel('Дата снимка', { exact: true }).selectOption('2024-08-15')
    await page.getByLabel('Дата снимка', { exact: true }).selectOption('2026-09-09')
    await expect(page.locator('[data-satellite-coverage]')).toBeVisible()
    await expect(page.getByLabel('Дата снимка', { exact: true })).toHaveValue('2026-09-09')
    expect(calls.length).toBeGreaterThan(before)
    expect(calls.at(-1).blocks).toEqual(['satellite'])
    await expect.poll(() => sourceTiles(page, 'pa-satellite-true-color-raster')).toContain('/2026-09-09/true-color/')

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
    await expect(page.locator('[data-satellite-coverage]')).toBeVisible()
})

test('real API and a controlled satellite refusal stay independent and retry', async ({ page }) => {
    let fail = true
    await page.route('**/api/v1/place-analysis', async route => {
        const request = route.request().postDataJSON()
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
    await expect(page.locator('[data-analysis-block="air"]').getByRole('status')).toHaveText('Данные недоступны')
    await expect(page.getByText('Данные о станциях и наблюдениях пока недоступны.')).toBeVisible()
    await page.getByRole('tab', { name: 'NDVI — Растительность', exact: true }).click()
    fail = false
    await page.getByRole('button', { name: 'Повторить загрузку растительности', exact: true }).click()
    await expect(page.locator('[data-satellite-coverage]')).toBeVisible()
    await showSatelliteInLayers(page)
    await expect.poll(() => visibility(page, ndviLayer)).toBe('visible')
})

test('seasonal and annual NDVI class rasters match the areas displayed for the same circle', async ({ page }) => {
    await page.goto('/')
    await pickPoint(page)
    await openSatellite(page)
    const first = page.getByLabel('Дата снимка', { exact: true })
    const second = page.getByLabel('Дата Б', { exact: true })
    const mode = page.getByLabel('Режим сравнения')
    const groups = page.locator('.pa-ndvi-class')
    for (const date of ['2025-06-23', '2024-08-15']) {
        await first.selectOption(date)
        if (!await second.inputValue()) await second.selectOption('2025-08-22')
        await showAnalysisSheet(page)
        for (const [view, count] of [['changes', 3], ['zones', 4]]) {
            await mode.selectOption(view)
            await expect(groups).toHaveCount(count)
            const displayed = await groups.evaluateAll(buttons => buttons.map(button => ({
                color: getComputedStyle(button.querySelector('span')).backgroundColor,
                area: Number(button.textContent.match(/·\s*([\d\s]+)\s*м²/)[1].replace(/\s/g, '')),
            })))
            expect(displayed.some(group => group.area > 0)).toBe(true)
            await expect.poll(() => page.evaluate(() => {
                const canvas = window.__smokeMapIn('.pa-map').getSource('pa-ndvi-classes-raster')?.getCanvas()
                if (!canvas) return null
                const pixels = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data
                const areas = {}
                for (let i = 0; i < pixels.length; i += 4) {
                    if (!pixels[i + 3]) continue
                    const color = `rgb(${pixels[i]}, ${pixels[i + 1]}, ${pixels[i + 2]})`
                    areas[color] = (areas[color] ?? 0) + 100
                }
                return areas
            })).toEqual(Object.fromEntries(displayed.filter(group => group.area).map(group => [group.color, group.area])))
        }
    }
})
