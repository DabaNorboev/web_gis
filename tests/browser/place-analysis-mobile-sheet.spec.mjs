import { expect, test } from '@playwright/test'
import { responseFor } from '../frontend/fixtures/place-analysis.mjs'
import { pointReference } from '../frontend/fixtures/point-address-reference.mjs'

test.use({ isMobile: true, hasTouch: true })

async function swipeHandle(page, handle, distance, beforeRelease) {
    const box = await handle.boundingBox()
    const x = Math.round(box.x + box.width / 2)
    const y = Math.round(box.y + box.height / 2)
    const session = await page.context().newCDPSession(page)
    try {
        await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] })
        for (const fraction of [.25, .5, 1]) {
            await session.send('Input.dispatchTouchEvent', {
                type: 'touchMove', touchPoints: [{ x, y: Math.round(y + fraction * distance) }],
            })
        }
        await beforeRelease()
        await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    } finally {
        await session.detach()
    }
}

function camera(page) {
    return page.evaluate(() => {
        const map = window.__smokeMapIn('.pa-map')
        return [map.getCenter().toArray(), map.getZoom(), map.getCanvas().getBoundingClientRect().toJSON()]
    })
}

async function expectUncovered(locator, overlay) {
    await expect(locator).toBeInViewport({ ratio: 1 })
    const [target, cover] = await Promise.all([locator.boundingBox(), overlay.boundingBox()])
    expect(target.y + target.height).toBeLessThanOrEqual(cover.y)
}

test('mobile sheet keeps the map, selection and radius flow at all three positions', async ({ page }, testInfo) => {
    const width = page.viewportSize().width
    test.skip(width > 820, 'Mobile-only sheet')
    await page.setViewportSize({ width, height: width === 320 ? 500 : 844 })
    const checks = [], analyses = []
    await page.route('**/api/v1/addresses/resolve-point', route => route.fulfill({ json: pointReference() }))
    await page.route('**/api/v1/satellite/**', route => route.fulfill({
        contentType: 'image/png',
        body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64'),
    }))
    await page.route('**/api/v1/place-analysis/selection', route => {
        const request = route.request().postDataJSON()
        checks.push(request)
        const { radius_m, ...point } = request
        const area = responseFor({ place: { kind: 'point', ...point }, radius_m }).analysis_area
        return route.fulfill({ json: { status: 'INSIDE', point, radius_m, analysis_area: area } })
    })
    await page.route('**/api/v1/place-analysis', route => {
        const request = route.request().postDataJSON()
        analyses.push(request)
        return route.fulfill({ json: responseFor(request, { poi: 'READY', air: 'READY', satellite: 'READY' }) })
    })
    const sheet = page.getByRole('complementary', { name: 'Панель анализа места' })
    const handle = page.locator('.pa-sheet-handle')
    const map = page.locator('.pa-map')
    const tabs = page.getByRole('tab')
    const poi = page.locator('[data-analysis-block="poi"]')
    const air = page.locator('[data-analysis-block="air"]')
    const search = page.getByRole('combobox', { name: /адрес/i })

    await page.goto('/')
    await expect(sheet).toHaveAttribute('data-position', 'collapsed')
    await expect(tabs).toHaveCount(0)
    await expect(search).toBeInViewport({ ratio: 1 })
    await handle.tap()
    await expect(sheet).toHaveAttribute('data-position', 'half')
    await expect(tabs).toHaveCount(0)
    await expect(sheet.getByRole('button', { name: 'Найти адрес', exact: true })).toBeInViewport({ ratio: 1 })
    await expect(sheet.getByRole('button', { name: 'Выбрать точку', exact: true })).toBeInViewport({ ratio: 1 })
    const point = page.getByRole('button', { name: 'Точка на карте', exact: true })
    await point.press('Enter')
    await page.getByRole('link', { name: 'К содержанию анализа' }).press('Enter')
    await expect(map).toBeFocused()
    await map.press('Escape')
    await expect(sheet).toHaveAttribute('data-position', 'half')
    await expect(point).toBeFocused()
    await handle.press('Home')

    await point.tap()
    await expect(handle).toBeHidden()
    const beforeDraft = await camera(page)
    await map.tap({ position: { x: 108, y: 132 } })
    const confirmation = page.getByRole('dialog', { name: 'Подтвердите точку' })
    await expect(confirmation).toBeInViewport({ ratio: 1 })
    await expect(confirmation.getByText('Радиус 500 м', { exact: true })).toBeVisible()
    await expect(confirmation).toContainText('Synthetic reference 1')
    await expectUncovered(map.locator('.pa-map-pending'), confirmation)
    expect(await camera(page)).toEqual(beforeDraft)
    expect(checks).toHaveLength(1)
    expect(analyses).toHaveLength(0)
    await page.screenshot({ path: testInfo.outputPath('01-confirm-point.png') })
    await confirmation.getByRole('button', { name: 'Использовать точку' }).tap()

    await expect(sheet).toHaveAttribute('data-position', 'half')
    await expect(confirmation).toHaveCount(0)
    await expect(sheet.getByRole('heading', { name: 'Точка на карте' })).toBeInViewport({ ratio: 1 })
    await expect(poi.getByRole('status')).toHaveText('Готово')
    await expect(poi).toBeInViewport()
    await expect(air.getByRole('status')).toHaveText('Готово')
    await expect(tabs).toHaveText(['Обзор', 'Что рядом', 'Воздух'])
    expect(analyses.map(request => request.blocks[0]).sort()).toEqual(['air', 'poi'])
    await expectUncovered(map.locator('.pa-map-pin'), sheet)
    const before = await camera(page)
    const halfY = (await sheet.boundingBox()).y
    await page.screenshot({ path: testInfo.outputPath('02-overview-half.png') })
    await swipeHandle(page, handle, -72, async () => {
        await expect.poll(async () => (await sheet.boundingBox()).y).toBeLessThan(halfY - 24)
    })
    await expect(sheet).toHaveAttribute('data-position', 'full')
    await expect(tabs.first()).toHaveAttribute('aria-selected', 'true')
    expect(await camera(page)).toEqual(before)
    await air.scrollIntoViewIfNeeded()
    await expect(air).toBeInViewport()
    const scroll = sheet.locator('.pa-panel__details')
    const previousScroll = await scroll.evaluate(element => element.scrollTop)
    await expect(handle).toHaveAccessibleName(/Показать карту/)
    await handle.tap()
    await expect(sheet).toHaveAttribute('data-position', 'collapsed')
    await expectUncovered(map.locator('.pa-map-pin'), sheet)
    await expect(handle).toHaveAccessibleName(/Показать результаты/)
    await handle.press('Enter')
    await expect(sheet).toHaveAttribute('data-position', 'full')
    await expect(tabs.first()).toHaveAttribute('aria-selected', 'true')
    expect(await scroll.evaluate(element => element.scrollTop)).toBeCloseTo(previousScroll, 0)
    await handle.press('Escape')
    await expect(sheet).toHaveAttribute('data-position', 'collapsed')
    await expect(tabs).toHaveCount(0)
    await expect(handle).toBeFocused()
    expect(await camera(page)).toEqual(before)
    await handle.press('ArrowUp')
    await expect(sheet).toHaveAttribute('data-position', 'half')
    await expect(tabs.first()).toHaveAttribute('aria-selected', 'true')
    expect(await scroll.evaluate(element => element.scrollTop)).toBeCloseTo(previousScroll, 0)
    await scroll.evaluate(element => { element.scrollTop = 0 })

    await page.getByRole('button', { name: 'Радиус 500 м', exact: true }).click()
    const radius = page.getByRole('spinbutton', { name: 'Радиус анализа:' })
    await expect(radius).toBeInViewport({ ratio: 1 })
    await radius.fill('800')
    expect(analyses).toHaveLength(2)
    await radius.press('Enter')
    await radius.press('Escape')
    await expect(page.getByRole('button', { name: 'Радиус 800 м', exact: true })).toBeFocused()
    await expect(page.getByRole('button', { name: 'Радиус 800 м', exact: true })).toBeInViewport({ ratio: 1 })
    await expect(map.locator('.pa-map-radius-label')).toHaveText(/800 м/)
    await expect(air.getByRole('status')).toHaveText('Готово')
    expect(analyses).toHaveLength(3)
    expect(analyses[2]).toMatchObject({ blocks: ['poi'], radius_m: 800, place: analyses[0].place })
    await expect(sheet).toHaveAttribute('data-position', 'half')
    expect(await page.evaluate(() => ({
        x: window.scrollX, y: window.scrollY, width: document.documentElement.scrollWidth,
    }))).toEqual({ x: 0, y: 0, width })
    await page.screenshot({ path: testInfo.outputPath('03-radius-800.png') })

    await page.getByRole('button', { name: 'Настройки' }).click()
    const vegetation = page.getByRole('checkbox', { name: 'Показывать растительность (NDVI)' })
    await vegetation.check()
    await vegetation.press('Escape')
    await handle.press('End')
    await page.getByRole('tab', { name: 'Растительность' }).click()
    await expect(page.getByLabel('Дата снимка')).toHaveValue('2024-08-15')
    await page.getByLabel('Дата снимка').selectOption('2024-05-07')
    await expect(page.locator('[data-satellite-coverage]')).toBeVisible()
    await expect(page.getByLabel('Область на карте')).toHaveValue('circle')
    await page.getByRole('button', { name: 'Скрыть NDVI на карте' }).click()
    await page.getByRole('button', { name: 'Показать NDVI на карте' }).click()
    await expect(sheet).toHaveAttribute('data-position', 'collapsed')
    await expect(handle).toBeFocused()
    await expectUncovered(map.locator('.pa-map-pin'), sheet)
    await handle.tap()
    await expect(sheet).toHaveAttribute('data-position', 'full')
    await expect(page.getByRole('tab', { name: 'Растительность' })).toHaveAttribute('aria-selected', 'true')
    await page.getByRole('button', { name: 'Снимок', exact: true }).click()
    await expect(sheet).toHaveAttribute('data-position', 'collapsed')
    await expect(handle).toBeFocused()
    await handle.tap()
    await expect(sheet).toHaveAttribute('data-position', 'full')
    await expect(page.getByRole('tab', { name: 'Растительность' })).toHaveAttribute('aria-selected', 'true')
    await expect(page.getByRole('button', { name: 'Снимок', exact: true })).toHaveAttribute('aria-pressed', 'true')
    expect(analyses).toHaveLength(6)
    await page.getByRole('tab', { name: 'Обзор' }).click()
    await page.getByRole('button', { name: 'Радиус 800 м', exact: true }).click()
    await radius.fill('1000')
    await radius.press('Enter')
    await radius.press('Escape')
    await expect(map.locator('.pa-map-radius-label')).toHaveText(/1000 м/)
    await expect(page.getByText('NDVI 0,31 для 800 м · Sentinel-2 · 07.05.2024')).toBeVisible()
    expect(analyses).toHaveLength(7)
    expect(analyses[6]).toMatchObject({ blocks: ['poi'], radius_m: 1000 })
    const recalculate = page.getByRole('button', { name: 'Пересчитать для 1000 м', exact: true })
    await recalculate.evaluate(button => button.scrollIntoView({ block: 'center' }))
    await expect(recalculate).toBeInViewport({ ratio: 1 })
    await page.screenshot({ path: testInfo.outputPath('04-ndvi-waits.png') })
    await recalculate.click()
    await expect.poll(() => analyses.length).toBe(8)
    expect(analyses[7]).toMatchObject({ blocks: ['satellite'], radius_m: 1000, date: '2024-05-07' })
})
