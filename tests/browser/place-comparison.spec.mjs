import { test, expect } from '@playwright/test'
import { normalized, responseFor } from '../frontend/fixtures/place-analysis.mjs'
import { enableVegetation } from './support/map-controls.mjs'
import { addressObject, places, searchResponse } from './fixtures.mjs'
import { pointReference } from '../frontend/fixtures/point-address-reference.mjs'

function addressResponse(id) {
    const place = { ...places.a, id, lon: .4, lat: .5 }
    return { address: { id, label: place.label, object: addressObject(place), bounds: [.4, .5, .4, .5],
        source: 'OpenStreetMap', dataset_import_id: 1, observed_at: null, source_updated_at: null, reason: 'Synthetic' },
    capabilities: { resolver_version: 1, selected_profile_version: 1 } }
}

const compare = page => page.getByRole('region', { name: 'Сравнение двух мест' })
const side = (page, label) => compare(page).getByRole('article').filter({ has: page.getByRole('heading', { name: label, exact: true }) })

async function chooseA(page) {
    await page.goto('/')
    await expect.poll(() => page.evaluate(() => !!window.__smokeMapIn('.pa-map')?.isStyleLoaded())).toBe(true)
    await page.getByRole('button', { name: 'Точка на карте', exact: true }).press('Enter')
    await page.keyboard.press('Enter')
    await page.getByRole('button', { name: 'Использовать точку', exact: true }).press('Enter')
    await expect(page.getByRole('button', { name: 'Сравнить с другим местом' })).toBeVisible()
}

async function setup(page) {
    await enableVegetation(page)
    await page.route('**/api/v1/addresses/resolve-point', route => route.fulfill({ json: pointReference() }))
    const calls = []
    await page.route('**/api/v1/place-analysis', route => {
        const input = normalized(route.request().postDataJSON())
        calls.push(input)
        return route.fulfill({ json: responseFor(input, { poi: 'READY', satellite: 'READY', air: 'READY' }) })
    })
    return calls
}

async function chooseBPoint(page, lon) {
    await compare(page).getByRole('button', { name: 'Место Б на карте' }).click()
    await page.evaluate(lon => window.__smokeMapIn('.pa-map').jumpTo({ center: [lon, 56.017], zoom: 12 }), lon)
    await page.locator('.pa-map').press('Enter')
}

test('reuses A, inherits its eligible date, switches map side, and edits B independently', async ({ page }, info) => {
    if (info.project.name === 'phone-320') await page.setViewportSize({ width: 320, height: 500 })
    const calls = await setup(page)
    await chooseA(page)
    await page.getByRole('tab', { name: 'Растительность', exact: true }).click()
    await page.getByRole('combobox', { name: 'Дата снимка' }).selectOption('2024-08-15')
    await page.getByRole('tab', { name: 'Обзор', exact: true }).click()
    await page.getByRole('button', { name: 'Сравнить с другим местом' }).click()
    await expect(side(page, 'Место А')).toContainText('0,44')
    const before = calls.length

    await chooseBPoint(page, 92.92)
    await page.getByRole('button', { name: 'Использовать точку для Б' }).press('Enter')
    await expect(side(page, 'Место Б')).toContainText('0,44')
    await expect.poll(() => calls.slice(before).filter(r => r.place.lon > 92.91).length).toBe(3)
    expect(calls.slice(before).every(r => r.place.lon > 92.91)).toBe(true)
    expect(calls.slice(before).every(r => r.radius_m === 500 && r.date === '2024-08-15')).toBe(true)
    await expect(side(page, 'Место Б').getByRole('button', { name: 'Показать Б на карте' })).toHaveAttribute('aria-pressed', 'true')
    await expect.poll(() => page.evaluate(() => window.__smokeMapIn('.pa-map').getCenter().lng)).toBeGreaterThan(92.90)

    const radius = side(page, 'Место Б').getByRole('spinbutton', { name: 'Радиус Б, м' })
    await radius.fill('750')
    await radius.press('Tab')
    await expect(compare(page)).toContainText('Радиусы различаются.')
    await expect(side(page, 'Место А').getByRole('spinbutton', { name: 'Радиус А, м' })).toHaveValue('500')
    await expect(page.getByRole('button', { name: 'Радиус А 500 м', exact: true })).toBeVisible()
    await side(page, 'Место Б').getByRole('combobox', { name: 'Дата снимка Б' }).selectOption('2024-05-07')
    await expect(side(page, 'Место Б')).toContainText('0,31')
    await expect(side(page, 'Место А')).toContainText('0,44')
    await expect(compare(page)).toContainText('Даты снимков различаются.')
    await page.getByRole('button', { name: 'Слои карты', exact: true }).press('Enter')
    await expect(page.getByRole('checkbox', { name: 'Радиус анализа (750 м)', exact: true })).toBeVisible()
    await page.getByRole('button', { name: 'Слои карты', exact: true }).press('Enter')
    expect(calls.slice(before).every(r => r.place.lon > 92.91)).toBe(true)

    const a = await side(page, 'Место А').boundingBox(), b = await side(page, 'Место Б').boundingBox()
    expect(info.project.name.startsWith('phone') ? b.y > a.y : b.x > a.x).toBe(true)
    await side(page, 'Место А').getByRole('button', { name: 'Показать А на карте' }).click()
    await expect.poll(() => page.evaluate(() => window.__smokeMapIn('.pa-map').getCenter().lng)).toBeLessThan(92.90)
    await compare(page).getByRole('button', { name: 'Закрыть' }).click()
    await expect(page.getByRole('tab', { name: 'Обзор', exact: true })).toBeVisible()
})

test('an out-of-coverage B does not alter A and a local address can replace the draft', async ({ page }) => {
    const calls = await setup(page)
    await page.route('**/api/v1/place-analysis/selection', route => {
        const input = route.request().postDataJSON()
        return input.lon > 92.95 ? route.fulfill({ status: 422, json: { code: 'OUTSIDE_SERVICE_AREA' } }) : route.fallback()
    })
    await page.route('**/api/v1/addresses/search?*', route => route.fulfill({ json: searchResponse(new URL(route.request().url()).searchParams.get('q')) }))
    await page.route('**/api/v1/addresses/*', route => {
        const id = decodeURIComponent(new URL(route.request().url()).pathname.split('/').at(-1))
        if (!id.startsWith('osm:')) return route.fallback()
        return route.fulfill({ json: addressResponse(id) })
    })
    await chooseA(page)
    await page.getByRole('button', { name: 'Сравнить с другим местом' }).click()
    await expect(side(page, 'Место А')).toContainText('Всего: 1')
    await expect.poll(() => calls.length).toBe(3)
    const before = calls.length
    await chooseBPoint(page, 93.01)
    await expect(page.getByText('Точку для анализа можно выбрать только в пределах Красноярска.')).toBeVisible()
    expect(calls.length).toBe(before)
    await page.locator('.pa-pick-hint').getByRole('button', { name: 'Отмена' }).click()
    await compare(page).getByRole('button', { name: 'Выбрать адрес Б' }).click()
    const search = compare(page).getByRole('combobox', { name: 'Поиск адреса места Б' })
    await search.fill('Тестовая улица, 1')
    await search.press('Enter')
    await compare(page).getByRole('option').first().getByRole('button').click()
    await expect(side(page, 'Место Б')).toContainText('Всего: 1')
    await expect(side(page, 'Место А')).toContainText('Всего: 1')
    expect(calls.slice(before).every(r => r.place.kind === 'address')).toBe(true)
})


test('using an address reference from the B draft keeps the first analysis', async ({ page }) => {
    const calls = await setup(page)
    await page.route('**/api/v1/addresses/osm%3Away%3A1', route => route.fulfill({ json: addressResponse('osm:way:1') }))
    await chooseA(page)
    await page.getByRole('button', { name: 'Сравнить с другим местом' }).click()
    await expect.poll(() => calls.length).toBe(3)
    await chooseBPoint(page, 92.92)
    await page.getByRole('button', { name: 'Использовать адрес', exact: true }).click()
    await expect(side(page, 'Место Б')).toContainText('Всего: 1')
    await expect(side(page, 'Место А')).toContainText('Всего: 1')
    await expect.poll(() => calls.length).toBe(6)
    expect(calls.slice(3).every(r => r.place.kind === 'address' && r.place.address_id === 'osm:way:1')).toBe(true)
    expect(new URL(page.url()).search).toBe('')
})

test('editing the B search cancels the previous address check, even if its answer is delivered', async ({ page }) => {
    const calls = await setup(page)
    await page.route('**/api/v1/addresses/search?*', route => route.fulfill({ json: searchResponse(new URL(route.request().url()).searchParams.get('q')) }))
    await page.route('**/api/v1/addresses/osm%3Away%3A101', route => route.fulfill({ json: addressResponse(places.a.id) }))
    let release
    const held = new Promise(resolve => { release = resolve })
    await page.route('**/api/v1/place-analysis/selection', async route => {
        if (route.request().postDataJSON().lon !== .4) return route.fallback()
        await held
        await route.fulfill({ json: { status: 'INSIDE' } })
    })
    await page.addInitScript(() => {
        const fetch = window.fetch.bind(window)
        window.fetch = async (url, options) => {
            if (url !== '/api/v1/place-analysis/selection' || JSON.parse(options.body).lon !== .4) return fetch(url, options)
            const response = await fetch(url, { ...options, signal: undefined })
            window.delayedCoverage = { delivered: true, cancelled: options.signal.aborted }
            return response
        }
    })
    try {
        await chooseA(page)
        await page.getByRole('button', { name: 'Сравнить с другим местом' }).click()
        await expect.poll(() => calls.length).toBe(3)
        await compare(page).getByRole('button', { name: 'Выбрать адрес Б' }).click()
        const input = compare(page).getByRole('combobox', { name: 'Поиск адреса места Б' })
        await input.fill('Тестовая улица, 1')
        await input.press('Enter')
        const request = page.waitForRequest(item => item.url().endsWith('/place-analysis/selection') && item.postDataJSON().lon === .4)
        await compare(page).getByRole('option').getByRole('button').click()
        await request
        await input.fill('Новая улица, 3')
        release()
        await expect.poll(() => page.evaluate(() => window.delayedCoverage)).toEqual({ delivered: true, cancelled: true })
        await expect(input).toHaveValue('Новая улица, 3')
        await expect(side(page, 'Место Б')).toHaveCount(0)
        expect(calls).toHaveLength(3)
    } finally { release() }
})

test('map filters follow the shown side and opening a POI from A returns to its list', async ({ page }) => {
    await setup(page)
    await page.route('**/api/v1/place-analysis', route => {
        const request = normalized(route.request().postDataJSON())
        const result = responseFor(request, { poi: 'READY', satellite: 'READY', air: 'READY' })
        const block = result.blocks.poi
        if (block && request.place.lon > 92.91) {
            block.method_version = 'poi-v4-geography-source-geometry-education'
            block.data.items.push({ ...block.data.items[0], id: 'osm:node:115', category: 'school', name: 'Школа места Б' })
            block.data.counts_by_category.school = 1
            block.data.counts_by_category.kindergarten = 0
            block.data.count = 2
            for (const category of ['school', 'kindergarten']) {
                block.coverage.by_category[category] = block.coverage.by_category.park
                block.completeness.by_category[category] = block.completeness.by_category.park
            }
        }
        return route.fulfill({ json: result })
    })
    await chooseA(page)
    await page.getByRole('button', { name: 'Сравнить с другим местом' }).click()
    await chooseBPoint(page, 92.92)
    await page.getByRole('button', { name: 'Использовать точку для Б' }).press('Enter')
    const school = page.locator('.pa-map-marker--school')
    await expect(school).toHaveCount(1)
    const layers = page.getByRole('button', { name: 'Слои карты', exact: true })
    await layers.press('Enter')
    const categories = page.getByRole('button', { name: 'Категории объектов на карте' })
    if (await categories.getAttribute('aria-expanded') === 'false') await categories.press('Enter')
    const schoolSwitch = page.getByRole('group', { name: 'Объекты на карте' }).getByRole('checkbox', { name: 'Школы', exact: true })
    await schoolSwitch.uncheck()
    await expect(school).toHaveCount(0)
    await schoolSwitch.check()
    await expect(school).toHaveCount(1)
    await layers.press('Enter')
    await side(page, 'Место А').getByRole('button', { name: 'Показать А на карте' }).click()
    await expect(school).toHaveCount(0)
    await page.locator('.pa-map-marker--pharmacy').evaluate(marker => marker.click())
    await expect(compare(page)).toHaveCount(0)
    await expect(page.getByRole('tab', { name: 'Что рядом' })).toHaveAttribute('aria-selected', 'true')
    await expect(page.locator('.pa-objects').getByRole('button', { pressed: true })).toContainText('Synthetic API pharmacy')
})
