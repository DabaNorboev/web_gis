import { test, expect } from '@playwright/test'
import { responseFor } from '../frontend/fixtures/place-analysis.mjs'
import { pointReference } from '../frontend/fixtures/point-address-reference.mjs'
import { showAnalysisSheet } from './support/map-controls.mjs'

test('the initial page shows loading until the app mounts', async ({ page }) => {
    let release
    const delayedEntry = new Promise(resolve => { release = resolve })
    await page.route(/\/assets\/entry-[^/]+\.js$/, async route => {
        await delayedEntry
        await route.continue()
    })

    const loading = page.getByRole('status').filter({ hasText: 'Загружаем PlaceLens…' })
    try {
        await page.goto('/', { waitUntil: 'commit' })
        await expect(loading).toBeVisible()
    } finally { release() }

    await expect(page.getByRole('combobox', { name: 'Поиск адреса' })).toBeVisible()
    await expect(loading).toHaveCount(0)
})

test('root is the only screen; retired URLs redirect, demo is gone and stored records are untouched', async ({ page }) => {
    await page.addInitScript(() => {
        if (!sessionStorage.getItem('single-ui-test-seeded')) {
            localStorage.setItem('synthetic-existing-record', 'SYNTHETIC_PRESERVE');
            localStorage.setItem('placelens:interface:v1', 'classic')
            sessionStorage.setItem('single-ui-test-seeded', 'yes');
        }
    })
    await page.route('**/api/v1/addresses/resolve-point', route => route.fulfill({ json: pointReference() }))
    await page.route('**/api/v1/place-analysis', route => route.fulfill({ json: responseFor(route.request().postDataJSON(), { poi: 'READY' }) }))
    for (const url of ['/', '/analysis?demo=1', '/compare?left=osm:node:1', '/search', '/address/osm:node:1', '/trips?trip=SYNTHETIC_OLD#trip=SYNTHETIC_FRAGMENT', '/?demo=1']) {
        await page.goto(url)
        await showAnalysisSheet(page)
        await expect(page.getByRole('heading', { name: 'Анализ территории', exact: true })).toBeVisible()
        expect(new URL(page.url()).pathname).toBe('/')
        await expect(page.locator('.pa-map-marker, .pa-map-station, .pa-map-pin')).toHaveCount(0)
        await expect(page.getByRole('link', { name: /демо/i })).toHaveCount(0)
        await expect(page.getByText('ДЕМО', { exact: false })).toHaveCount(0)
        expect(await page.evaluate(() => localStorage.getItem('synthetic-existing-record'))).toBe('SYNTHETIC_PRESERVE')
        expect(await page.evaluate(() => localStorage.getItem('placelens:interface:v1'))).toBe('classic')
    }
    await expect.poll(() => page.evaluate(() => !!window.__smokeMapIn('.pa-map')?.isStyleLoaded())).toBe(true)
    await page.getByRole('button', { name: 'Точка на карте', exact: true }).focus()
    await page.keyboard.press('Enter'); await page.keyboard.press('Enter')
    await page.getByRole('button', { name: 'Использовать точку', exact: true }).click()
    await expect(page.locator('[data-analysis-block="poi"] [role="status"]')).toHaveText('Готово')
    await page.getByRole('button', { name: 'Открыть объекты', exact: true }).click()
    await page.getByRole('button', { name: 'Все', exact: true }).click()
    await expect(page.locator('.pa-objects > li')).toHaveCount(1)
})

test('city centre example checks coverage and requests actual point analysis', async ({ page }) => {
    const calls = []
    await page.route('**/api/v1/addresses/resolve-point', route => route.fulfill({ json: pointReference() }))
    await page.route('**/api/v1/place-analysis/selection', route => {
        calls.push(route.request().postDataJSON())
        return route.fulfill({ json: { status: 'INSIDE' } })
    })
    await page.route('**/api/v1/place-analysis', route => {
        const request = route.request().postDataJSON()
        calls.push(request.place)
        return route.fulfill({ json: responseFor(request, { poi: 'READY' }) })
    })
    await page.goto('/')
    await showAnalysisSheet(page)
    await page.getByRole('button', { name: /Посмотреть пример/ }).click()
    await expect(page.getByRole('tab', { name: 'Обзор' })).toBeVisible()
    await expect.poll(() => calls.length).toBeGreaterThan(1)
    expect(calls[0]).toEqual({ lon: 92.85, lat: 56.01 })
    for (const point of calls.slice(1)) expect(point).toEqual({ kind: 'point', ...calls[0] })
})

test('initial state explains selection and unlocks tabs only after a point is confirmed', async ({ page }) => {
    const requests = []
    await page.route('**/api/v1/addresses/resolve-point', route => route.fulfill({ json: pointReference() }))
    await page.route('**/api/v1/place-analysis', route => {
        requests.push(route.request().postDataJSON())
        return route.fulfill({ json: responseFor(route.request().postDataJSON(), { poi: 'READY' }) })
    })
    await page.goto('/')
    await showAnalysisSheet(page)
    await expect(page.getByRole('heading', { name: 'Анализ территории' })).toBeVisible()
    const start = page.getByRole('region', { name: 'Анализ территории' })
    await expect(start.getByRole('button', { name: 'Выбрать точку' })).toBeVisible()
    await expect(start.getByText('Выберите адрес или точку на карте.')).toBeVisible()
    const radius = page.getByRole('banner').getByRole('button', { name: 'Радиус 500 м', exact: true })
    await expect(radius).toHaveCount(0)
    await expect(page.getByRole('tablist')).toHaveCount(0)
    await expect(page.getByRole('tabpanel')).toHaveCount(0)
    await start.getByRole('button', { name: 'Найти адрес' }).click()
    await expect(page.getByRole('combobox', { name: 'Поиск адреса', exact: true })).toBeFocused()
    await expect(page.getByRole('button', { name: 'Анализировать место', exact: true })).toHaveCount(0)
    await expect(page.locator('[data-analysis-block]')).toHaveCount(0)
    const layersToggle = page.getByRole('button', { name: 'Слои карты', exact: true })
    await layersToggle.press('Enter')
    const layers = page.getByRole('complementary', { name: 'Слои карты' })
    await expect(layers.getByRole('checkbox')).toHaveCount(2)
    await expect(layers.getByRole('checkbox', { name: 'Граница территории анализа' })).toBeVisible()
    await expect(layers.getByRole('checkbox', { name: 'Категории и статистика зданий' })).toBeVisible()
    await expect(layers.getByRole('button', { name: 'Порядок слоёв' })).toHaveCount(0)
    await layersToggle.press('Escape')
    expect(requests).toHaveLength(0)
    await expect.poll(() => page.evaluate(() => !!window.__smokeMapIn('.pa-map')?.isStyleLoaded())).toBe(true)
    await page.getByRole('button', { name: 'Точка на карте', exact: true }).press('Enter')
    await expect(page.locator('.pa-map')).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(radius).toHaveCount(0)
    await expect(page.locator('[role="tab"]')).toHaveCount(0)
    await page.getByRole('button', { name: 'Использовать точку', exact: true }).click()
    await expect(page.getByRole('heading', { name: 'Анализ территории' })).toHaveCount(0)
    await expect(radius).toBeVisible()
    await expect(page.getByRole('tab')).toHaveCount(3)
    for (const name of ['Обзор', 'Что рядом', 'Воздух']) {
        await expect(page.getByRole('tab', { name, exact: true })).toBeEnabled()
    }
    await layersToggle.press('Enter')
    const pharmacy = layers.getByRole('checkbox', { name: 'Аптеки', exact: true })
    await expect(pharmacy).toBeChecked()
    await expect(layers.getByRole('group', { name: 'Объекты на карте' }).getByRole('checkbox')).toHaveCount(1)
    await expect(layers.getByRole('checkbox', { name: 'Станции воздуха' })).toHaveCount(0)
    await pharmacy.uncheck()
    await expect(page.locator('.pa-map-marker')).toHaveCount(0)
    await expect(pharmacy).toBeVisible()
    await pharmacy.check()
    await expect(page.locator('.pa-map-marker')).toHaveCount(1)
    await layersToggle.press('Escape')
    await page.getByRole('tab', { name: 'Что рядом', exact: true }).click()
    const objectsTab = page.getByRole('tab', { name: 'Что рядом', exact: true })
    await expect(objectsTab).toHaveAttribute('aria-selected', 'true')

    const collapse = page.getByRole('button', { name: 'Свернуть панель анализа' })
    if (page.viewportSize().width <= 820) {
        await expect(collapse).toHaveCount(0)
        return
    }
    await expect(page.locator('.pa-objects > li')).toHaveCount(1)
    const requestCount = requests.length
    const mapWidth = () => page.locator('.pa-map').evaluate(element => element.clientWidth)
    const originalWidth = await mapWidth()
    await collapse.press('Enter')
    const reopen = page.getByRole('button', { name: 'Показать панель анализа' })
    await expect(reopen).toBeFocused()
    await expect(reopen).toHaveAttribute('aria-expanded', 'false')
    await expect(page.locator('#pa-panel')).toBeHidden()
    await expect(page.getByRole('separator', { name: 'Ширина панели анализа' })).toHaveCount(0)
    await expect.poll(mapWidth).toBeGreaterThan(originalWidth)
    await reopen.press('Enter')
    await expect(collapse).toHaveAttribute('aria-expanded', 'true')
    await expect(objectsTab).toHaveAttribute('aria-selected', 'true')
    await expect.poll(mapWidth).toBe(originalWidth)
    expect(requests).toHaveLength(requestCount)
})

test('MapLibre worker starts as a module and loads the offline GeoJSON source', async ({ page }) => {
    const started = page.waitForEvent('worker', { predicate: worker => worker.url().includes('maplibre-gl-worker-') })
    await page.goto('/')
    await started
    await expect.poll(() => page.evaluate(() => {
        const map = window.__smokeMapIn('.pa-map')
        return map?.isStyleLoaded() && map.isSourceLoaded('offline')
    })).toBe(true)
})
