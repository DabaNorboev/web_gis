import { expect, test } from '@playwright/test'
import { responseFor } from '../frontend/fixtures/place-analysis.mjs'
import { showAnalysisSheet, showSatelliteInLayers } from './support/map-controls.mjs'

const card = (page, key) => page.locator(`[data-analysis-block="${key}"]`)
const status = (page, key) => card(page, key).getByRole('status')
const vegetationTab = page => page.getByRole('tab', { name: 'Спутник', exact: true })
const tilesPresent = page => page.evaluate(() =>
    Object.keys(window.__smokeMapIn('.pa-map').getStyle().sources).some(id => id.startsWith('pa-satellite-')))

async function choosePoint(page) {
    await page.getByRole('button', { name: 'Точка на карте', exact: true }).press('Enter')
    await page.locator('.pa-map').press('Enter')
    await page.getByRole('button', { name: 'Использовать точку', exact: true }).click()
    await expect(status(page, 'poi')).toHaveText('Готово')
}

async function enterRadius(page, from, to, beforeCommit) {
    await page.getByRole('button', { name: `Радиус ${from} м`, exact: true }).click()
    const radius = page.getByRole('spinbutton', { name: 'Радиус анализа:' })
    await radius.fill(String(to))
    beforeCommit()
    await radius.press('Enter')
    await radius.press('Escape')
}

test('invalid radius keeps the last analysis until an integer within inclusive bounds is committed', async ({ page }) => {
    const calls = []
    await page.route('**/api/v1/place-analysis', route => {
        const request = route.request().postDataJSON()
        calls.push(request.radius_m)
        return route.fulfill({ json: responseFor(request, { poi: 'READY' }) })
    })
    await page.goto('/')
    await showAnalysisSheet(page)
    await choosePoint(page)
    await expect.poll(() => calls.length).toBe(3)
    await page.getByRole('button', { name: 'Радиус 500 м', exact: true }).click()
    const field = page.locator('#pa-radius-number')
    for (const value of ['199', '1001', '500.5', '']) {
        await field.fill(value)
        await field.press('Enter')
        await field.press('Tab')
        await expect(field).toHaveAttribute('aria-invalid', 'true')
        await expect(page.locator('#pa-radius-error')).toBeVisible()
        await expect(page.getByRole('button', { name: 'Радиус 500 м', exact: true })).toBeVisible()
    }
    await page.waitForTimeout(450) // Wait past the 350 ms debounce to detect an unexpected request.
    expect(calls).toEqual([500, 500, 500])
    for (const value of [200, 1000]) {
        await field.fill(String(value))
        await field.press('Enter')
        await expect(page.locator('#pa-radius-error')).toHaveCount(0)
        await expect.poll(() => calls.filter(r => r === value).length).toBe(3)
    }
})

test('all three blocks run even with a legacy opt-out and a late air response', async ({ page }) => {
    const calls = [], tiles = []
    await page.addInitScript(() => localStorage.setItem('placelens:vegetation:v1', 'false'))
    let heldAir, holdAir = true
    await page.route('**/api/v1/satellite/**', route => {
        tiles.push(route.request().url())
        return route.abort()
    })
    await page.route('**/api/v1/place-analysis', route => {
        const request = route.request().postDataJSON()
        calls.push(request)
        if (holdAir && request.radius_m === 500 && request.blocks[0] === 'air') {
            heldAir = route
            return
        }
        return route.fulfill({ json: responseFor(request, { poi: 'READY', air: 'READY', satellite: 'READY' }) })
    })
    await page.goto('/')
    await showAnalysisSheet(page)
    await expect(page.getByRole('tab')).toHaveCount(0)
    await choosePoint(page)
    await expect(page.getByRole('tab')).toHaveText(['Обзор', 'Объекты', 'Спутник', 'Воздух'])
    await expect.poll(() => !!heldAir).toBe(true)
    await expect.poll(() => calls.map(c => c.blocks[0]).sort()).toEqual(['air', 'poi', 'satellite'])
    await expect(card(page, 'satellite')).toBeVisible()
    await expect.poll(() => tilesPresent(page)).toBe(false)
    await enterRadius(page, 500, 800, () => expect(calls).toHaveLength(3))
    await expect.poll(() => calls.filter(c => c.radius_m === 800).map(c => c.blocks[0]).sort()).toEqual(['air', 'poi', 'satellite'])
    const label = page.locator('.pa-map-radius-label')
    await expect(label).toHaveText('800 м')
    holdAir = false
    await heldAir.fulfill({ json: responseFor(heldAir.request().postDataJSON(), { air: 'READY' }) })
    await expect(status(page, 'air')).toHaveText('Готово')
    await expect(label).toHaveText('800 м')
    expect(tiles).toHaveLength(0)

    await expect(vegetationTab(page)).toBeVisible()
    await expect(vegetationTab(page).locator('.pa-tab-vegetation')).toHaveText('Спутник')
    await expect(vegetationTab(page).locator('.pa-tab-vegetation')).toBeVisible()
    expect(await vegetationTab(page).evaluate(tab => {
        const label = tab.querySelector('.pa-tab-vegetation')
        const range = document.createRange()
        range.selectNodeContents(label)
        const bounds = tab.getBoundingClientRect()
        return range.getClientRects().length === 1 && [...range.getClientRects()].every(rect => rect.left >= bounds.left && rect.right <= bounds.right)
    })).toBe(true)
    await expect(card(page, 'satellite')).toBeVisible()
    await expect.poll(() => tilesPresent(page)).toBe(false)
    const tabsY = await page.getByRole('tab').evaluateAll(tabs => tabs.map(tab => tab.getBoundingClientRect().y))
    expect(new Set(tabsY).size).toBe(1)
    const caption = page.getByRole('tab', { name: 'Объекты', exact: true }).locator('.pa-tab-caption > span')
    expect(await caption.evaluate(span => {
        const text = document.createRange()
        text.selectNodeContents(span)
        return text.getClientRects().length
    })).toBe(1)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    await page.reload()
    await showAnalysisSheet(page)
    await expect(vegetationTab(page)).toHaveCount(0)
    await choosePoint(page)
    await expect(vegetationTab(page)).toBeVisible()
})

test('rate limit after resizing explains the failure and only retries the new catalog', async ({ page }) => {
    const calls = []
    let limited = true
    await page.route('**/api/v1/place-analysis', route => {
        const request = route.request().postDataJSON()
        calls.push(request)
        if (limited && request.radius_m === 800 && request.blocks[0] === 'satellite') {
            limited = false
            return route.fulfill({ status: 429, headers: { 'Retry-After': '2' }, json: {} })
        }
        return route.fulfill({ json: responseFor(request, { poi: 'READY', air: 'READY', satellite: 'READY' }) })
    })
    await page.goto('/')
    await showAnalysisSheet(page)
    await choosePoint(page)
    await enterRadius(page, 500, 800, () => expect(calls).toHaveLength(3))
    await expect(status(page, 'satellite')).toHaveText('Лимит запросов. Подождите перед повтором.')
    await expect(status(page, 'poi')).toHaveText('Готово')
    await expect(status(page, 'air')).toHaveText('Готово')
    const retry = card(page, 'satellite').getByRole('button', { name: 'Повторить загрузку растительности' })
    await expect(retry).toBeDisabled()
    await expect(retry).toBeEnabled()
    expect(calls).toHaveLength(6)
    await retry.click()
    await expect(status(page, 'satellite')).toHaveText('Дата не выбрана')
    expect(calls).toHaveLength(7)
    expect(calls.at(-1)).toMatchObject({ radius_m: 800, blocks: ['satellite'] })
})

test('a failed POI request after resizing does not block the new satellite circle or NDVI', async ({ page }) => {
    let failed = false
    const calls = []
    await page.route('**/api/v1/satellite/**', route => route.fulfill({ contentType: 'image/png',
        body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64') }))
    await page.route('**/api/v1/place-analysis', route => {
        const request = route.request().postDataJSON()
        calls.push(request.blocks[0])
        if (!failed && request.radius_m === 1000 && request.blocks[0] === 'poi') {
            failed = true
            return route.fulfill({ status: 503, json: { code: 'SERVICE_UNAVAILABLE' } })
        }
        return route.fulfill({ json: responseFor(request, { poi: 'READY', air: 'READY', satellite: 'READY' }) })
    })
    await page.goto('/')
    await choosePoint(page)
    await enterRadius(page, 500, 1000, () => {})
    const retry = card(page, 'poi').getByRole('button', { name: 'Повторить загрузку объектов' })
    await expect(retry).toBeVisible()
    await expect(page.locator('.pa-map-radius-label')).toHaveText('1000 м')
    await vegetationTab(page).click()
    await page.getByLabel('Дата снимка').selectOption('2024-05-07')
    await page.getByRole('button', { name: 'NDVI', exact: true }).click()
    await showSatelliteInLayers(page)
    await expect.poll(() => page.evaluate(() => window.__smokeMapIn('.pa-map').getLayoutProperty('pa-satellite-ndvi-raster', 'visibility'))).toBe('visible')
    await page.getByRole('tab', { name: 'Обзор', exact: true }).click()
    const beforeRetry = calls.length
    await retry.click()
    await expect(status(page, 'poi')).toHaveText('Готово')
    expect(calls.slice(beforeRetry)).toEqual(['poi'])
})

test('radius refreshes all blocks and clears the previous scene while the catalog loads', async ({ page }, testInfo) => {
    const calls = [], tileRequests = []
    let pendingRecalculation
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64')
    await page.route('**/api/v1/satellite/**', route => {
        tileRequests.push(route.request().url())
        return route.fulfill({ contentType: 'image/png', body: png })
    })
    await page.route('**/api/v1/place-analysis', route => {
        const request = route.request().postDataJSON()
        calls.push(request)
        if (request.radius_m === 1000 && request.blocks[0] === 'satellite') {
            pendingRecalculation = route
            return
        }
        return route.fulfill({ json: responseFor(request, { poi: 'READY', air: 'READY', satellite: 'READY' }) })
    })
    await page.goto('/')
    await choosePoint(page)
    await expect(status(page, 'air')).toHaveText('Готово')
    await vegetationTab(page).click()
    await expect(page.getByLabel('Дата снимка')).toHaveValue('')
    await page.getByLabel('Дата снимка').selectOption('2024-05-07')
    await expect(page.locator('[data-satellite-coverage]')).toBeVisible()
    await page.getByRole('button', { name: 'NDVI', exact: true }).click()
    await showSatelliteInLayers(page)
    await expect.poll(() => tilesPresent(page)).toBe(true)
    await expect.poll(() => tileRequests.length).toBeGreaterThan(0)
    await page.getByRole('tab', { name: 'Обзор', exact: true }).click()
    await enterRadius(page, 500, 1000, () => expect(calls).toHaveLength(4))
    await expect.poll(() => calls.length).toBe(7)
    expect(calls.slice(4)).toContainEqual(expect.objectContaining({ radius_m: 1000, blocks: ['poi'] }))
    await expect(status(page, 'air')).toHaveText('Готово')
    await expect(card(page, 'satellite')).not.toContainText('NDVI 0,31 для 500 м · Sentinel-2 · 07.05.2024')
    await expect.poll(() => tilesPresent(page)).toBe(false)
    await card(page, 'satellite').scrollIntoViewIfNeeded()
    await page.screenshot({ path: testInfo.outputPath('radius-with-stale-ndvi.png') })
    await vegetationTab(page).click()
    await expect(page.getByLabel('Дата снимка')).toBeHidden()
    await expect.poll(() => !!pendingRecalculation).toBe(true)
    expect(pendingRecalculation.request().postDataJSON()).toMatchObject({ radius_m: 1000, blocks: ['satellite'] })
    expect(pendingRecalculation.request().postDataJSON().date).toBeUndefined()
    const response = responseFor(pendingRecalculation.request().postDataJSON(), { satellite: 'READY' })
    await pendingRecalculation.fulfill({ json: response }).catch(() => {})
    await expect(page.getByLabel('Дата снимка')).toHaveValue('')
    await page.getByRole('tab', { name: 'Обзор', exact: true }).click()
    await expect(status(page, 'air')).toHaveText('Готово')
    expect(calls.filter(request => request.blocks[0] === 'air')).toHaveLength(2)
    await page.reload()
    await expect(vegetationTab(page)).toHaveCount(0)
})

test('one slider gesture commits one POI request after release', async ({ page: desktop, browser, baseURL }) => {
    const viewport = desktop.viewportSize()
    const phone = viewport.width <= 820
    const page = phone ? await browser.newPage({ baseURL, viewport, hasTouch: true, isMobile: true }) : desktop
    try {
        const calls = []
        await page.route('**/api/v1/place-analysis', route => {
            const request = route.request().postDataJSON()
            calls.push(request)
            return route.fulfill({ json: responseFor(request, { poi: 'READY', air: 'READY' }) })
        })
        await page.goto('/')
        await choosePoint(page)
        await expect(status(page, 'air')).toHaveText('Готово')
        await page.getByRole('button', { name: 'Радиус 500 м', exact: true }).click()
        const slider = page.getByRole('slider', { name: 'Радиус анализа', exact: true })
        await slider.scrollIntoViewIfNeeded()
        const box = await slider.boundingBox()
        const y = Math.round(box.y + box.height / 2)
        const startX = Math.round(box.x + box.width * .38)
        const endX = Math.round(box.x + box.width * .72)
        const session = phone ? await page.context().newCDPSession(page) : null
        if (session) {
            await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: startX, y }] })
            await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: endX, y }] })
        } else {
            await page.mouse.move(startX, y)
            await page.mouse.down()
            await page.mouse.move(endX, y, { steps: 5 })
        }
        expect(calls).toHaveLength(3)
        if (session) {
            await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
            await session.detach()
        } else await page.mouse.up()
        await expect.poll(() => calls.slice(3).map(c => c.blocks[0]).sort()).toEqual(['air', 'poi', 'satellite'])
        expect(calls[3].radius_m).toBe(Number(await slider.inputValue()))
        expect(calls[3].radius_m).toBeGreaterThan(500)
        await expect(page.locator('.pa-map-radius-label')).toHaveText(`${calls[3].radius_m} м`)
    } finally {
        if (phone) await page.close()
    }
})

test('radius updates the current objects and ignores a late result for another radius', async ({ page }) => {
    const calls = []
    let held
    await page.route('**/api/v1/place-analysis', route => {
        const input = route.request().postDataJSON()
        calls.push(input)
        if (!held && input.radius_m === 800 && input.blocks[0] === 'poi') {
            held = route
            return
        }
        return fulfill(route, input)
    })

    function fulfill(route, input) {
        const response = responseFor(input, { poi: 'READY', air: 'READY' })
        const poi = response.blocks.poi
        if (poi) {
            const hasPharmacy = input.radius_m >= 800
            if (!hasPharmacy) poi.data.items = []
            poi.data.counts_by_category.pharmacy = Number(hasPharmacy)
            poi.data.count = poi.data.items.length
        }
        return route.fulfill({ json: response })
    }

    await page.addInitScript(() => localStorage.setItem('placelens:radius-comparison:v1', 'true'))
    await page.goto('/')
    const settings = page.getByRole('button', { name: 'Настройки', exact: true })
    await settings.click()
    await expect(page.getByRole('checkbox', { name: 'Сравнивать с предыдущим радиусом' })).toHaveCount(0)
    await expect(page.getByRole('checkbox', { name: 'Сравнение мест', exact: true })).toHaveCount(0)
    await settings.click()
    await choosePoint(page)

    const pharmacy = page.locator('.pa-map-marker[data-poi-id="osm:node:1"]')
    const pharmacyCount = card(page, 'poi').locator('.pa-card__counts > div').filter({ hasText: 'Аптеки' }).locator('dd')
    await enterRadius(page, 500, 800, () => {})
    await expect.poll(() => !!held).toBe(true)
    await enterRadius(page, 800, 650, () => {})
    await expect(status(page, 'poi')).toHaveText('Готово')
    await expect(pharmacyCount).toHaveText('0')
    await fulfill(held, held.request().postDataJSON()).catch(() => {})
    await expect(pharmacyCount).toHaveText('0')
    await expect(pharmacy).toHaveCount(0)

    await enterRadius(page, 650, 800, () => {})
    await expect(pharmacyCount).toHaveText('1')
    await expect(pharmacy).toHaveCount(1)
    await enterRadius(page, 800, 650, () => {})
    await expect(pharmacyCount).toHaveText('0')
    await expect(pharmacy).toHaveCount(0)
    await expect(page.getByRole('region', { name: 'Сравнение радиусов' })).toHaveCount(0)
    await expect.poll(() => page.evaluate(() =>
        !!window.__smokeMapIn('.pa-map')?.getLayer('pa-radius-line'))).toBe(true)
    await expect.poll(() => calls.filter(call => call.blocks[0] === 'air').map(c => c.radius_m)).toEqual([500, 800, 650, 800, 650])
})

test('tab navigation follows enabled sections and settings return keyboard focus', async ({ page }) => {
    await page.route('**/api/v1/place-analysis', route => route.fulfill({
        json: responseFor(route.request().postDataJSON(), { poi: 'READY', satellite: 'READY', air: 'READY' }),
    }))
    await page.goto('/')
    await showAnalysisSheet(page)
    await choosePoint(page)
    const tab = name => page.getByRole('tab', { name, exact: true })
    await tab('Обзор').press('ArrowLeft')
    await expect(tab('Воздух')).toBeFocused()
    await tab('Воздух').press('Home')
    await expect(tab('Обзор')).toBeFocused()
    await page.getByRole('button', { name: 'Настройки', exact: true }).press('Enter')
    await page.getByLabel('Тема сайта').press('Escape')
    await expect(page.getByRole('button', { name: 'Настройки', exact: true })).toBeFocused()
    await tab('Объекты').press('Enter')
    await tab('Объекты').press('ArrowRight')
    await expect(vegetationTab(page)).toBeFocused()
    await expect(vegetationTab(page)).toHaveAttribute('aria-selected', 'true')
    await vegetationTab(page).press('End')
    await expect(tab('Воздух')).toBeFocused()
})
