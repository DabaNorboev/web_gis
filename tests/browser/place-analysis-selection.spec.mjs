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
        await chooseDraft(page)
        await expect(draftCard(page).getByRole('button', { name: 'Использовать точку' })).toBeFocused()
        expect(analyses).toHaveLength(0)
        expect(validations).toHaveLength(1)
        expect(validations[0].radius_m).toBe(500)
        const preview = () => page.evaluate(() => window.__smokeMapIn('.pa-map').getSource('pa-draft-radius').serialize().data)
        await expect.poll(async () => (await preview()).geometry?.type).toBe('Polygon')
        if (!phone) {
            await expect.poll(() => page.evaluate(() => {
                const map = window.__smokeMapIn('.pa-map')
                const canvas = map.getCanvas().getBoundingClientRect()
                const card = document.querySelector('.pa-point-card').getBoundingClientRect()
                const ring = map.getSource('pa-draft-radius').serialize().data.geometry?.coordinates[0]
                return !!ring?.length && ring.every(coordinates => {
                    const { x, y } = map.project(coordinates)
                    return x >= 0 && x <= canvas.width && y >= 0 && y <= canvas.height
                        && (x + canvas.left > card.right || y + canvas.top < card.top)
                })
            })).toBe(true)
        }

        const endDraft = await beginDrag(page, page.locator('.pa-map-pending[data-draggable]'), phone)
        expect(validations).toHaveLength(1)
        expect(analyses).toHaveLength(0)
        await endDraft()
        await expect.poll(() => validations.length).toBe(2)
        expect(validations[1].lon).not.toBe(validations[0].lon)
        expect(analyses).toHaveLength(0)
        await draftCard(page).getByRole('button', { name: 'Использовать точку' }).click()
        await expect(cardStatus(page, 'poi')).toHaveText('Готово')
        await expect.poll(() => analyses.length).toBe(3)
        expect(analyses[0].place).toEqual({ kind: 'point', lon: validations[1].lon, lat: validations[1].lat })
        await expect.poll(async () => (await preview()).type).toBe('FeatureCollection')

        const place = page.locator('header .pa-search-point')
        const move = page.getByRole('button', { name: 'Переместить точку' })
        await place.click()
        await move.click()
        await expect(page.getByText(/Перенос точки\. Перетащите маркер/)).toBeVisible()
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

test('cancelling autoload keeps ready results and lets the user retry one block', async ({ page }) => {
    const calls = []
    let holdSatellite = true
    const pending = []
    await page.route(analyzePath, route => {
        const input = route.request().postDataJSON()
        calls.push(input.blocks[0])
        if (input.blocks[0] === 'satellite' && holdSatellite) {
            pending.push(route)
            return
        }
        return route.fulfill({ json: responseFor(input, { poi: 'READY', satellite: 'READY' }) })
    })
    await page.goto('/')
    await chooseDraft(page)
    await draftCard(page).getByRole('button', { name: 'Использовать точку' }).click()
    await expect(cardStatus(page, 'poi')).toHaveText('Готово')
    await expect(cardStatus(page, 'satellite')).toHaveText('Загрузка…')
    await expect(page.locator('[data-analysis-block="satellite"] .pa-analysis-skeleton')).toBeVisible()
    await page.getByRole('button', { name: 'Отменить загрузку' }).click()
    await expect(cardStatus(page, 'poi')).toHaveText('Готово')
    await expect(cardStatus(page, 'satellite')).toHaveText('Данные можно загрузить.')
    await expect(pending[0].request().response()).resolves.toBeNull()
    holdSatellite = false
    await page.getByRole('button', { name: 'Загрузить растительность', exact: true }).click()
    await expect(cardStatus(page, 'satellite')).toHaveText('Дата не выбрана')
    expect(calls.toSorted()).toEqual(['air', 'poi', 'satellite', 'satellite'])
})
