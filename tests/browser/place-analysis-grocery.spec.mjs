import { test, expect } from '@playwright/test'
import { responseFor } from '../frontend/fixtures/place-analysis.mjs'
import { showAnalysisSheet } from './support/map-controls.mjs'

async function choosePoint(page) {
    await expect.poll(() => page.evaluate(() => !!window.__smokeMapIn('.pa-map')?.isStyleLoaded())).toBe(true)
    await page.getByRole('button', { name: 'Точка на карте', exact: true }).focus()
    await page.keyboard.press('Enter'); await page.keyboard.press('Enter')
    await page.getByRole('button', { name: 'Использовать точку', exact: true }).click()
}
function groceryResponse(request, mode = 'objects') {
    const response = responseFor(request, { poi: mode === 'error' ? 'ERROR' : 'READY' })
    if (!response.blocks.poi || mode === 'error') return response
    const block = response.blocks.poi, p = response.place.point
    block.method_version = 'synthetic-grocery-provider-fixture'
    block.coverage.status = mode === 'partial' ? 'PARTIAL' : 'UNKNOWN'
    block.coverage.by_category.grocery.status = mode === 'partial' ? 'PARTIAL' : 'COVERED'
    block.coverage.by_category.grocery.reason = mode === 'partial' ? 'Synthetic partial extraction coverage' : 'Synthetic covered extraction'
    for (const c of ['pharmacy', 'official_stop', 'park']) {
        block.coverage.by_category[c].status = 'UNKNOWN'
        block.coverage.by_category[c].reason = `Provider категории ${c} ещё не подключён (А8).`
    }
    if (mode === 'zero') block.coverage.by_category.park.status = 'OUTSIDE_SERVICE_AREA'
    block.completeness.status = 'UNKNOWN'
    for (const c of ['grocery', 'pharmacy', 'official_stop', 'park']) block.completeness.by_category[c] = { status: 'UNKNOWN', reason: 'Synthetic unknown completeness' }
    const common = { category: 'grocery', address: null, access: null, source: 'OpenStreetMap', dataset_import_id: 1, observed_at: null, source_updated_at: null }
    const geometry = { type: 'Polygon', coordinates: [[[p.lon+.0005,p.lat-.0002],[p.lon+.025,p.lat-.0002],[p.lon+.025,p.lat+.0002],[p.lon+.0005,p.lat+.0002],[p.lon+.0005,p.lat-.0002]]] }
    block.data.items = mode === 'zero' ? [] : [
        { ...common, id: 'osm:node:100', name: 'Synthetic grocery point', geometry: { type: 'Point', coordinates: [p.lon,p.lat] }, point: p, distance_m: 0 },
        { ...common, id: 'osm:way:200', name: 'Synthetic grocery polygon', geometry, point: { lon: p.lon+.01275, lat: p.lat }, distance_m: 30.74607902 },
    ]
    block.data.count = null
    block.data.counts_by_category = { grocery: mode === 'partial' ? null : block.data.items.length, pharmacy: null, official_stop: null, park: null }
    return response
}

test('grocery source polygons and points share list/map selection; missing categories are not zeros', async ({ page }) => {
    let response
    await page.route('**/api/v1/place-analysis', route => { const r = groceryResponse(route.request().postDataJSON()); if (r.blocks.poi) response = r; return route.fulfill({ json: r }) })
    await page.goto('/analysis'); await choosePoint(page)
    await expect(page.locator('[data-analysis-block="poi"] [role="status"]')).toHaveText('Готово')
    await page.getByRole('tab', { name: 'Что рядом', exact: true }).click()
    await page.getByRole('combobox', { name: 'Категории объектов' }).selectOption({ label: 'Продукты (2)' })
    await expect(page.getByRole('combobox', { name: 'Категории объектов' })).toHaveValue('grocery')
    const row = page.getByRole('button', { name: 'Synthetic grocery polygon 31 м по прямой', exact: true })
    await row.click(); await expect(row).toHaveAttribute('aria-pressed', 'true')
    const marker = page.locator('.pa-map-marker[data-poi-id="osm:way:200"]')
    await expect(marker).toHaveAttribute('aria-pressed', 'true')
    await expect(marker).toHaveAccessibleName('Synthetic grocery polygon · 31 м по прямой')
    await expect(marker).toHaveAttribute('title', 'Synthetic grocery polygon · 31 м по прямой')
    await expect.poll(() => page.evaluate(() => window.__smokeMapIn('.pa-map').getSource('pa-poi').serialize().data.features[0].geometry)).toEqual(response.blocks.poi.data.items[1].geometry)
    await expect.poll(() => page.locator('.pa-map-marker[data-poi-id="osm:way:200"]').evaluate(el => el.style.display)).not.toBe('none')
    await expect(page.locator('.pa-object-details')).toHaveCount(0)
    await page.getByRole('combobox', { name: 'Категории объектов' }).selectOption({ label: 'Аптеки (—)' })
    await expect(page.locator('.pa-found-summary')).toHaveText('В доступных данных объекты не найдены. Покрытие или полнота данных ограничены.')
    await expect(page.getByText('Продукты · 0 в круге', { exact: true })).toHaveCount(0)
    await expect(page.locator('.pa-map-marker')).toHaveCount(0)
    await expect.poll(() => page.evaluate(() => window.__smokeMapIn('.pa-map').getSource('pa-poi').serialize().data.features.length)).toBe(0)
    await page.getByRole('tab', { name: 'Обзор', exact: true }).click()
    await showAnalysisSheet(page, 'collapsed')
    await page.evaluate(({ lon, lat }) =>
        window.__smokeMapIn('.pa-map').jumpTo({ center: [lon, lat], zoom: 14.5 }), response.place.point)
    await page.locator('.pa-map-marker[data-poi-id="osm:node:100"]').click()
    await expect(page.getByRole('button', { name: 'Synthetic grocery point 0 м по прямой', exact: true })).toHaveAttribute('aria-pressed', 'true')
    // Select the actual full source polygon through the map canvas, not its distant marker.
    await showAnalysisSheet(page, 'collapsed')
    const hit = await page.evaluate(p => { const q = window.__smokeMapIn('.pa-map').project([p.lon+.003,p.lat]); return { x: q.x, y: q.y } }, response.place.point)
    await page.locator('.pa-map .maplibregl-canvas').click({ position: hit })
    await expect(row).toHaveAttribute('aria-pressed', 'true')
    await expect(page.getByRole('dialog', { name: 'Подтвердите точку' })).toHaveCount(0)
})

for (const mode of ['zero','partial','error']) {
    test(`grocery ${mode} state is distinct from unavailable categories`, async ({ page }) => {
        await page.route('**/api/v1/place-analysis', route => route.fulfill({ json: groceryResponse(route.request().postDataJSON(), mode) }))
        await page.goto('/analysis'); await choosePoint(page)
        await page.getByRole('tab', { name: 'Что рядом', exact: true }).click()
        if (mode === 'zero') {
            await page.getByRole('combobox', { name: 'Категории объектов' }).selectOption({ label: 'Продукты (0)' })
            await expect(page.locator('.pa-found-summary')).toHaveText('В используемых источниках объекты в круге не найдены.')
            await expect(page.getByText('Проверьте другие категории в фильтре.')).toBeVisible()
            await expect(page.locator('.pa-objects')).toHaveCount(0)
            await expect(page.getByRole('option', { name: 'Продукты (0)', exact: true })).toHaveCount(1)
            await page.getByRole('combobox', { name: 'Категории объектов' }).selectOption({ label: 'Парки и скверы (—)' })
            await expect(page.locator('.pa-found-summary')).toHaveText('Круг вне покрытия выбранных категорий.')
            await page.getByRole('combobox', { name: 'Категории объектов' }).selectOption({ label: 'Все категории' })
            await expect(page.locator('.pa-found-summary')).toHaveText('В доступных данных объекты не найдены. Покрытие или полнота данных ограничены.')
        } else if (mode === 'partial') {
            await page.getByRole('combobox', { name: 'Категории объектов' }).selectOption({ label: 'Продукты (—)' })
            await expect(page.getByRole('status').filter({ hasText: 'Продукты · показано 2 в круге. Данные загружены частично.' })).toBeVisible()
            await expect(page.getByRole('option', { name: 'Продукты (—)', exact: true })).toHaveCount(1)
            await expect(page.locator('.pa-objects > li')).toHaveCount(2)
        } else {
            await expect(page.locator('[data-analysis-block="poi"] [role="status"]')).toHaveText('Ошибка загрузки блока')
            await expect(page.getByText(/объекты в круге не найдены/)).toHaveCount(0)
            await expect(page.locator('.pa-map-marker')).toHaveCount(0)
        }
    })
}
