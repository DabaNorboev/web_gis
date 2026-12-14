import { enableVegetation } from './support/map-controls.mjs'
import { expect, test } from '@playwright/test'
import { responseFor } from '../frontend/fixtures/place-analysis.mjs'

test.beforeEach(async ({ page }) => enableVegetation(page))

const previewPath = '**/api/v1/place-analysis/selection'
const analyzePath = '**/api/v1/place-analysis'
const draftCard = page => page.getByRole('dialog', { name: 'Подтвердите точку' })
const cardStatus = (page, block) => page.locator(`[data-analysis-block="${block}"] [role="status"]`)

async function chooseDraft(page) {
    await page.getByRole('button', { name: 'Точка на карте', exact: true }).press('Enter')
    await page.locator('.pa-map').press('Enter')
    await expect(draftCard(page)).toBeVisible()
}

// Exercise the actual touch drag on mobile. Activate native buttons via Playwright
// so the test does not depend on Chromium synthesizing a click just after a CDP gesture.
async function beginDrag(page, marker, touch) {
    await marker.scrollIntoViewIfNeeded()
    const box = await marker.boundingBox()
    const x = Math.round(box.x + box.width / 2)
    const y = Math.round(box.y + box.height / 2)
    const session = touch ? await page.context().newCDPSession(page) : null
    if (session) await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] })
    else {
        await page.mouse.move(x, y)
        await page.mouse.down()
    }
    for (const dx of [12, 24, 38]) {
        if (session) await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x + dx, y: y - 12 }] })
        else await page.mouse.move(x + dx, y - 12)
    }
    return async () => {
        if (session) {
            await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
            await session.detach()
        } else await page.mouse.up()
    }
}

test('point selection hint stays clear of the map controls', async ({ page }) => {
    const viewport = page.viewportSize()
    const desktop = viewport.width > 820
    if (desktop) await page.setViewportSize({ width: 1063, height: viewport.height })
    await page.goto('/')

    const point = page.getByRole('button', { name: 'Точка на карте', exact: true })
    await point.click()
    const hint = page.locator('.pa-pick-hint')
    const label = hint.getByRole('status')
    const cancel = hint.getByRole('button', { name: 'Отмена', exact: true })
    await expect(label).toHaveText('Укажите точку на карте')
    await expect.poll(() => label.evaluate(element => {
        const { left, top } = element.getBoundingClientRect()
        return element.contains(document.elementFromPoint(left + 2, top + 2))
    })).toBe(true)

    if (desktop) {
        const sidebar = page.getByRole('button', { name: 'Свернуть панель анализа' })
        const controls = page.getByRole('group', { name: 'Управление картой' }).getByRole('button', { name: 'Вид карты' })
        for (const control of [sidebar, controls]) {
            const box = await control.boundingBox()
            expect((await hint.boundingBox()).y).toBeGreaterThan(box.y + box.height)
        }
        await sidebar.click()
        await expect(page.getByRole('button', { name: 'Показать панель анализа' })).toBeVisible()
        await expect(label).toBeVisible()
    }

    await cancel.click()
    await expect(hint).toBeHidden()
    await expect(point).toBeFocused()
})

test('draft drag previews the server circle; moving an analyzed point starts only on release', async ({ browser, page: originalPage, baseURL }) => {
    const viewport = originalPage.viewportSize()
    const phone = viewport.width <= 820
    const page = phone ? await browser.newPage({ baseURL, viewport, hasTouch: true, isMobile: true }) : originalPage
    try {
        if (phone) await enableVegetation(page)
        const validations = [], analyses = []
        let outside = false
        await page.route(previewPath, route => {
            const input = route.request().postDataJSON()
            validations.push(input)
            if (outside) return route.fulfill({ status: 422, json: { code: 'OUTSIDE_SERVICE_AREA' } })
            const { radius_m, ...point } = input
            if (!radius_m) return route.fulfill({ json: { status: 'INSIDE' } })
            const geometry = responseFor({ place: { kind: 'point', ...point }, radius_m }).analysis_area
            return route.fulfill({ json: { status: 'INSIDE', point, radius_m, analysis_area: geometry } })
        })
        await page.route(analyzePath, route => {
            const input = route.request().postDataJSON()
            analyses.push(input)
            return route.fulfill({ json: responseFor(input, { poi: 'READY' }) })
        })
        await page.goto('/')
        const mapControl = page.locator('.pa-map')
        await page.getByRole('button', { name: 'Точка на карте', exact: true }).press('Enter')
        const bounds = await mapControl.boundingBox()
        const click = { x: Math.round(bounds.width * .67), y: Math.round(bounds.height * .58) }
        const camera = () => page.evaluate(() => {
            const map = window.__smokeMapIn('.pa-map')
            return { center: map.getCenter().toArray(), zoom: map.getZoom(), bearing: map.getBearing(), pitch: map.getPitch() }
        })
        const beforeDraft = await camera()
        if (phone) await mapControl.tap({ position: click })
        else await mapControl.click({ position: click })
        await expect(draftCard(page).getByRole('button', { name: 'Использовать точку' })).toBeFocused()
        expect(analyses).toHaveLength(0)
        expect(validations).toHaveLength(1)
        expect(validations[0].radius_m).toBe(500)
        const preview = () => page.evaluate(() => window.__smokeMapIn('.pa-map').getSource('pa-draft-radius').serialize().data)
        await expect.poll(async () => (await preview()).geometry?.type).toBe('Polygon')
        expect(await camera()).toEqual(beforeDraft)
        const marker = page.locator('.pa-map-pending[data-draggable]')
        const markerBox = await marker.boundingBox()
        const x = markerBox.x + markerBox.width / 2
        const y = markerBox.y + markerBox.height / 2
        expect(Math.abs(x - bounds.x - click.x)).toBeLessThan(2)
        expect(Math.abs(y - bounds.y - click.y)).toBeLessThan(2)
        const card = await draftCard(page).boundingBox()
        expect(x).toBeGreaterThan(card.x)
        expect(x).toBeLessThan(card.x + card.width)
        expect(Math.min(Math.abs(y - card.y), Math.abs(y - card.y - card.height))).toBeLessThanOrEqual(19)
        await expect(draftCard(page)).toBeInViewport({ ratio: 1 })

        const endDraft = await beginDrag(page, marker, phone)
        expect(validations).toHaveLength(1)
        expect(analyses).toHaveLength(0)
        await endDraft()
        await expect.poll(() => validations.length).toBe(2)
        expect(validations[1].lon).not.toBe(validations[0].lon)
        expect(analyses).toHaveLength(0)
        await expect.poll(camera).toEqual(beforeDraft)
        await draftCard(page).getByRole('button', { name: 'Использовать точку' }).click()
        await expect(cardStatus(page, 'poi')).toHaveText('Готово')
        await expect.poll(() => analyses.length).toBe(3)
        expect(analyses[0].place).toEqual({ kind: 'point', lon: validations[1].lon, lat: validations[1].lat })
        await expect.poll(async () => (await preview()).type).toBe('FeatureCollection')

        const place = page.locator('header .pa-search-point')
        const move = page.getByRole('button', { name: 'Сдвинуть текущий маркер' })
        await place.click()
        await move.click()
        await expect(page.getByText(/Перетащите текущий маркер/)).toBeVisible()
        outside = true
        const endRejectedMove = await beginDrag(page, page.locator('.pa-map-pending.is-moving'), phone)
        expect(validations).toHaveLength(2)
        await endRejectedMove()
        await expect.poll(() => validations.length).toBe(3)
        await expect(page.getByRole('alert').filter({ hasText: /Красноярска/ })).toBeVisible()
        await expect(cardStatus(page, 'poi')).toHaveText('Готово')
        expect(analyses).toHaveLength(3)
        const cancel = page.locator('.pa-move-hint').getByRole('button', { name: 'Отмена' })
        await cancel.click()
        await expect(place).toBeFocused()
        await expect(place).toHaveAttribute('aria-expanded', 'false')

        outside = false
        await place.click()
        await move.click()
        await expect(place).toHaveAttribute('aria-pressed', 'true')
        const endMove = await beginDrag(page, page.locator('.pa-map-pending.is-moving'), phone)
        expect(analyses).toHaveLength(3)
        expect(validations).toHaveLength(3)
        await endMove()
        await expect.poll(() => analyses.length).toBe(6)
        expect(validations).toHaveLength(4)
        expect(new Set(analyses.slice(3).map(req => JSON.stringify(req.place)))).toEqual(new Set([
            JSON.stringify({ kind: 'point', lon: validations[3].lon, lat: validations[3].lat }),
        ]))
        expect(validations[3].lon).not.toBe(validations[1].lon)
        await expect(place).toHaveAttribute('aria-expanded', 'false')
        await expect(cardStatus(page, 'poi')).toHaveText('Готово')
    } finally {
        if (phone) await page.close()
    }
})

test('cancelling autoload keeps ready results and continues only cancelled blocks', async ({ page }) => {
    const calls = []
    let holdInitial = true
    const pending = []
    await page.route(analyzePath, route => {
        const input = route.request().postDataJSON()
        calls.push(input.blocks[0])
        if (input.blocks[0] !== 'poi' && holdInitial) {
            pending.push(route)
            return
        }
        return route.fulfill({ json: responseFor(input, { poi: 'READY', satellite: 'READY', air: 'READY' }) })
    })
    await page.goto('/')
    await chooseDraft(page)
    await draftCard(page).getByRole('button', { name: 'Использовать точку' }).click()
    await expect(cardStatus(page, 'poi')).toHaveText('Готово')
    await expect(cardStatus(page, 'satellite')).toHaveText('Загрузка…')
    await expect.poll(() => pending.length).toBe(2)
    await expect(page.locator('[data-analysis-block="satellite"] .pa-analysis-skeleton')).toBeVisible()
    await page.getByRole('button', { name: 'Отменить загрузку' }).click()
    const status = page.locator('.pa-selection-context').getByRole('status')
    const resume = page.getByRole('button', { name: 'Загрузить анализ', exact: true })
    await expect(status).toHaveText('Загрузка отменена')
    await expect(resume).toBeFocused()
    await expect(cardStatus(page, 'poi')).toHaveText('Готово')
    await expect(cardStatus(page, 'satellite')).toHaveText('Не загружено')
    await expect(cardStatus(page, 'air')).toHaveText('Не загружено')
    await Promise.all(pending.map(route => expect(route.request().response()).resolves.toBeNull()))
    holdInitial = false
    await page.getByRole('button', { name: 'Загрузить растительность', exact: true }).click()
    await expect(cardStatus(page, 'satellite')).toHaveText('Наблюдение готово')
    await expect(resume).toBeVisible()
    await resume.press('Enter')
    await expect(cardStatus(page, 'air')).toHaveText('Готово')
    await expect(cardStatus(page, 'poi')).toHaveText('Готово')
    await expect(resume).toBeHidden()
    expect(calls.toSorted()).toEqual(['air', 'air', 'poi', 'satellite', 'satellite', 'satellite'])
})
