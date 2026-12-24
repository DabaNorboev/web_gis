import { openMapLayers, showAnalysisSheet } from './support/map-controls.mjs'
import { test, expect } from '@playwright/test'
import { infrastructureResponse, responseFor } from '../frontend/fixtures/place-analysis.mjs'
import { pointReference } from '../frontend/fixtures/point-address-reference.mjs'

test('all categories, icons, numbered summaries and linked map selection', async ({ page }) => {
    const calls = []
    await page.route('**/api/v1/addresses/resolve-point', route => route.fulfill({ json: pointReference() }))
    await page.route('**/api/v1/place-analysis', route => {
        calls.push(route.request().postDataJSON().blocks[0])
        const result = responseFor(route.request().postDataJSON(), { poi: 'READY' })
        if (result.blocks.poi) {
            const data = result.blocks.poi.data, original = data.items[0]
            const spread = (lat) => ({
                point: { lon: original.point.lon, lat },
                geometry: { type: 'Point', coordinates: [original.point.lon, lat] },
            })
            data.items = [
                { ...original, ...spread(original.point.lat + .002), id: 'osm:node:101', category: 'grocery', name: null, address: 'улица Тестовая, 3', distance_m: 163.3972705 },
                { ...original, ...spread(original.point.lat - .002), id: 'osm:node:102', name: 'Аптека', address: null, distance_m: 197.6636655 },
            ]
            data.items.push({ ...original, id: 'official-stop:3', category: 'official_stop', name: 'Остановка', distance_m: 240 })
            data.official_stop_summary = { found_count: 7, source_without_coordinates: 2 }
            result.blocks.poi.availability_by_category = Object.fromEntries(['grocery', 'pharmacy', 'official_stop', 'park'].map(c => [c, { status: 'READY', code: null, message: 'Fixture category ready' }]))
            result.blocks.poi.completeness.by_category.official_stop.status = 'PARTIAL'
            data.count = null
            data.counts_by_category = { grocery: 1, pharmacy: 1, official_stop: null, park: 0 }
        }
        return route.fulfill({ json: result })
    })
    await page.goto('/analysis')
    await expect.poll(() => page.evaluate(() => !!window.__smokeMapIn('.pa-map')?.isStyleLoaded())).toBe(true)
    await page.getByRole('button', { name: 'Точка на карте', exact: true }).focus()
    await page.keyboard.press('Enter'); await page.keyboard.press('Enter')
    await page.getByRole('button', { name: 'Использовать точку', exact: true }).click()
    await expect(page.locator('[data-analysis-block="poi"] [role="status"]')).toHaveText('Готово')
    await page.getByRole('tab', { name: 'Что рядом', exact: true }).click()
    const guide = page.locator('.pa-guide summary')
    await guide.press('Enter')
    await expect(page.getByRole('heading', { name: 'Как читать список объектов' })).toBeVisible()
    await guide.press('Escape')
    await expect(guide).toBeFocused()
    await expect(page.locator('.pa-guide')).not.toHaveAttribute('open')
    const filters = page.getByRole('combobox', { name: 'Категории объектов' })
    await expect(filters.locator('option')).toHaveCount(5)
    await expect(page.locator('.pa-nearby-tools')).toBeVisible()
    expect(await page.locator('.pa-nearby-tools').evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
    await expect(filters).toHaveValue('all')
    await expect(page.locator('.pa-found-summary')).toHaveText('9 объектов в радиусе 500 м · в списке 3')
    await expect(page.locator('.pa-stop-found')).toHaveCount(0)
    await expect(page.getByText(/Покрытие категории:|Полнота категории:|Найдено записей в используемом наборе/)).toHaveCount(0)
    const rows = page.locator('.pa-objects > li')
    await expect(rows).toHaveCount(3)
    await expect(rows.locator('.pa-object__number')).toHaveText(['1', '2', '3'])
    await expect(rows.nth(0).locator('button small')).toHaveText('улица Тестовая, 3')
    await expect(rows.locator('.pa-object__distance')).toHaveText(['163 м по прямой', '198 м по прямой', '240 м по прямой'])
    await expect(page.locator('.pa-map-marker')).toHaveCount(3)
    const redundantWrites = await page.evaluate(() => {
        const map = window.__smokeMapIn('.pa-map')
        const markers = document.querySelectorAll('.pa-map-marker')
        const observer = new MutationObserver(() => {})
        for (const marker of markers) observer.observe(marker, { attributeFilter: ['tabindex', 'hidden'] })
        for (let i = 0; i < 10; i++) map.fire('moveend')
        const count = observer.takeRecords().length
        observer.disconnect()
        return count
    })
    expect(redundantWrites).toBe(0)
    const groceryMarker = page.locator('.pa-map-marker[data-poi-id="osm:node:101"]')
    const pharmacyMarker = page.locator('.pa-map-marker[data-poi-id="osm:node:102"]')
    await expect(rows.nth(0).getByText('Продуктовый магазин', { exact: true })).toBeVisible()
    await expect(groceryMarker).toHaveAccessibleName(/Продуктовый магазин/)
    await expect(groceryMarker.locator('.pa-map-marker__number')).toHaveText('1')
    await expect(pharmacyMarker.locator('.pa-map-marker__number')).toHaveText('2')
    // All three results are points. Highlighting their DOM markers needs no polygon upload.
    await page.evaluate(() => {
        const source = window.__smokeMapIn('.pa-map').getSource('pa-poi')
        const write = source.setData.bind(source)
        window.poiWrites = 0
        source.setData = data => { window.poiWrites++; return write(data) }
    })
    await rows.nth(0).getByRole('button').hover()
    await expect(groceryMarker).toHaveClass(/is-highlighted/)
    await pharmacyMarker.dispatchEvent('pointerenter')
    await expect(rows.nth(1).getByRole('button')).toHaveClass(/is-highlighted/)
    expect(await page.evaluate(() => window.poiWrites)).toBe(0)
    await page.evaluate(() => window.__smokeMapIn('.pa-map').jumpTo({ center: [92.97, 56.05], zoom: 16 }))
    await expect(page.getByText('За пределами видимой карты · 3', { exact: false })).toBeVisible()
    await rows.nth(0).getByRole('button').click()
    await expect(page.getByText('За пределами видимой карты · 3', { exact: false })).toHaveCount(0)
    await expect(groceryMarker).toHaveAttribute('tabindex', '0')
    await expect(rows.nth(0).locator('button')).toHaveAttribute('aria-pressed', 'true')
    await expect(page.locator('.pa-object-details')).toHaveCount(0)
    await expect(page.locator('.pa-map-marker[data-poi-id="osm:node:101"]')).toHaveAttribute('aria-pressed', 'true')
    await page.locator('.pa-map-marker[data-poi-id="osm:node:102"]').evaluate(el => el.click())
    await expect(filters).toHaveValue('all')
    await expect(rows.nth(1).locator('button')).toHaveAttribute('aria-pressed', 'true')
    await page.getByRole('combobox', { name: 'Категории объектов' }).selectOption({ label: 'Аптеки (1)' })
    await expect(rows).toHaveCount(1)
    await expect(rows.locator('.pa-object__number')).toHaveText('1')
    await expect(page.locator('.pa-map-marker')).toHaveCount(1)
    await filters.selectOption('all')
    await expect(rows).toHaveCount(3)
    const panel = page.getByRole('tabpanel', { name: 'Что рядом', exact: true })
    const settings = panel.getByRole('button', { name: 'Выбрать категории', exact: true })
    await settings.press('Enter')
    await expect(settings).toHaveAttribute('aria-expanded', 'true')
    const categories = panel.getByRole('group', { name: 'Показывать категории POI' })
    const pharmacy = categories.getByRole('checkbox', { name: 'Аптеки', exact: true })
    const grocery = categories.getByRole('checkbox', { name: 'Продукты', exact: true })
    const stops = categories.getByRole('checkbox', { name: /Остановки/ })
    const parks = categories.getByRole('checkbox', { name: /Парки и скверы/ })
    await expect(settings).toBeFocused()
    await page.keyboard.press('Tab')
    await expect(categories.getByRole('button', { name: 'Все', exact: true })).toBeFocused()
    await expect(categories.getByRole('checkbox', { checked: true })).toHaveCount(4)
    await page.locator('.pa-map-marker[data-poi-id="osm:node:102"]').evaluate(el => el.click())
    await pharmacy.uncheck()
    await parks.uncheck()
    await expect(rows).toHaveCount(2)
    await expect(rows.getByText('Аптека', { exact: true })).toHaveCount(0)
    await expect(page.locator('.pa-map-marker')).toHaveCount(2)
    await expect(rows.getByRole('button', { pressed: true })).toHaveCount(0)
    await page.getByRole('tab', { name: 'Обзор', exact: true }).click()
    await expect(page.locator('.pa-map-marker')).toHaveCount(2)
    await expect(categories).toHaveCount(0)
    await openMapLayers(page)
    const layers = page.getByRole('complementary', { name: 'Слои карты' })
    const expandObjects = layers.getByRole('button', { name: 'Категории объектов на карте' })
    await expect(expandObjects).toHaveAttribute('aria-expanded', 'false')
    await expandObjects.click()
    const mapCategories = layers.getByRole('group', { name: 'Объекты на карте' })
    const mapGrocery = mapCategories.getByRole('checkbox', { name: 'Магазины' })
    const master = layers.getByRole('checkbox', { name: 'Объекты рядом' })
    await expect(mapGrocery).toBeChecked()
    await expect(expandObjects.locator('.pa-layer-count')).toHaveText('2/2')
    await mapGrocery.uncheck()
    await expect(expandObjects.locator('.pa-layer-count')).toHaveText('1/2')
    await expect(master).toHaveJSProperty('indeterminate', true)
    await expect(page.locator('.pa-map-marker')).toHaveCount(1)
    await expect(page.locator('.pa-card__counts dt')).toHaveText(['Остановки', 'Продукты'])
    await mapGrocery.press('Escape')
    await expect(layers).toBeHidden()
    await page.getByRole('tab', { name: 'Что рядом', exact: true }).click()
    await expect(rows).toHaveCount(2)
    await expect(page.getByText('Скрыто на карте в меню «Слои карты» · 1')).toBeVisible()
    await expect(grocery).toBeChecked()
    await openMapLayers(page)
    await master.press('Space')
    await expect(master).toBeChecked()
    await expect(page.locator('.pa-map-marker')).toHaveCount(2)
    await master.press('Space')
    await expect(mapCategories.getByRole('checkbox', { checked: true })).toHaveCount(0)
    await expect(page.locator('.pa-map-marker')).toHaveCount(0)
    await expect(rows).toHaveCount(2)
    await master.press('Space')
    await master.press('Escape')
    await expect(pharmacy).not.toBeChecked()
    await grocery.uncheck()
    await stops.uncheck()
    await expect(page.locator('.pa-found-summary')).toContainText('Все категории скрыты')
    await expect(page.locator('.pa-map-marker')).toHaveCount(0)
    await pharmacy.check()
    await expect(rows).toHaveCount(1)
    await expect(page.locator('.pa-map-marker[data-poi-id="osm:node:102"]')).toHaveCount(1)
    expect(calls.sort()).toEqual(['air', 'poi', 'satellite']) // Filtering and selecting never reload blocks.
})

test('dense map groups let users scroll, choose an object and split groups by zooming', async ({ page }) => {
    let point
    await page.route('**/api/v1/addresses/resolve-point', route => route.fulfill({ json: pointReference() }))
    await page.route('**/api/v1/place-analysis', route => {
        const result = responseFor(route.request().postDataJSON(), { poi: 'READY' })
        if (result.blocks.poi) {
            const { data } = result.blocks.poi
            const example = data.items[0]
            point = example.point
            data.items = Array.from({ length: 60 }, (_, index) => {
                const lon = example.point.lon + (index < 30 ? 0 : .00024)
                return {
                    ...example, id: `osm:node:${200 + index}`, name: `Аптека №${index + 1}`, distance_m: 100.74607902,
                    point: { lon, lat: example.point.lat }, geometry: { type: 'Point', coordinates: [lon, example.point.lat] },
                }
            })
            data.count = data.counts_by_category.pharmacy = data.items.length
        }
        return route.fulfill({ json: result })
    })
    await page.goto('/analysis')
    await page.getByRole('button', { name: 'Точка на карте', exact: true }).press('Enter')
    await page.keyboard.press('Enter')
    await page.getByRole('button', { name: 'Использовать точку', exact: true }).click()
    await showAnalysisSheet(page, 'collapsed')
    const group = page.getByRole('button', { name: 'Аптеки в группе: 60', exact: true })
    await expect(group).toBeVisible()
    await expect(page.locator('.pa-map-marker:visible')).toHaveCount(0)
    await group.press('Enter')
    const list = page.getByRole('region', { name: 'Объекты в группе', exact: true })
    await expect(list.getByRole('heading')).toBeFocused()
    const settings = page.getByRole('button', { name: 'Настройки', exact: true })
    await settings.click()
    const grouping = page.getByRole('checkbox', { name: 'Группировать объекты на карте' })
    await expect(grouping).toBeChecked()
    await grouping.uncheck()
    await expect(group).toHaveCount(0)
    await expect(list).toHaveCount(0)
    await expect(page.locator('.pa-map-marker:visible')).toHaveCount(60)
    await grouping.check()
    await settings.click()
    await group.press('Enter')
    await expect(list.locator('li')).toHaveCount(60)
    await expect(list.getByRole('button', { name: 'Аптека №1 101 м по прямой', exact: true })).toBeVisible()
    await expect.poll(() => list.locator('ul').evaluate(el => el.clientHeight > 0 && el.scrollHeight > el.clientHeight)).toBe(true)
    await list.getByRole('heading').press('Escape')
    await expect(group).toBeFocused()
    await group.click()
    const last = list.getByRole('button', { name: /Аптека №60/ })
    await last.scrollIntoViewIfNeeded()
    const zoom = () => page.evaluate(() => window.__smokeMapIn('.pa-map').getZoom())
    const before = await zoom()
    await last.click()
    await expect(list).toHaveCount(0)
    await expect(page.locator('.pa-objects [data-poi-id="osm:node:259"] > button')).toHaveAttribute('aria-pressed', 'true')

    const chosen = page.locator('.pa-map-marker[data-poi-id="osm:node:259"]')
    await expect(chosen).toBeVisible()
    await expect(chosen.locator('.pa-map-marker__caption')).toHaveText('Аптека №60 · 101 м по прямой')
    await expect.poll(zoom).toBeGreaterThan(before)
    await page.getByRole('button', { name: 'К области анализа' }).press('Enter')
    await expect(chosen).toHaveAttribute('aria-pressed', 'false')
    await showAnalysisSheet(page, 'collapsed')
    await page.evaluate(({ lon, lat }) => window.__smokeMapIn('.pa-map').jumpTo({ center: [lon + .00012, lat], zoom: 18 }), point)
    await expect(group).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Аптеки в группе: 30', exact: true })).toHaveCount(2)
})

test('coincident groups keep their category and stay in the analysis area when zoomed out', async ({ page }) => {
    await page.route('**/api/v1/addresses/resolve-point', route => route.fulfill({ json: pointReference() }))
    await page.route('**/api/v1/place-analysis', route => {
        const result = responseFor(route.request().postDataJSON(), { poi: 'READY' })
        const data = result.blocks.poi?.data
        if (data) {
            const anchor = result.place.point
            data.items = ['pharmacy', 'grocery', 'pharmacy', 'grocery'].map((category, index) => ({
                ...data.items[0], category, id: `osm:node:${300 + index}`, point: anchor,
                geometry: { type: 'Point', coordinates: [anchor.lon, anchor.lat] },
            }))
            data.count = data.items.length
            data.counts_by_category = { ...data.counts_by_category, pharmacy: 2, grocery: 2 }
        }
        return route.fulfill({ json: result })
    })
    await page.goto('/')
    await page.getByRole('button', { name: 'Точка на карте', exact: true }).press('Enter')
    await page.locator('.pa-map').press('Enter')
    await page.getByRole('button', { name: 'Использовать точку', exact: true }).press('Enter')
    await showAnalysisSheet(page, 'collapsed')
    const groups = page.locator('.pa-map-poi-group')
    await expect(groups).toHaveCount(2)
    await expect(groups.filter({ hasText: '2' })).toHaveCount(2)
    await expect(groups.filter({ visible: true })).toHaveCount(2)
    await page.evaluate(() => window.__smokeMapIn('.pa-map').jumpTo({ zoom: 11 }))
    const visualCenters = () => groups.evaluateAll(nodes => {
        const map = window.__smokeMapIn('.pa-map')
        const ring = map.getSource('pa-radius').serialize().data.geometry.coordinates[0].map(point => map.project(point))
        const mapRect = map.getContainer().getBoundingClientRect()
        return nodes.map(node => {
            const rect = node.getBoundingClientRect()
            const x = rect.left + rect.width / 2 - mapRect.left
            return x >= Math.min(...ring.map(point => point.x)) && x <= Math.max(...ring.map(point => point.x))
        })
    })
    await expect.poll(visualCenters).toEqual([true, true])
    for (const category of ['pharmacy', 'grocery']) {
        await groups.and(page.locator(`[data-poi-group-category="${category}"]`)).press('Enter')
        const list = page.getByRole('region', { name: 'Объекты в группе', exact: true })
        await expect(list.locator('li')).toHaveCount(2)
        await list.getByRole('heading').press('Escape')
    }
})

test('the category catalog synchronizes the overview and nearby rings, list and map', async ({ page }) => {
    await page.route('**/api/v1/addresses/resolve-point', route => route.fulfill({ json: pointReference() }))
    await page.route('**/api/v1/place-analysis', route => {
        const result = responseFor(route.request().postDataJSON(), { poi: 'READY' })
        const block = result.blocks.poi
        if (block) {
            block.method_version = 'poi-v4-geography-source-geometry-education'
            const { data } = block
            for (const [category, name, id] of [
                ['school', 'Тестовая школа', 'osm:node:115'],
                ['kindergarten', 'Тестовый детский сад', 'osm:node:116'],
            ]) {
                data.items.push({ ...data.items[0], id, category, name })
                block.coverage.by_category[category] = block.coverage.by_category.park
                block.completeness.by_category[category] = block.completeness.by_category.park
                data.counts_by_category[category] = 1
                data.count++
            }
        }
        return route.fulfill({ json: result })
    })
    const choosePoint = async () => {
        await page.getByRole('button', { name: 'Точка на карте', exact: true }).press('Enter')
        await page.keyboard.press('Enter')
        await page.getByRole('button', { name: 'Использовать точку', exact: true }).click()
    }
    await page.goto('/')
    await choosePoint()
    const overview = page.locator('.pa-card__counts')
    const ring = page.locator('.pa-poi-ring')
    const defaults = ['Остановки', 'Продукты', 'Аптеки', 'Парки и скверы', 'Школы', 'Детские сады']
    await expect(overview.locator('dt')).toHaveText(defaults)
    await expect(page.getByText('Категории выключены.', { exact: false })).toHaveCount(0)
    const initialTotal = Number(await ring.textContent())
    const school = page.locator('.pa-map-marker--school')
    const kindergarten = page.locator('.pa-map-marker--kindergarten')
    await expect(school).toHaveCount(1)
    await expect(kindergarten).toHaveCount(1)
    await page.getByRole('tab', { name: 'Что рядом', exact: true }).click()
    const filters = page.getByRole('combobox', { name: 'Категории объектов' })
    await expect(filters.getByRole('option', { name: 'Школы (1)', exact: true })).toHaveCount(1)
    await expect(filters.getByRole('option', { name: 'Детские сады (1)', exact: true })).toHaveCount(1)
    const settings = page.getByRole('button', { name: 'Выбрать категории', exact: true })
    await expect(settings).toBeVisible()
    await expect(settings).toHaveAttribute('aria-expanded', 'false')
    expect((await settings.boundingBox()).x).toBeGreaterThan((await filters.boundingBox()).x)
    await settings.press('Enter')
    const catalog = page.getByRole('group', { name: 'Показывать категории POI' })
    await expect(catalog.getByRole('checkbox')).toHaveCount(15)
    await expect(catalog.getByRole('checkbox', { name: /Медучреждения/ })).toBeDisabled()
    const nearby = page.getByRole('region', { name: 'Распределение объектов по категориям' })
    await expect(nearby.locator('.pa-poi-ring')).toHaveText(String(initialTotal))
    await expect(catalog.getByRole('checkbox', { checked: true })).toHaveCount(6)
    const schools = catalog.getByRole('checkbox', { name: 'Школы', exact: true })
    await schools.press('Escape')
    await expect(settings).toHaveAttribute('aria-expanded', 'false')
    await expect(settings).toBeFocused()
    await expect(catalog).toBeHidden()
    await settings.press('Space')
    await expect(school).toHaveCount(1)
    await expect(kindergarten).toHaveCount(1)
    await expect(page.locator('.pa-objects')).toContainText('Тестовая школа')
    await expect(page.locator('.pa-objects')).toContainText('Тестовый детский сад')
    await schools.uncheck()
    await expect(filters.getByRole('option', { name: 'Школы (1)', exact: true })).toHaveCount(0)
    await expect(school).toHaveCount(0)
    await expect(kindergarten).toHaveCount(1)
    await expect(page.locator('.pa-objects')).not.toContainText('Тестовая школа')
    await expect(nearby.locator('option')).toHaveText(['Все выбранные', /^Остановки /, /^Продукты /, /^Аптеки /, /^Парки и скверы /, /^Детские сады /])
    await expect(nearby.locator('.pa-poi-ring')).toHaveText(String(initialTotal - 1))
    await page.getByRole('tab', { name: 'Обзор', exact: true }).click()
    await expect(overview.locator('dt')).toHaveText(['Остановки', 'Продукты', 'Аптеки', 'Парки и скверы', 'Детские сады'])
    await expect(ring).toHaveText(String(initialTotal - 1))
    await page.reload()
    await choosePoint()
    await expect(overview.locator('dt')).toHaveText(['Остановки', 'Продукты', 'Аптеки', 'Парки и скверы', 'Детские сады'])
})

test('grouped infrastructure presets preserve identities, access, finance split and saved choices', async ({ page }) => {
    const calls = []
    await page.route('**/api/v1/addresses/resolve-point', route => route.fulfill({ json: pointReference() }))
    await page.route('**/api/v1/place-analysis', route => {
        calls.push(route.request().postDataJSON().blocks[0])
        return route.fulfill({ json: infrastructureResponse(route.request().postDataJSON()) })
    })
    await page.goto('/')
    await page.getByRole('button', { name: 'Точка на карте', exact: true }).press('Enter')
    await page.locator('.pa-map').press('Enter')
    await page.getByRole('button', { name: 'Использовать точку', exact: true }).click()
    await page.getByRole('tab', { name: 'Что рядом' }).click()
    const settings = page.getByRole('button', { name: 'Выбрать категории' })
    await settings.click()
    const catalog = page.getByRole('group', { name: 'Показывать категории POI' })
    const groups = catalog.locator('fieldset')
    await expect(groups).toHaveCount(6)
    expect(await catalog.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
    const boxes = await groups.evaluateAll(nodes => nodes.map(node => node.getBoundingClientRect().toJSON()))
    if (boxes[0].y === boxes[1].y) {
        expect(boxes[1].x).toBeGreaterThan(boxes[0].x)
        await expect(groups.nth(0).locator('input')).toHaveCount(4)
        await expect(groups.nth(1).locator('input')).toHaveCount(4)
    }
    await catalog.getByRole('button', { name: 'Закрыть выбор категорий' }).click()
    await expect(catalog).toBeHidden()
    await expect(settings).toBeFocused()
    await settings.click()
    await expect(catalog.getByRole('checkbox', { checked: true })).toHaveCount(6)
    const filters = catalog.getByRole('checkbox')
    await expect(filters).toHaveCount(15)
    await expect(catalog.getByRole('checkbox', { name: /МФЦ/ })).toBeEnabled()
    await catalog.getByRole('button', { name: 'Снять выбор' }).click()
    for (const filter of await filters.all()) {
        await filter.check()
        await expect(catalog.getByRole('checkbox', { checked: true })).toHaveCount(1)
        await filter.uncheck()
        await expect(catalog.getByRole('checkbox', { checked: true })).toHaveCount(0)
    }
    await catalog.getByRole('button', { name: 'Все', exact: true }).click()
    await expect(catalog.getByRole('checkbox', { checked: true })).toHaveCount(15)
    await expect(page.locator('.pa-objects > li')).toHaveCount(4)
    await expect(page.locator('.pa-poi-ring')).toHaveText('4')
    await expect(page.getByText('Банки · 1, банкоматы · 1')).toBeVisible()
    await expect(page.getByText('Частный доступ')).toBeVisible()
    await expect(page.locator('.pa-map-marker[data-poi-id="osm:node:11"]')).toHaveCount(1)
    await page.getByRole('combobox', { name: 'Категории объектов' }).selectOption({ label: 'Спорт (1)' })
    await expect(page.locator('.pa-objects')).toContainText('Спорткомплекс')
    await expect(page.locator('.pa-map-marker--sport')).toHaveCount(1)
    await catalog.getByRole('button', { name: 'Снять выбор' }).click()
    await expect(page.locator('.pa-objects')).toHaveCount(0)
    await catalog.getByRole('button', { name: 'По умолчанию' }).click()
    await expect(catalog.getByRole('checkbox', { checked: true })).toHaveCount(6)
    await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('placelens:poi-categories:v1')))).toHaveLength(6)
    expect(calls.sort()).toEqual(['air', 'poi', 'satellite'])
})
