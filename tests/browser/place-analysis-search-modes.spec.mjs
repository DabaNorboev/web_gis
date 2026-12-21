import { enablePlaceComparison, enableVegetation, openMapLayers, showAnalysisSheet, startPointSelection } from './support/map-controls.mjs'
import { test, expect } from '@playwright/test'
import { fixtures, point, preview, switchAddressMode } from './support/geocoding.mjs'
import { pointReference } from '../frontend/fixtures/point-address-reference.mjs'
import { searchResponse, places, addressObject } from './fixtures.mjs'
import { responseFor } from '../frontend/fixtures/place-analysis.mjs'
import { envelope } from '../frontend/fixtures/geocoding.mjs'

test.beforeEach(async ({ page }) => enableVegetation(page))

const mode = page => page.getByRole('button', { name: 'Режим поиска', exact: true })
const input = page => page.getByRole('combobox', { name: 'Поиск адреса' })
const ready = page => page.locator('[data-analysis-block="poi"]').getByRole('status')
const addressMarker = (page, id) => page.locator(`.pa-address-marker[data-address-id="${id}"]`)
const addressFeatures = page => page.evaluate(() =>
    window.__smokeMapIn('.pa-map')?.getSource('pa-address-preview')?.serialize().data.features ?? [])
function resolved(id) {
    const p = Object.values(places).find(p => p.id === id) ?? { ...places.a, id }
    return { address: { id, label: p.label, object: addressObject({ ...p, lon: .4, lat: .5 }), bounds: [.4, .5, .4, .5], source: 'OpenStreetMap', dataset_import_id: 1, observed_at: null, source_updated_at: null, reason: 'Synthetic' }, capabilities: { resolver_version: 1, selected_profile_version: 1 } }
}
async function local(page) {
    const f = await fixtures(page), resolutions = []
    await page.route('**/api/v1/place-analysis/address-search', route => route.fulfill({ json: searchResponse(route.request().postDataJSON().q) }))
    await page.route('**/api/v1/place-analysis/address-resolve', route => {
        const id = route.request().postDataJSON().address_id; resolutions.push(id)
        return route.fulfill({ json: resolved(id) })
    })
    // The fixture response must echo the resolver point for v1 address analysis.
    await page.route('**/api/v1/place-analysis', route => {
        const req = route.request().postDataJSON()
        if (req.place.kind !== 'address' || req.analysis_version === 2) return route.fallback()
        f.requests.push(req)
        return route.fulfill({ json: responseFor(req, { poi: 'READY' }) })
    })
    return { ...f, resolutions }
}
test('compact mode menu returns focus and an empty local result offers one disclosed external search', async ({ page }) => {
    const mobile = page.viewportSize().width <= 820
    await page.setViewportSize(mobile ? { width: 320, height: 500 } : { width: 1440, height: 900 })
    const f = await local(page)
    await page.goto('/')
    const toggle = mode(page)
    const searchOptions = page.getByRole('group', { name: 'Поиск адреса', exact: true })
    const localOption = searchOptions.getByRole('button', { name: 'Локальный поиск', exact: true })
    await expect(searchOptions).toBeHidden()
    await input(page).focus()
    await page.keyboard.press('Tab')
    await expect(toggle).toBeFocused()
    await page.keyboard.press('Enter')
    await page.keyboard.press('Tab')
    await expect(localOption).toBeFocused()
    await expect(localOption).toHaveAttribute('aria-pressed', 'true')
    await page.keyboard.press('Escape')
    await expect(searchOptions).toBeHidden()
    await expect(toggle).toBeFocused()

    await point(page)
    await expect(ready(page)).toHaveText('Готово')
    const analyses = f.requests.length
    const query = 'Синтетическая 10'
    await input(page).fill(query)
    const fallback = page.getByRole('button', { name: 'Попробовать внешний поиск', exact: true })
    await expect(fallback).toBeVisible()
    await expect(fallback).toHaveAccessibleDescription('Текст запроса будет передан Geoapify.')
    expect(f.calls).toHaveLength(0)
    await fallback.click()
    await expect(input(page)).toBeFocused()
    await expect(input(page)).toHaveValue(query)
    await expect(input(page)).toHaveAccessibleDescription(/Текст запроса передаётся сервису/)
    await expect(page.getByRole('listbox', { name: 'Адреса Geoapify' })).toBeVisible()
    expect(f.calls.map(({ op, req }) => [op, req.mode, req.q])).toEqual([['search', 'search', query]])
    await expect(ready(page)).toHaveText('Готово')
    expect(f.requests).toHaveLength(analyses)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
})

test('local starts by default; explicit OSM object uses v1 and mode preserves text, place and ready results', async ({ page }) => {
    const f = await local(page); await page.goto('/')
    await expect(mode(page)).toHaveAttribute('title', 'Режим поиска · локальный')
    await openMapLayers(page)
    const categories = page.getByRole('button', { name: 'Категории объектов на карте' })
    await expect(categories).toHaveCount(0)
    await page.getByRole('button', { name: 'Слои карты', exact: true }).click()
    await input(page).fill('Тестовая улица, 1')
    const marker = addressMarker(page, places.a.id)
    await expect(marker).toHaveText('')
    await expect(marker).toHaveAccessibleName('Тестовая улица, 1 · на карте')
    await expect(page.locator('.pa-search-fields')).not.toContainText('OpenStreetMap')
    await expect.poll(() => page.evaluate(() => window.__smokeMapIn('.pa-map')?.getZoom())).toBeLessThanOrEqual(16.5)
    expect(f.requests).toHaveLength(0)
    await page.getByRole('button', { name: 'Тестовая улица, 1', exact: true }).click()
    await expect(ready(page)).toHaveText('Готово')
    await openMapLayers(page)
    await expect(categories).toHaveAttribute('aria-expanded', 'true')
    await categories.press('Enter')
    await expect(page.locator('#pa-map-categories')).toBeHidden()
    await categories.press('Escape')
    expect(f.resolutions).toEqual([places.a.id]); expect(f.requests).toHaveLength(3)
    expect(f.requests.every(r => r.analysis_version === undefined && r.place.address_id === places.a.id && !r.place.selection_token)).toBe(true)
    await switchAddressMode(page); await expect(input(page)).toHaveValue('Тестовая улица, 1')
    await expect(ready(page)).toHaveText('Готово'); expect(f.calls).toHaveLength(0)
    await switchAddressMode(page); await expect(input(page)).toHaveValue('Тестовая улица, 1')
    await expect(page.getByRole('listbox').getByRole('option')).toHaveCount(0); expect(f.requests).toHaveLength(3)
})
test('a vanished address requires another explicit choice and never falls back to coordinates', async ({ page }) => {
    const f = await local(page)
    const missing = []
    await page.route('**/api/v1/place-analysis', route => {
        const { place } = route.request().postDataJSON()
        if (place.address_id !== places.a.id) return route.fallback()
        missing.push(place)
        return route.fulfill({ status: 404, json: { code: 'ADDRESS_NOT_FOUND', message: 'Объект отсутствует' } })
    })
    await page.goto('/')
    const select = async label => {
        await input(page).fill(label)
        await page.getByRole('button', { name: label, exact: true }).click()
    }
    await select(places.a.label)
    await expect(ready(page)).toHaveText('Адрес не найден в активном наборе')
    await expect.poll(() => missing.length).toBe(3)
    await expect(page.locator('[data-analysis-block="poi"]').getByRole('button', { name: /Повторить/ })).toHaveCount(0)
    expect(f.requests).toHaveLength(0)
    expect(f.resolutions).toEqual([places.a.id])
    await select(places.b.label)
    await expect(ready(page)).toHaveText('Готово')
    await expect.poll(() => f.requests.length).toBe(3)
    expect(f.requests.every(r => r.place.kind === 'address' && r.place.address_id === places.b.id)).toBe(true)
    expect(f.resolutions).toEqual([places.a.id, places.b.id])
})

test('local place stays in private POST bodies and is not restored after reload', async ({ page }) => {
    const f = await local(page)
    const requests = []
    page.on('request', request => requests.push(request))
    await page.goto('/')
    const initial = page.url()
    const label = 'Тестовая улица, 1'
    await input(page).fill(label)
    await page.getByRole('button', { name: label, exact: true }).click()
    await expect(ready(page)).toHaveText('Готово')
    await expect.poll(() => f.requests.length).toBe(3)
    const origin = new URL(initial).origin
    const localRequests = requests.filter(r => new URL(r.url()).pathname.startsWith('/api/v1/place-analysis'))
    expect(localRequests.map(r => new URL(r.url()).pathname)).toEqual([
        '/api/v1/place-analysis/address-search', '/api/v1/place-analysis/address-resolve',
        '/api/v1/place-analysis/selection', ...Array(3).fill('/api/v1/place-analysis'),
    ])
    for (const request of localRequests) {
        expect(request.method()).toBe('POST')
        expect(request.headers()['content-type']).toContain('application/json')
        expect(request.headers().referer).toBeUndefined()
        expect(new URL(request.url()).search).toBe('')
    }
    expect(localRequests[0].postDataJSON()).toEqual({ q: label })
    expect(localRequests[1].postDataJSON()).toEqual({ address_id: places.a.id })
    expect(page.url()).toBe(initial)
    const state = await page.evaluate(() => JSON.stringify([localStorage, sessionStorage, history.state, document.cookie]))
    for (const value of [places.a.id, label]) {
        expect(state).not.toContain(value)
        expect(requests.some(r => decodeURIComponent(r.url()).includes(value))).toBe(false)
        expect(requests.some(r => new URL(r.url()).origin !== origin && r.postData()?.includes(value))).toBe(false)
    }
    await page.reload()
    await showAnalysisSheet(page)
    await expect(input(page)).toHaveValue('')
    await expect(page.getByRole('heading', { name: 'Анализ территории', exact: true })).toBeVisible()
    expect(f.requests).toHaveLength(3)
})

test('confirming a map point clears the previous address, but cancelling keeps it', async ({ page }) => {
    const f = await local(page)
    await page.goto('/')
    await input(page).fill(places.a.label)
    await page.getByRole('button', { name: places.a.label, exact: true }).click()
    await expect(ready(page)).toHaveText('Готово')
    const card = page.getByRole('dialog', { name: 'Подтвердите точку' })
    await startPointSelection(page)
    await page.keyboard.press('Enter')
    await expect(card).toBeVisible()
    await expect(input(page)).toHaveValue(places.a.label)
    await card.getByRole('button', { name: 'Отмена', exact: true }).click()
    await expect(input(page)).toHaveValue(places.a.label)
    expect(f.requests).toHaveLength(3)
    expect(f.requests.every(r => r.place.kind === 'address' && r.place.address_id === places.a.id)).toBe(true)

    await point(page)
    await expect(input(page)).toHaveValue('')
    await expect(ready(page)).toHaveText('Готово')
    expect(f.requests).toHaveLength(6)
    expect(f.requests.slice(3).map(r => r.blocks[0]).sort()).toEqual(['air', 'poi', 'satellite'])
    expect(f.requests.slice(3).every(r => r.place.kind === 'point' && !('address_id' in r.place)
        && Number.isFinite(r.place.lon) && Number.isFinite(r.place.lat))).toBe(true)
})
test('Geoapify Enter searches the preserved query once after switching modes', async ({ page }) => {
    const f = await local(page)
    const localSearches = []
    page.on('request', request => {
        if (new URL(request.url()).pathname === '/api/v1/place-analysis/address-search') localSearches.push(request)
    })
    await page.clock.install()
    await page.goto('/')
    await switchAddressMode(page)
    const query = 'Синтетическая 10'
    await input(page).fill(query)
    await expect(page.getByRole('listbox').getByRole('option')).toHaveCount(1)
    await input(page).press('ArrowDown')
    await expect(page.getByRole('listbox').getByRole('option', { selected: true })).toHaveCount(1)

    await switchAddressMode(page)
    await expect(mode(page)).toHaveAttribute('title', 'Режим поиска · локальный')
    await page.clock.fastForward(500)
    await switchAddressMode(page)
    await expect(mode(page)).toHaveAttribute('title', 'Режим поиска · Geoapify')
    await expect(input(page)).toHaveValue(query)
    await input(page).focus()
    await page.clock.fastForward(500)
    await expect(page.getByRole('listbox').getByRole('option')).toHaveCount(0)
    expect(localSearches).toHaveLength(0)
    expect(f.calls).toHaveLength(1)
    await expect(input(page)).not.toHaveAttribute('aria-activedescendant', /.+/)

    await input(page).press('Enter')
    await expect(page.getByRole('listbox').getByRole('option')).toHaveCount(1)
    await page.clock.fastForward(500)
    expect(f.calls.map(({ op, req }) => [op, req.mode, req.q])).toEqual([
        ['search', 'autocomplete', query],
        ['search', 'search', query],
    ])
    await expect(page.getByRole('listbox').getByRole('option', { selected: true })).toHaveCount(0)
})
for (const op of ['search', 'confirm', 'reverse']) {
    test(`mode A-B-A rejects late Geoapify ${op}`, async ({ page }) => {
        const f = await fixtures(page); let stale
        await page.route(`**/api/v1/geocoding/${op}`, route => { stale = route })
        await page.goto('/'); await switchAddressMode(page)
        if (op === 'reverse') {
            await point(page)
            await page.getByRole('button', { name: 'Найти адрес поблизости', exact: true }).click()
        } else {
            if (op === 'confirm') { await preview(page); await page.getByRole('button', { name: 'Подтвердить адрес', exact: true }).click() }
            else await input(page).fill('Синтетическая 10')
        }
        await expect.poll(() => !!stale).toBe(true)
        const text = await input(page).inputValue(), count = f.calls.length, analyses = f.requests.length
        await switchAddressMode(page); await switchAddressMode(page)
        await expect(input(page)).toHaveValue(text)
        const req = stale.request().postDataJSON()
        try { await stale.fulfill({ json: envelope(req, op === 'confirm' ? f.selected : { status: 'OK', reason: null, ...(op === 'reverse' ? { point: { lon: req.lon, lat: req.lat } } : {}), candidates: [f.c] }) }) } catch { /* cancelled */ }
        await expect(page.getByRole('listbox').getByRole('option')).toHaveCount(0)
        await expect(page.getByRole('region', { name: 'Подтверждение адреса' })).toHaveCount(0)
        await expect(page.getByRole('button', { name: 'Анализировать место', exact: true })).toHaveCount(0)
        expect(f.calls).toHaveLength(count); expect(f.requests).toHaveLength(analyses)
    })
}
test('Geoapify selection expires and reconfirms while local mode keeps ready results', async ({ page }) => {
    const f = await fixtures(page); await page.clock.install({ time: Date.now() }); await page.goto('/'); await switchAddressMode(page); await preview(page)
    await page.getByRole('button', { name: 'Подтвердить адрес', exact: true }).click()
    await expect(ready(page)).toHaveText('Готово'); await switchAddressMode(page)
    await page.clock.fastForward(86400000 + 2000)
    await page.getByRole('button', { name: 'Радиус 500 м', exact: true }).click()
    const radius = page.getByRole('spinbutton', { name: 'Радиус анализа:' })
    await radius.fill('800')
    await radius.press('Tab')
    expect(f.requests).toHaveLength(3)
    await page.getByRole('button', { name: 'Переподтвердить положение', exact: true }).click()
    await expect.poll(() => f.requests.length).toBe(6)
    expect(f.requests.slice(3).map(r => r.blocks[0]).sort()).toEqual(['air', 'poi', 'satellite'])
    expect(f.requests.slice(3).every(r => r.radius_m === 800)).toBe(true)
    await expect(ready(page)).toHaveText('Готово')
    expect(f.calls.filter(c => c.op === 'search')).toHaveLength(1)
})
for (const external of [false, true]) {
    for (const action of ['point', 'address', 'empty', 'error', 'ambiguous']) {
        test(`${external ? 'Geoapify' : 'local'} point card: ${action}`, async ({ page }) => {
            const f = await local(page); let sourcePoint
            await page.route('**/api/v1/addresses/resolve-point', route => {
                sourcePoint = route.request().postDataJSON()
                return action === 'error' ? route.fulfill({ status: 503, json: {} }) : route.fulfill({ json: pointReference(action === 'empty' ? 'NONE' : 'NEARBY', action === 'ambiguous' ? ['osm:way:101', 'osm:way:202'] : ['osm:way:101']) })
            })
            await page.goto('/'); if (external) await switchAddressMode(page)
            await page.getByRole('button', { name: 'Точка на карте', exact: true }).click(); await page.keyboard.press('Enter')
            const card = page.getByRole('dialog', { name: 'Подтвердите точку' })
            await expect.poll(() => !!sourcePoint).toBe(true)
            await switchAddressMode(page); await expect(card).toBeVisible()
            const pointAction = card.getByRole('button', { name: 'Использовать точку', exact: true })
            const addressAction = card.getByRole('button', { name: 'Анализировать по адресу', exact: true })
            await expect(card.getByRole('button', { name: 'Отмена', exact: true })).toBeVisible()
            if (['address', 'ambiguous'].includes(action)) {
                await expect(card.locator('.pa-point-actions button')).toHaveCount(2)
                if (action === 'ambiguous') {
                    await expect(addressAction).toBeDisabled()
                    await card.getByRole('combobox', { name: 'Ближайший адрес' }).selectOption(places.b.id)
                }
                await expect(addressAction).toBeEnabled()
                await expect(addressAction).toHaveAccessibleDescription('Центр анализа переместится на этот адрес.')
                const box = await card.boundingBox()
                for (const button of [pointAction, addressAction]) {
                    const area = await button.boundingBox()
                    expect(area.height).toBeGreaterThanOrEqual(44)
                    expect(area.width).toBeLessThan(box.width - 32)
                }
                const a = await pointAction.boundingBox(), b = await addressAction.boundingBox()
                expect(Math.max(b.x - a.x - a.width, b.y - a.y - a.height)).toBeGreaterThanOrEqual(8)
                expect(f.resolutions).toHaveLength(0)
                await addressAction.click()
                await expect(ready(page)).toHaveText('Готово')
                expect(f.resolutions).toEqual([action === 'ambiguous' ? places.b.id : places.a.id])
                expect(f.requests.every(r => r.place.address_id === f.resolutions[0] && !r.analysis_version)).toBe(true)
                const { lon, lat } = resolved(f.resolutions[0]).address.object
                await expect.poll(() => page.locator('.pa-map-pin').evaluate((pin, point) => {
                    const map = window.__smokeMapIn('.pa-map')
                    const projected = map.project(point)
                    const canvas = map.getCanvas().getBoundingClientRect()
                    const marker = pin.getBoundingClientRect()
                    return Math.hypot(marker.left + marker.width / 2 - canvas.left - projected.x,
                        marker.top + marker.height / 2 - canvas.top - projected.y)
                }, [lon, lat])).toBeLessThan(2)
            } else {
                if (action === 'error') await expect(card).toContainText('Адрес-ориентир недоступен')
                if (action === 'empty' || action === 'error') {
                    await expect(card.locator('.pa-point-actions button')).toHaveCount(1)
                    await expect(addressAction).toHaveCount(0)
                }
                await pointAction.click()
                await expect(ready(page)).toHaveText('Готово')
                expect(f.requests.every(r => r.place.kind === 'point' && r.place.lon === sourcePoint.lon && r.place.lat === sourcePoint.lat)).toBe(true)
                if (action === 'point') {
                    await page.locator('header .pa-search-point').click()
                    const actions = page.getByRole('region', { name: 'Анализируемое место' })
                    const addressButton = actions.getByRole('button', { name: 'Анализировать по адресу', exact: true })
                    const addressLabel = actions.getByText('Рядом:', { exact: true })
                    await expect(addressButton).toBeVisible()
                    await expect(addressButton).toBeInViewport()
                    await expect(addressLabel).toBeVisible()
                    await addressButton.press('Escape')
                    await expect(page.locator('header .pa-search-point')).toBeFocused()
                }
            }
            expect(f.calls).toHaveLength(0); expect(f.requests).toHaveLength(3)
        })
    }
}

for (const resolving of [false, true]) {
    test(`switching during local ${resolving ? 'resolver' : 'search'} rejects late response and keeps query`, async ({ page }) => {
        const f = await local(page); let stale
        if (resolving) await page.route('**/api/v1/place-analysis/address-resolve', route => { stale = route })
        else await page.route('**/api/v1/place-analysis/address-search', route => { stale = route })
        await page.goto('/'); await input(page).fill('Тестовая улица, 1')
        if (resolving) await page.getByRole('button', { name: 'Тестовая улица, 1', exact: true }).click()
        await expect.poll(() => !!stale).toBe(true)
        await switchAddressMode(page); await switchAddressMode(page)
        try { await stale.fulfill({ json: resolving ? resolved(places.a.id) : searchResponse('Тестовая улица, 1') }) } catch { /* cancelled */ }
        await expect(input(page)).toHaveValue('Тестовая улица, 1')
        await expect(page.getByRole('listbox').getByRole('option')).toHaveCount(0)
        await expect(page.getByRole('button', { name: 'Анализировать место', exact: true })).toHaveCount(0)
        expect(f.calls).toHaveLength(0); expect(f.requests).toHaveLength(0)
    })
}

test('choosing a point invalidates pending local address resolver', async ({ page }) => {
    const f = await local(page); let stale
    await page.route('**/api/v1/place-analysis/address-resolve', route => { stale = route })
    await page.goto('/'); await input(page).fill('Тестовая улица, 1')
    await page.getByRole('button', { name: 'Тестовая улица, 1', exact: true }).click()
    await expect.poll(() => !!stale).toBe(true)
    await point(page); await expect(ready(page)).toHaveText('Готово')
    try { await stale.fulfill({ json: resolved(places.a.id) }) } catch { /* cancelled */ }
    await expect(ready(page)).toHaveText('Готово')
    expect(f.requests).toHaveLength(3); expect(f.requests.every(r => r.place.kind === 'point')).toBe(true)
})

test('confirming a pending point cancels a local resolver started after placing the point', async ({ page }) => {
    const f = await local(page)
    let stale, sourcePoint
    await page.route('**/api/v1/addresses/resolve-point', route => {
        sourcePoint = route.request().postDataJSON()
        return route.fallback()
    })
    await page.route('**/api/v1/place-analysis/address-resolve', route => { stale = route })
    await page.goto('/')
    await page.getByRole('button', { name: 'Точка на карте', exact: true }).click()
    await page.keyboard.press('Enter')
    const card = page.getByRole('dialog', { name: 'Подтвердите точку' })
    await expect(card).toBeVisible()
    await expect.poll(() => !!sourcePoint).toBe(true)
    await input(page).fill(places.a.label)
    await page.getByRole('button', { name: places.a.label, exact: true }).click()
    await expect.poll(() => !!stale).toBe(true)
    const request = stale.request()
    expect(request.postDataJSON().address_id).toBe(places.a.id)
    expect(f.requests).toHaveLength(0)

    await card.getByRole('button', { name: 'Использовать точку', exact: true }).click()
    await expect(ready(page)).toHaveText('Готово')
    try {
        await stale.fulfill({ json: resolved(places.a.id) })
    } catch (error) {
        if (!request.failure()) throw error
    }
    expect(await request.response()).toBeNull()

    await expect(card).toHaveCount(0)
    await expect(input(page)).toHaveValue(places.a.label)
    await expect(page.getByRole('listbox').getByRole('option')).toHaveCount(0)
    await expect(page.getByText(places.a.label, { exact: true })).toHaveCount(0)
    await expect(ready(page)).toHaveText('Готово')
    expect(f.requests.map(r => r.place)).toEqual(Array(3).fill({ kind: 'point', lon: sourcePoint.lon, lat: sourcePoint.lat }))
    expect(f.calls).toHaveLength(0)
})

const emptySearchMessages = {
    AVAILABLE: 'Адреса не найдены.',
    UNAVAILABLE: 'Локальный поиск недоступен.',
}
for (const [availability, message] of Object.entries(emptySearchMessages)) {
    test(`empty HTTP 200 local search with ${availability} keeps point analysis available`, async ({ page }) => {
        const f = await local(page)
        const response = searchResponse('Несуществующая тестовая улица')
        response.meta.quality.availability = availability
        if (availability === 'UNAVAILABLE') response.meta.dataset_import_id = null
        await page.route('**/api/v1/place-analysis/address-search', route => route.fulfill({ status: 200, json: response }))
        await page.goto('/')
        await input(page).fill('Несуществующая тестовая улица')

        await expect(page.getByRole('status').filter({ hasText: message })).toHaveText(message)
        const other = availability === 'AVAILABLE' ? emptySearchMessages.UNAVAILABLE : emptySearchMessages.AVAILABLE
        await expect(page.getByRole('status').filter({ hasText: other })).toHaveCount(0)
        await expect(page.getByRole('listbox').getByRole('option')).toHaveCount(0)
        const actions = page.locator('.pa-search-feedback')
        const clarify = actions.getByRole('button', { name: 'Уточнить адрес' })
        await expect(actions.getByRole('button', { name: 'Выбрать точку', exact: true })).toHaveCount(0)
        await expect(page.getByRole('button', { name: 'Точка на карте', exact: true })).toBeInViewport({ ratio: 0.98 })
        if (availability === 'AVAILABLE') {
            await clarify.press('Enter')
            await expect(input(page)).toBeFocused()
            await expect(input(page)).toHaveValue('Несуществующая тестовая улица')
        } else {
            await expect(clarify).toHaveCount(0)
        }
        await page.getByRole('button', { name: 'Точка на карте', exact: true }).press('Enter')
        await expect(page.locator('.pa-map')).toBeFocused()
        await page.keyboard.press('Enter')
        await page.getByRole('button', { name: 'Использовать точку', exact: true }).click()
        await expect(ready(page)).toHaveText('Готово')
        expect(f.requests.map(r => r.place.kind)).toEqual(['point', 'point', 'point'])
        expect(f.calls).toHaveLength(0)
    })
}

test('local keyboard selects a concrete object with a complete compact address', async ({ page }) => {
    await enablePlaceComparison(page)
    const viewport = page.viewportSize()
    if (viewport.width <= 390) await page.setViewportSize({ width: viewport.width, height: viewport.width === 320 ? 568 : 640 })
    const f = await local(page)
    const response = structuredClone(searchResponse('Неоднозначная'))
    const display = { address_line: 'Неоднозначная улица', house_number: '32/2А к3 стр4', district: 'Условный район' }
    const rawLabel = '660000, Неоднозначная улица, 32/2А к3 стр4, Красноярск, Россия'
    const shortLabel = 'Неоднозначная улица, 32/2А к3 стр4, Условный район'
    response.data[0].label = rawLabel
    for (const object of response.data[0].objects) object.display = display
    response.data[0].objects[0].levels = '2;5'
    response.data[0].objects[1].levels = '12'
    await page.route('**/api/v1/place-analysis/address-search', route => route.fulfill({ json: response }))
    await page.route('**/api/v1/place-analysis/address-resolve', route => {
        const id = route.request().postDataJSON().address_id
        f.resolutions.push(id)
        const result = resolved(id)
        Object.assign(result.address, { display, label: rawLabel })
        return route.fulfill({ json: result })
    })
    await page.goto('/')
    await input(page).fill('Неоднозначная')
    const group = page.getByRole('group', { name: shortLabel, exact: true })
    await expect(group.getByRole('option')).toHaveCount(response.data[0].objects.length)
    for (const [index] of response.data[0].objects.entries()) {
        const suffix = index === 1 ? ' · Этажей по OSM: 12' : ''
        await expect(group.getByRole('option').nth(index)).toHaveAccessibleName(`${shortLabel} · Здание ${index + 1}${suffix}`)
    }
    expect(f.resolutions).toHaveLength(0)
    await expect(group.getByText('Этажей по OSM: 12', { exact: true })).toBeVisible()
    await expect(group.getByText(/2;5/)).toHaveCount(0)
    await input(page).press('ArrowUp')
    const lastLabel = `${shortLabel} · Здание ${response.data[0].objects.length}`
    await expect(page.getByRole('listbox').getByRole('option', { name: lastLabel, exact: true, selected: true })).toBeInViewport()
    await input(page).press('ArrowDown')
    await input(page).press('ArrowDown')
    await expect(page.getByRole('listbox').getByRole('option', { selected: true })).toHaveAccessibleName(shortLabel + ' · Здание 2 · Этажей по OSM: 12')
    await expect(addressMarker(page, 'osm:way:502')).toHaveClass(/is-highlighted/)
    expect(f.resolutions).toHaveLength(0); expect(f.requests).toHaveLength(0)
    await input(page).press('Enter')
    await expect(ready(page)).toHaveText('Готово')
    await expect(page.locator('header .pa-search-point')).toHaveText(shortLabel)
    if (viewport.width <= 820) {
        const title = page.getByRole('heading', { name: shortLabel, exact: true })
        const text = title.locator('span')
        await expect(text).toHaveText(shortLabel)
        const compare = page.getByRole('button', { name: 'Сравнить с другим местом', exact: true })
        await expect(compare).toHaveCount(0)
        expect(await text.evaluate(element => ({
            whiteSpace: getComputedStyle(element).whiteSpace,
            fits: element.scrollWidth <= element.clientWidth,
        }))).toEqual({ whiteSpace: 'normal', fits: true })
    }
    await expect(page.getByText(rawLabel, { exact: true })).toHaveCount(0)
    expect(f.resolutions).toEqual(['osm:way:502'])
    expect(f.requests.map(r => r.blocks[0]).sort()).toEqual(['air', 'poi', 'satellite'])
    expect(f.requests.every(r => r.place.address_id === 'osm:way:502')).toBe(true)
})

test('local groups fit their API bounds and connect list, source geometry and exact map choice', async ({ page }) => {
    const f = await local(page)
    const response = structuredClone(searchResponse('Неоднозначная'))
    const group = response.data[0]
    const building = group.objects[0]
    // The point shares the building marker's anchor. Both must remain clickable.
    const addressPoint = addressObject({ ...building, id: 'osm:node:602' })
    group.objects = [building, addressPoint]
    group.object_count = group.objects.length
    const other = searchResponse(places.b.label).data[0]
    other.match_type = 'approximate'
    response.data.push(other)
    await page.route('**/api/v1/place-analysis/address-search', route => route.fulfill({ json: response }))
    await page.goto('/')
    await expect.poll(() => page.evaluate(() => !!window.__smokeMapIn('.pa-map')?.isStyleLoaded())).toBe(true)
    await page.evaluate(() => {
        const map = window.__smokeMapIn('.pa-map')
        const original = map.fitBounds.bind(map)
        map.fitBounds = (bounds, options) => {
            window.lastAddressFit = bounds.toArray().flat()
            return original(bounds, options)
        }
    })
    await input(page).fill('Неоднозначная')
    const list = page.getByRole('listbox', { name: 'Локальные адреса' })
    await expect(list.getByRole('group')).toHaveCount(2)
    await expect(list.getByText('Приблизительное совпадение')).toBeVisible()
    await expect.poll(() => page.evaluate(() => window.lastAddressFit)).toEqual(group.bounds)
    await expect(addressMarker(page, building.id)).toHaveText('1')
    await expect(addressMarker(page, addressPoint.id)).toHaveText('2')
    await expect.poll(async () => (await addressFeatures(page)).map(item => item.geometry))
        .toEqual([building.geometry, addressPoint.geometry])

    const buildingLabel = `${group.label} · Здание 1`
    const pointLabel = `${group.label} · Адресная точка 2`
    const buildingRow = list.getByRole('button', { name: buildingLabel, exact: true })
    const pointRow = list.getByRole('button', { name: pointLabel, exact: true })
    await buildingRow.hover()
    await expect(addressMarker(page, building.id)).toHaveClass(/is-highlighted/)
    await expect.poll(async () => (await addressFeatures(page)).filter(item => item.properties.highlighted).map(item => item.geometry))
        .toEqual([building.geometry])

    await list.getByRole('button', { name: other.label, exact: true }).focus()
    await expect.poll(() => page.evaluate(() => window.lastAddressFit)).toEqual(other.bounds)
    await expect(addressMarker(page, other.objects[0].id)).toHaveClass(/is-highlighted/)
    await pointRow.focus()
    await expect.poll(() => page.evaluate(() => window.lastAddressFit)).toEqual(group.bounds)
    await expect(addressMarker(page, addressPoint.id)).toHaveClass(/is-highlighted/)
    await expect.poll(async () => (await addressFeatures(page)).filter(item => item.properties.highlighted).map(item => item.geometry))
        .toEqual([addressPoint.geometry])

    const marker = addressMarker(page, addressPoint.id)
    await expect(marker).toHaveAccessibleName(pointLabel + ' · на карте')
    await addressMarker(page, building.id).focus()
    await expect(buildingRow).toHaveClass(/is-active/)
    expect(f.resolutions).toEqual([]); expect(f.requests).toEqual([])
    await marker.click()
    await expect(ready(page)).toHaveText('Готово')
    expect(f.resolutions).toEqual([addressPoint.id])
    expect(f.requests).toHaveLength(3)
    expect(f.requests.every(request => request.place.address_id === addressPoint.id)).toBe(true)
})

for (const destination of ['point', 'mode']) {
    test(`a late local search body cannot reopen preview after switching to ${destination}`, async ({ page }) => {
        const f = await local(page)
        let stale
        await page.route('**/api/v1/place-analysis/address-search', route => { stale = route })
        await page.addInitScript(() => {
            const fetch = window.fetch.bind(window)
            window.fetch = async (input, options) => {
                if (typeof input !== 'string' || !input.startsWith('/api/v1/place-analysis/address-search')) return fetch(input, options)
                const response = await fetch(input, { ...options, signal: undefined })
                const json = response.json.bind(response)
                response.json = async () => {
                    const body = await json()
                    setTimeout(() => { document.documentElement.dataset.lateSearchRead = 'yes' }, 0)
                    return body
                }
                return response
            }
        })
        await page.goto('/')
        await input(page).fill('Неоднозначная')
        await expect.poll(() => !!stale).toBe(true)
        if (destination === 'point') {
            await point(page)
            await expect(ready(page)).toHaveText('Готово')
        } else {
            await switchAddressMode(page)
            await switchAddressMode(page)
            await expect(mode(page)).toHaveAttribute('title', 'Режим поиска · локальный')
        }
        await stale.fulfill({ json: searchResponse('Неоднозначная') })
        await expect(page.locator('html')).toHaveAttribute('data-late-search-read', 'yes')
        await expect(page.getByRole('listbox').getByRole('option')).toHaveCount(0)
        await expect(page.locator('.pa-address-marker')).toHaveCount(0)
        expect(await addressFeatures(page)).toEqual([])
        expect(f.resolutions).toEqual([]); expect(f.calls).toEqual([])
        expect(f.requests).toHaveLength(destination === 'point' ? 3 : 0)
        expect(f.requests.every(request => request.place.kind === 'point')).toBe(true)
    })
}
