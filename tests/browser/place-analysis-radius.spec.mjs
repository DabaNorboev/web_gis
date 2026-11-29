import { expect, test } from '@playwright/test'
import { responseFor } from '../frontend/fixtures/place-analysis.mjs'
import { openMapLayers, showAnalysisSheet } from './support/map-controls.mjs'

const card = (page, key) => page.locator(`[data-analysis-block="${key}"]`)
const status = (page, key) => card(page, key).getByRole('status')
const vegetationTab = page => page.getByRole('tab', { name: 'Растительность', exact: true })
const vegetationSwitch = page => page.getByRole('checkbox', { name: 'Показывать растительность (NDVI)' })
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

test('vegetation defaults off, radius updates POI only, and preference survives reload', async ({ page }) => {
    const calls = [], tiles = []
    let heldAir, holdAir = true
    await page.route('**/api/v1/satellite/**', route => {
        tiles.push(route.request().url())
        return route.abort()
    })
    await page.route('**/api/v1/place-analysis', route => {
        const request = route.request().postDataJSON()
        calls.push(request)
        if (holdAir && request.blocks[0] === 'air') {
            heldAir = route
            return
        }
        return route.fulfill({ json: responseFor(request, { poi: 'READY', air: 'READY', satellite: 'READY' }) })
    })
    await page.goto('/')
    await showAnalysisSheet(page)
    await expect(page.getByRole('tab')).toHaveText(['Обзор', 'Что рядом', 'Воздух'])
    await choosePoint(page)
    await expect.poll(() => !!heldAir).toBe(true)
    expect(calls.map(request => request.blocks[0]).sort()).toEqual(['air', 'poi'])
    await expect(card(page, 'satellite')).toHaveCount(0)
    await openMapLayers(page)
    await expect(page.locator('[data-layer-key="satellite"]')).toHaveCount(0)
    await page.getByRole('button', { name: 'Карта и слои', exact: true }).press('Escape')
    await expect.poll(() => tilesPresent(page)).toBe(false)

    await enterRadius(page, 500, 800, () => expect(calls).toHaveLength(2))
    await expect.poll(() => calls.length).toBe(3)
    expect(calls[2]).toMatchObject({ radius_m: 800, blocks: ['poi'] })
    const label = page.locator('.pa-map-radius-label')
    await expect(label).toHaveText('800 м')
    holdAir = false
    await heldAir.fulfill({ json: responseFor(heldAir.request().postDataJSON(), { air: 'READY' }) })
    await expect(status(page, 'air')).toHaveText('Готово')
    await expect(label).toHaveText('800 м')
    expect(tiles).toHaveLength(0)

    await page.getByRole('button', { name: 'Показать растительность', exact: true }).click()
    await expect(vegetationSwitch(page)).toBeFocused()
    await vegetationSwitch(page).check()
    await expect.poll(() => calls.length).toBe(4)
    expect(calls[3]).toMatchObject({ radius_m: 800, blocks: ['satellite'] })
    await expect(vegetationTab(page)).toBeVisible()
    await expect(card(page, 'satellite')).toBeVisible()
    await expect.poll(() => tilesPresent(page)).toBe(false)
    const tabsY = await page.getByRole('tab').evaluateAll(tabs => tabs.map(tab => tab.getBoundingClientRect().y))
    expect(new Set(tabsY).size).toBe(1)
    const caption = page.getByRole('tab', { name: 'Что рядом', exact: true }).locator('span')
    expect(await caption.evaluate(span => {
        const text = document.createRange()
        text.selectNodeContents(span)
        return text.getClientRects().length
    })).toBe(1)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    await page.reload()
    await showAnalysisSheet(page)
    await expect(vegetationTab(page)).toBeVisible()
    await page.getByRole('button', { name: 'Настройки' }).click()
    await expect(vegetationSwitch(page)).toBeChecked()
})

test('radius keeps air and old NDVI separately until an explicit satellite request', async ({ page }, testInfo) => {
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
    await page.getByRole('button', { name: 'Настройки' }).click()
    await vegetationSwitch(page).check()
    await vegetationSwitch(page).press('Escape')
    await choosePoint(page)
    await expect(status(page, 'air')).toHaveText('Готово')
    await vegetationTab(page).click()
    await page.getByLabel('Дата снимка').selectOption('2024-05-07')
    await expect(page.locator('[data-satellite-coverage]')).toBeVisible()
    await expect.poll(() => tilesPresent(page)).toBe(true)
    await expect.poll(() => tileRequests.length).toBeGreaterThan(0)
    await page.getByRole('tab', { name: 'Обзор', exact: true }).click()
    await enterRadius(page, 500, 1000, () => expect(calls).toHaveLength(4))
    await expect.poll(() => calls.length).toBe(5)
    expect(calls[4]).toMatchObject({ radius_m: 1000, blocks: ['poi'] })
    await expect(status(page, 'air')).toHaveText('Готово')
    await expect(card(page, 'satellite')).toContainText('NDVI 0,31 для 500 м · Sentinel-2 · 07.05.2024')
    await expect.poll(() => tilesPresent(page)).toBe(false)
    await card(page, 'satellite').scrollIntoViewIfNeeded()
    await page.screenshot({ path: testInfo.outputPath('radius-with-stale-ndvi.png') })
    await vegetationTab(page).click()
    await expect(page.getByLabel('Дата снимка')).toBeHidden()
    await page.getByRole('button', { name: 'Пересчитать для 1000 м', exact: true }).click()
    await expect.poll(() => !!pendingRecalculation).toBe(true)
    expect(calls[5]).toMatchObject({ radius_m: 1000, date: '2024-05-07', blocks: ['satellite'] })
    await page.getByRole('button', { name: 'Настройки' }).click()
    await vegetationSwitch(page).uncheck()
    await expect(page.getByRole('tab', { name: 'Обзор', exact: true })).toHaveAttribute('aria-selected', 'true')
    const response = responseFor(pendingRecalculation.request().postDataJSON(), { satellite: 'READY' })
    await pendingRecalculation.fulfill({ json: response }).catch(() => {})
    await expect(vegetationTab(page)).toHaveCount(0)
    await expect(card(page, 'satellite')).toHaveCount(0)
    await expect.poll(() => tilesPresent(page)).toBe(false)
    await expect(status(page, 'air')).toHaveText('Готово')
    expect(calls.filter(request => request.blocks[0] === 'air')).toHaveLength(1)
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
        expect(calls).toHaveLength(2)
        if (session) {
            await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
            await session.detach()
        } else await page.mouse.up()
        await expect.poll(() => calls.length).toBe(3)
        expect(calls[2]).toMatchObject({ blocks: ['poi'], radius_m: Number(await slider.inputValue()) })
        expect(calls[2].radius_m).toBeGreaterThan(500)
        await expect(page.locator('.pa-map-radius-label')).toHaveText(`${calls[2].radius_m} м`)
    } finally {
        if (phone) await page.close()
    }
})
