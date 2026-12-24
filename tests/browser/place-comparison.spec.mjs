import { test, expect } from '@playwright/test'
import { infrastructureResponse, markSelectedSatelliteUnusable, normalized, recommendLatest, responseFor } from '../frontend/fixtures/place-analysis.mjs'
import { enablePlaceComparison, openMapSettings, showAnalysisSheet, startPointSelection } from './support/map-controls.mjs'
import { addressObject, places, searchResponse } from './fixtures.mjs'
import { pointReference } from '../frontend/fixtures/point-address-reference.mjs'

function addressResponse(id) {
    const place = { ...places.a, id, lon: .4, lat: .5 }
    return { address: { id, label: place.label, object: addressObject(place), bounds: [.4, .5, .4, .5],
        source: 'OpenStreetMap', dataset_import_id: 1, observed_at: null, source_updated_at: null, reason: 'Synthetic' },
    capabilities: { resolver_version: 1, selected_profile_version: 1 } }
}

const comparisonTile = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGO4pOsGAAMaAUYOwgtKAAAAAElFTkSuQmCC', 'base64')
const comparisonStation = (id, name, distance, value) => ({ id, name, source: 'air.krasn.ru/project/9', status:'UNKNOWN',
    lon: 92.85, lat: 56.017, crs:'EPSG:4326', distance_m: distance,
    coordinate_reason:'A11_OPERATOR_MAP_INTERPRETATION',
    coordinate_provenance:{ raw_file:'raw/air-project9-api.json', source_id:id }, selected:false, group:'unlocated',
    latest:{ observed_at_raw:'2026-08-09 00:00:00', observed_at_utc:null, value, row_present:true, missing_reason:null, qc:'UNKNOWN', qc_reason:'SOURCE_QC_NOT_PROVIDED' },
    history:{ status:'AVAILABLE', reason:null, first_observed_at_raw:'2026-08-09 00:00:00', last_observed_at_raw:'2026-08-09 00:00:00', row_count:1, null_values:0, missing_hour_bins:2 } })

const compare = page => page.getByRole('region', { name: 'Сравнение мест' })
const toggle = (page, key) => compare(page).locator(`#pa-compare-${key}-toggle`)
const block = (page, key) => compare(page).locator(`#pa-compare-${key}`)
const showMapLayer = (page, key) => block(page, key).getByRole('button', { name: /^Показать на карте/ })
const poiCount = (page, category, side) => block(page, 'poi').locator(`[data-category="${category}"] [data-side="${side}"]`)
const detail = (page, key, side) => block(page, key).locator(`[data-side="${side}"]`)
const dateButton = (page, date) => block(page, 'satellite').getByRole('group', { name: 'Общая дата снимка' })
    .getByRole('button', { name: date, exact: true })
const firstSummary = page => compare(page).locator('details.pa-comparison__first-summary')
async function openBlock(page, key) {
    if (await toggle(page, key).getAttribute('aria-expanded') === 'false') await toggle(page, key).press('Enter')
}
const mapSide = (page, side) => page.getByRole('button', { name: 'Показать ' + side + ' на карте', exact: true })
const placeCard = (page, letter) => compare(page).getByLabel(new RegExp(`^Место ${letter}:`))
const emptyPlace = page => compare(page).getByRole('group', { name: 'Место Б', exact: true })
const editPlace = (page, letter) => compare(page).getByLabel(`Редактировать место ${letter}`, { exact: true })
const zone = page => compare(page).locator('.pa-comparison__zone-menu summary')

async function chooseA(page) {
    await page.goto('/')
    await expect.poll(() => page.evaluate(() => !!window.__smokeMapIn('.pa-map')?.isStyleLoaded())).toBe(true)
    await page.getByRole('button', { name: 'Точка на карте', exact: true }).press('Enter')
    await page.keyboard.press('Enter')
    await page.getByRole('button', { name: 'Использовать точку', exact: true }).press('Enter')
    await expect(page.getByRole('button', { name: 'Сравнить с другим местом' })).toBeVisible()
}

async function setup(page, { comparisonEnabled = true, recommendDate = false } = {}) {
    if (comparisonEnabled) await enablePlaceComparison(page)
    await page.route('**/api/v1/addresses/resolve-point', route => route.fulfill({ json: pointReference() }))
    await page.route('**/api/v1/place-analysis/comparison', route => route.fulfill({ json: {
        distance_m: 4400, overlap_fraction: 0, intersection: null,
    } }))
    const calls = []
    await page.route('**/api/v1/place-analysis', route => {
        const input = normalized(route.request().postDataJSON())
        calls.push(input)
        const response = responseFor(input, { poi: 'READY', satellite: 'READY', air: 'READY' })
        if (recommendDate && !input.date && response.blocks.satellite) recommendLatest(response.blocks.satellite.data)
        return route.fulfill({ json: response })
    })
    return calls
}

async function chooseBPoint(page, lon, lat = 56.017) {
    await emptyPlace(page).getByRole('button', { name: 'Выбрать на карте', exact: true }).click()
    await page.evaluate(center => window.__smokeMapIn('.pa-map').jumpTo({ center, zoom: 12 }), [lon, lat])
    await page.locator('.pa-map').press('Enter')
}

test('comparison loads on demand and a failed download leaves analysis accessible', async ({ page }) => {
    await setup(page)
    let requests = 0
    await page.route('**/assets/PlaceComparisonPanel-*.js', route => {
        requests++
        return route.abort()
    })
    await chooseA(page)
    expect(requests).toBe(0)
    const action = page.getByRole('button', { name: 'Сравнить с другим местом' })
    await action.press('Enter')
    await expect(page.getByText('Не удалось загрузить сравнение.')).toBeVisible()
    expect(requests).toBe(1)
    await page.getByRole('button', { name: 'Вернуться к анализу' }).press('Enter')
    await expect(action).toBeFocused()
})

test('comparison is opt-in and its setting is saved in the browser', async ({ page }) => {
    await setup(page, { comparisonEnabled: false })
    const settings = page.getByRole('button', { name: 'Настройки', exact: true })
    const preference = page.getByRole('checkbox', { name: 'Сравнение мест', exact: true })
    const overviewAction = page.getByRole('button', { name: 'Сравнить с другим местом' })

    await page.goto('/')
    await expect.poll(() => page.evaluate(() => !!window.__smokeMapIn('.pa-map')?.isStyleLoaded())).toBe(true)
    await settings.click()
    await expect(preference).not.toBeChecked()
    await settings.click()
    await startPointSelection(page)
    await page.locator('.pa-map').press('Enter')
    const draft = page.getByRole('dialog', { name: 'Подтвердите точку' })
    await expect(draft).toBeVisible()
    await expect(draft.getByRole('button', { name: 'Добавить в сравнение' })).toHaveCount(0)
    await draft.getByRole('button', { name: 'Использовать точку', exact: true }).press('Enter')
    await expect(overviewAction).toHaveCount(0)

    await settings.click()
    await preference.check()
    await settings.click()
    await overviewAction.press('Enter')
    await expect(emptyPlace(page)).toBeVisible()
    await settings.click()
    await preference.uncheck()
    await expect(emptyPlace(page)).toHaveCount(0)
    await expect(overviewAction).toHaveCount(0)

    await preference.check()
    await page.reload()
    await settings.click()
    await expect(preference).toBeChecked()
})

test('adds confirmed map points to comparison and swaps the place labels on the map', async ({ page }, info) => {
    const calls = await setup(page)
    await page.route('**/api/v1/addresses/resolve-point', route => {
        const { lon } = route.request().postDataJSON()
        return route.fulfill({ json: lon > 92.91 ? pointReference('NEARBY', ['osm:way:1', 'osm:way:2']) : pointReference() })
    })
    const card = page.getByRole('dialog', { name: 'Подтвердите точку' })
    const markerOrder = () => page.locator('.pa-map .pa-comparison-badge').evaluateAll(badges =>
        badges.sort((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left)
            .map(badge => badge.textContent))

    await page.goto('/')
    await expect.poll(() => page.evaluate(() => !!window.__smokeMapIn('.pa-map')?.isStyleLoaded())).toBe(true)
    await startPointSelection(page)
    await page.locator('.pa-map').press('Enter')
    await expect(card).toContainText('Synthetic reference 1')
    await card.getByRole('button', { name: 'Добавить в сравнение' }).click()
    await expect(placeCard(page, 'А')).toContainText('Ориентир: Synthetic reference 1')
    await expect(placeCard(page, 'А')).toContainText('56.01000, 92.85000')
    const summary = firstSummary(page).locator(':scope > summary')
    await expect(summary).toHaveText('Результаты места А')
    for (const key of ['poi', 'air', 'satellite']) await expect(block(page, key)).toBeHidden()
    await expect(emptyPlace(page).getByRole('button', { name: 'Указать адрес' })).toBeInViewport({ ratio: 1 })
    await expect(emptyPlace(page).getByRole('button', { name: 'Выбрать на карте' })).toBeInViewport({ ratio: 1 })
    const [aCard, bCard] = await Promise.all([placeCard(page, 'А').boundingBox(), emptyPlace(page).boundingBox()])
    expect(bCard.y + bCard.height).toBeLessThanOrEqual(aCard.y)
    await page.screenshot({ path: info.outputPath('choose-place.png') })
    await expect.poll(() => calls.length).toBe(4)
    await summary.press('Enter')
    await openBlock(page, 'poi')
    await expect(poiCount(page, 'pharmacy', 'a')).toContainText('1')
    await expect(compare(page).locator('.pa-comparison__blocks [data-side="b"]')).toHaveCount(0)
    await expect(block(page, 'poi').locator('.pa-comparison__track')).toHaveCount(0)
    await expect(compare(page).getByRole('button', { name: /Перетащить блок/ })).toHaveCount(0)
    expect(calls).toHaveLength(4)

    await compare(page).getByRole('button', { name: 'Закрыть сравнение' }).click()
    await expect(page.getByRole('button', { name: 'Сравнить с другим местом', exact: true })).toBeVisible()
    await expect.poll(() => calls.length).toBe(4)
    await startPointSelection(page)
    await page.evaluate(() => window.__smokeMapIn('.pa-map').jumpTo({ center: [92.92, 56.017], zoom: 12 }))
    await page.locator('.pa-map').press('Enter')
    await expect(card).toContainText('Synthetic reference 2')
    await card.getByRole('button', { name: 'Добавить в сравнение' }).click()
    await expect(compare(page).getByRole('heading', { name: 'Сравнение мест' })).toBeFocused()
    await expect(placeCard(page, 'Б')).toContainText('Точка на карте')
    await expect(placeCard(page, 'Б')).toContainText('56.01700, 92.92000')
    await expect(placeCard(page, 'Б')).not.toContainText('Ориентир:')
    await expect(placeCard(page, 'А')).toContainText('Ориентир: Synthetic reference 1')
    await expect(firstSummary(page)).toHaveCount(0)
    for (const key of ['poi', 'air', 'satellite']) await expect(toggle(page, key)).toHaveAttribute('aria-expanded', 'true')
    await expect.poll(() => calls.length).toBe(7)
    expect(calls.slice(4).every(call => call.place.kind === 'point' && call.place.lon > 92.91)).toBe(true)
    await expect.poll(markerOrder).toEqual(['А', 'Б'])
    await expect(zone(page)).toHaveText(/Общий радиус: 500\s*м/)
    for (const letter of ['А', 'Б']) await expect(placeCard(page, letter)).not.toContainText('Радиус')

    const mobile = info.project.name.startsWith('phone')
    if (mobile) {
        await showAnalysisSheet(page, 'half')
        await expect(page.locator('#pa-panel')).toHaveAttribute('data-position', 'half')
    }
    await editPlace(page, 'Б').click()
    if (mobile) await expect(page.locator('#pa-panel')).toHaveAttribute('data-position', 'full')
    await compare(page).getByRole('textbox', { name: 'Название места Б' }).fill('Дом')
    await compare(page).getByRole('button', { name: 'Сохранить', exact: true }).click()
    await expect(placeCard(page, 'Б')).toContainText('Дом')

    await compare(page).getByRole('button', { name: 'Поменять А и Б местами' }).click()
    await expect.poll(markerOrder).toEqual(['Б', 'А'])
    await expect(placeCard(page, 'А')).toContainText('Дом')
    await placeCard(page, 'А').getByText('Дом', { exact: true }).click()
    await expect(compare(page).getByRole('button', { name: 'Заменить адресом' })).toBeHidden()
    await expect(placeCard(page, 'А')).toContainText('Точка на карте')
    await expect(placeCard(page, 'А')).toContainText('56.01700, 92.92000')
    await editPlace(page, 'А').press('Enter')
    const address = compare(page).getByRole('button', { name: 'Заменить адресом', exact: true })
    await expect(address).toBeVisible()
    await editPlace(page, 'Б').press('Enter')
    await expect(address).toHaveCount(1)
    await address.press('Escape')
    await expect(address).toBeHidden()
    await expect(editPlace(page, 'Б')).toBeFocused()
    await editPlace(page, 'Б').click()
    await compare(page).getByRole('heading', { name: 'Сравнение мест' }).click()
    await expect(address).toBeHidden()
    await placeCard(page, 'А').getByRole('button', { name: 'Показать место А на карте' }).click()
    await expect(mapSide(page, 'А')).toHaveAttribute('aria-pressed', 'true')
    await expect.poll(() => page.evaluate(() => window.__smokeMapIn('.pa-map').getCenter().lng)).toBeGreaterThan(92.91)
    if (info.project.name.startsWith('phone')) await expect(page.locator('#pa-panel')).toHaveAttribute('data-position', 'collapsed')
    await showAnalysisSheet(page, 'full')
    await placeCard(page, 'Б').getByRole('button', { name: 'Показать место Б на карте' }).click()
    await expect(mapSide(page, 'Б')).toHaveAttribute('aria-pressed', 'true')
    await expect.poll(() => page.evaluate(() => window.__smokeMapIn('.pa-map').getCenter().lng)).toBeLessThan(92.90)
    expect(calls).toHaveLength(7)
})

test('both zones render contrasting, distinct outlines on vector and satellite maps', async ({ page }) => {
    const calls = await setup(page)
    await page.route('**/api/v1/basemap/imagery/viewport', route => route.fulfill({ json: {
        provider: 'google', attribution: 'Test imagery', max_zoom: 18, tile_size: 256,
    } }))
    await page.route('**/api/v1/basemap/imagery/**?style=satellite', route =>
        route.fulfill({ contentType: 'image/png', body: comparisonTile }))
    await page.emulateMedia({ colorScheme: 'dark' })
    await chooseA(page)
    const mapView = page.getByRole('button', { name: 'Вид карты', exact: true })
    await mapView.click()
    await page.getByLabel('Тема подложки карты').selectOption('dark')
    await mapView.click()
    await page.getByRole('button', { name: 'Сравнить с другим местом' }).click()
    await chooseBPoint(page, 92.92)
    await expect(page.getByRole('dialog', { name: 'Подтвердите точку' })).toContainText('Synthetic reference 1')
    await page.getByRole('button', { name: 'Использовать точку для Б' }).press('Enter')
    await expect(placeCard(page, 'Б')).toContainText('Ориентир: Synthetic reference 1')
    await expect(page.locator('.pa-map-host')).toHaveAttribute('data-map-theme', 'dark')
    await expect(compare(page).getByText('Зоны не пересекаются', { exact: true })).toBeVisible()
    const { lon, lat } = calls[0].place
    const a = { coordinate: [lon + .0005, lat + .004], stroke: '37,98,107', gap: false }
    const b = { coordinate: [92.9205, 56.021], stroke: '72,52,118', gap: true }

    const sampleOutline = ({ coordinate, stroke }) => page.evaluate(({ coordinate, stroke }) => new Promise(resolve => {
        const map = window.__smokeMapIn('.pa-map')
        map.once('render', () => {
            const canvas = map.getCanvas(), gl = canvas.getContext('webgl2')
            // The fixture's polygon has a horizontal north edge through this point.
            const p = map.project(coordinate)
            const x = Math.round(p.x * canvas.width / canvas.clientWidth)
            const y = Math.round(canvas.height - p.y * canvas.height / canvas.clientHeight)
            const pixels = new Uint8Array(32 * 15 * 4)
            gl.readPixels(x - 16, y - 5, 32, 15, gl.RGBA, gl.UNSIGNED_BYTE, pixels)
            const colors = new Set()
            const centerRow = new Set()
            for (let i = 0; i < pixels.length; i += 4) {
                const color = pixels.slice(i, i + 3).join(',')
                colors.add(color)
                if (Math.floor(i / (32 * 4)) === 5) centerRow.add(color)
            }
            const background = pixels.slice(-4, -1).join(',')
            resolve({
                background,
                casing: colors.has('255,255,255'),
                stroke: colors.has(stroke),
                gap: centerRow.has(background),
            })
        })
        map.triggerRepaint()
    }), { coordinate, stroke })
    const luminance = color => color.split(',').map(Number).reduce((sum, channel, index) => {
        const srgb = channel / 255
        const linear = srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4
        return sum + linear * [0.2126, 0.7152, 0.0722][index]
    }, 0)
    const contrast = (a, b) => {
        const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y)
        return (high + 0.05) / (low + 0.05)
    }
    const expectOutline = async (side, background) => {
        await page.evaluate(center => window.__smokeMapIn('.pa-map').jumpTo({ center, zoom: 15 }), side.coordinate)
        const expected = { casing: true, stroke: true, gap: side.gap }
        if (background) expected.background = background
        await expect.poll(() => sampleOutline(side)).toMatchObject(expected)
        const { background: observed } = await sampleOutline(side)
        expect(Math.max(contrast(observed, '255,255,255'), contrast(observed, side.stroke))).toBeGreaterThanOrEqual(3)
    }
    for (const [hex, rgb] of [['#213e51', '33,62,81'], ['#252f38', '37,47,56'], ['#f0ece5', '240,236,229']]) {
        await page.evaluate(color => window.__smokeMapIn('.pa-map').setPaintProperty('background', 'background-color', color), hex)
        await expectOutline(a, rgb)
        await expectOutline(b, rgb)
    }
    await openMapSettings(page)
    await page.getByRole('button', { name: 'Спутниковый фон', exact: true }).press('Enter')
    await expect(page.locator('.pa-imagery-credit')).toBeVisible()
    await expectOutline(a, '210,45,70')
    await expectOutline(b, '210,45,70')
})

test('result sections can be reordered with mobile buttons or desktop drag handles', async ({ page }) => {
    await setup(page)
    await chooseA(page)
    await page.getByRole('button', { name: 'Сравнить с другим местом' }).click()
    await chooseBPoint(page, 92.92)
    await page.getByRole('button', { name: 'Использовать точку для Б' }).press('Enter')
    await expect(compare(page).getByRole('button', { name: /Перетащить место/ })).toHaveCount(0)
    for (const key of ['poi', 'air', 'satellite']) await toggle(page, key).press('Enter')

    const headings = compare(page).locator('.pa-comparison__blocks > .pa-comparison__block > h3')
    const order = compare(page).locator('.pa-comparison__section-order')
    if (page.viewportSize().width <= 820) {
        await expect(compare(page).getByRole('button', { name: /Перетащить блок/ })).toHaveCount(0)
        const poi = toggle(page, 'poi')
        const poiHelp = compare(page).getByLabel('Как это работает · Что рядом', { exact: true })
        const [headingBox, helpBox] = await Promise.all([poi.boundingBox(), poiHelp.boundingBox()])
        expect(headingBox.height).toBeGreaterThanOrEqual(44)
        expect(helpBox.width).toBeGreaterThanOrEqual(44)
        expect(helpBox.height).toBeGreaterThanOrEqual(44)
        expect(helpBox.x - headingBox.x - headingBox.width).toBeGreaterThanOrEqual(8)
        await poiHelp.click()
        await expect(compare(page).getByRole('region', { name: 'Справка · Что рядом' })).toBeVisible()
        await expect(poi).toHaveAttribute('aria-expanded', 'false')
        await poiHelp.press('Escape')
        await expect(poiHelp).toBeFocused()

        const orderButton = order.locator('summary')
        await orderButton.click()
        const moveAirUp = order.getByRole('button', { name: 'Поднять раздел «Воздух»' })
        const moveBox = await moveAirUp.boundingBox()
        expect(moveBox.width).toBeGreaterThanOrEqual(44)
        expect(moveBox.height).toBeGreaterThanOrEqual(44)
        await moveAirUp.press('Enter')
        await expect(headings).toHaveText(['Воздух', 'Что рядом', 'Растительность'])
        await expect(moveAirUp).toBeFocused()
        await expect(moveAirUp).toBeDisabled()
        await moveAirUp.press('Enter')
        await expect(headings).toHaveText(['Воздух', 'Что рядом', 'Растительность'])
        await moveAirUp.press('Escape')
        await expect(orderButton).toBeFocused()
        await expect(moveAirUp).toBeHidden()
        return
    }

    await expect(order).toBeHidden()
    async function drag(from, to) {
        const a = await from.boundingBox()
        const b = await to.boundingBox()
        await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2)
        await page.mouse.down()
        await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 12 })
        await page.mouse.up()
    }
    const grip = name => compare(page).getByRole('button', { name, exact: true })
    await drag(grip('Перетащить блок «Что рядом»'), grip('Перетащить блок «Воздух»'))
    await expect(headings).toHaveText(['Воздух', 'Что рядом', 'Растительность'])
})

test('reuses A, inherits its eligible date, switches map side, and edits B independently', async ({ page }, info) => {
    if (info.project.name === 'phone-320') await page.setViewportSize({ width: 320, height: 500 })
    const calls = await setup(page, { recommendDate: true })
    await chooseA(page)
    await page.getByRole('tab', { name: 'Растительность (NDVI)', exact: true }).click()
    await expect(page.getByLabel('Дата снимка', { exact: true })).toHaveValue('2024-08-15')
    expect(calls.filter(r => r.blocks.includes('satellite'))).toHaveLength(1)
    await page.getByRole('tab', { name: 'Обзор', exact: true }).click()
    await page.getByRole('button', { name: 'Сравнить с другим местом' }).click()
    await firstSummary(page).locator(':scope > summary').press('Enter')
    await openBlock(page, 'satellite')
    await expect(detail(page, 'satellite', 'a')).toContainText('0,44')
    await toggle(page, 'satellite').press('Enter')
    const before = calls.length

    await chooseBPoint(page, 92.92)
    await page.getByRole('button', { name: 'Использовать точку для Б' }).press('Enter')
    await openBlock(page, 'satellite')
    await expect(block(page, 'satellite')).toContainText('Без различий по NDVI · 0,44')
    await expect(dateButton(page, '15.08.2024')).toHaveAttribute('aria-pressed', 'true')
    await expect.poll(() => calls.slice(before).filter(r => r.place.lon > 92.91).length).toBe(3)
    expect(calls.slice(before).every(r => r.place.lon > 92.91)).toBe(true)
    expect(calls.slice(before).every(r => r.radius_m === 500 && r.date === '2024-08-15')).toBe(true)
    await mapSide(page, 'Б').click()
    await expect(mapSide(page, 'Б')).toHaveAttribute('aria-pressed', 'true')
    await expect.poll(() => page.evaluate(() => window.__smokeMapIn('.pa-map').getCenter().lng)).toBeGreaterThan(92.90)

    await zone(page).click()
    const separateRadius = compare(page).getByRole('checkbox', { name: 'Отдельный радиус для каждого места' })
    await separateRadius.check()
    const radiusA = compare(page).getByRole('slider', { name: 'Радиус А', exact: true })
    const radiusB = compare(page).getByRole('slider', { name: 'Радиус Б', exact: true })
    await radiusB.scrollIntoViewIfNeeded()
    await expect(radiusB).toBeInViewport({ ratio: .85 })
    if (info.project.name === 'short-desktop') {
        const { x, y, width, height } = await radiusB.boundingBox()
        const beforeDrag = calls.length
        await page.mouse.move(x + width * .38, y + height / 2)
        await page.mouse.down()
        try {
            await page.mouse.move(x + width - 1, y + height / 2, { steps: 4 })
            await expect(radiusB).toHaveAttribute('aria-valuetext', '1000 м')
            expect(calls).toHaveLength(beforeDrag)
        } finally {
            await page.mouse.up()
        }
    } else await radiusB.press('End')
    await expect(radiusB).toHaveAttribute('aria-valuetext', '1000 м')
    await expect(radiusA).toHaveValue('500')
    await radiusB.press('Escape')
    await expect(zone(page)).toHaveText('Радиусы мест')
    await expect(placeCard(page, 'А')).toContainText('Радиус А · 500 м')
    await expect(placeCard(page, 'Б')).toContainText('Радиус Б · 1000 м')
    await openBlock(page, 'poi')
    await expect(block(page, 'poi')).toContainText('Радиусы различаются.')
    await expect(mapSide(page, 'Б')).toHaveAttribute('aria-pressed', 'true')
    await openBlock(page, 'satellite')
    const beforeDate = calls.length
    await dateButton(page, '07.05.2024').click()
    await expect(detail(page, 'satellite', 'b')).toContainText('0,31')
    await expect(detail(page, 'satellite', 'a')).toContainText('0,31')
    expect(calls.slice(beforeDate).map(call => [call.place.lon > 92.91, call.date, call.blocks[0]]).sort())
        .toEqual([[false, '2024-05-07', 'satellite'], [true, '2024-05-07', 'satellite']])
    await expect(block(page, 'satellite')).toContainText('Разница NDVI недоступна — разные радиусы')
    await expect(detail(page, 'satellite', 'a')).toContainText('Радиус 500 м')
    await expect(detail(page, 'satellite', 'b')).toContainText('Радиус 1000 м')
    await mapSide(page, 'Б').click()
    await expect.poll(() => page.evaluate(() => {
        const map = window.__smokeMapIn('.pa-map')
        return map.getSource('pa-comparison').serialize().data.features.filter(feature => feature.properties.role === 'zone')
            .map(({ properties, geometry }) => [properties.letter, Math.round((geometry.coordinates[0][1][0] - geometry.coordinates[0][0][0]) * 1000)])
    })).toEqual([['Б', 6]])
    expect(calls.slice(before, beforeDate).every(r => r.place.lon > 92.91)).toBe(true)

    await mapSide(page, 'А').click()
    await expect.poll(() => page.evaluate(() => window.__smokeMapIn('.pa-map').getCenter().lng)).toBeLessThan(92.90)

    await zone(page).click()
    await separateRadius.uncheck()
    const sharedRadius = compare(page).getByRole('slider', { name: 'Общий радиус' })
    await expect(sharedRadius).toHaveValue('500')
    const beforeZone = calls.length
    await sharedRadius.press('Home')
    for (const isB of [false, true]) {
        await expect.poll(() => calls.slice(beforeZone).filter(item => (item.place.lon > 92.91) === isB
            && item.radius_m === 200).map(item => item.blocks[0]).sort()).toEqual(['poi', 'satellite'])
    }
    await sharedRadius.press('Escape')
    await expect(zone(page)).toHaveText(/Общий радиус: 200\s*м/)
    for (const letter of ['А', 'Б']) await expect(placeCard(page, letter)).not.toContainText('Радиус')
    await compare(page).getByRole('button', { name: 'Закрыть сравнение' }).click()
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
    await firstSummary(page).locator(':scope > summary').press('Enter')
    await openBlock(page, 'poi')
    await expect(poiCount(page, 'pharmacy', 'a')).toContainText('1')
    await expect.poll(() => calls.length).toBe(4)
    const before = calls.length
    await chooseBPoint(page, 93.01)
    await expect(page.getByText('Точку для анализа можно выбрать только в пределах Красноярска.')).toBeVisible()
    expect(calls.length).toBe(before)
    await page.locator('.pa-pick-hint').getByRole('button', { name: 'Отмена' }).click()
    await emptyPlace(page).getByRole('button', { name: 'Указать адрес' }).click()
    const search = compare(page).getByRole('combobox', { name: 'Поиск адреса места Б' })
    await expect(search).toBeFocused()
    const cardsBox = await compare(page).locator('.pa-comparison__places').boundingBox()
    const searchBox = await search.boundingBox()
    expect(searchBox.y - cardsBox.y - cardsBox.height).toBeLessThanOrEqual(16)
    await search.fill('Тестовая улица, 1')
    await search.press('Enter')
    await compare(page).getByRole('option').first().getByRole('button').click()
    await openBlock(page, 'poi')
    await expect(block(page, 'poi').getByText(/Одинаково.*аптеки 1/)).toBeVisible()
    expect(calls.slice(before).every(r => r.place.kind === 'address')).toBe(true)
})


test('using an address reference from the B draft keeps the first analysis', async ({ page }) => {
    const calls = await setup(page)
    await page.route('**/api/v1/addresses/osm%3Away%3A1', route => route.fulfill({ json: addressResponse('osm:way:1') }))
    await chooseA(page)
    await page.getByRole('button', { name: 'Сравнить с другим местом' }).click()
    await expect.poll(() => calls.length).toBe(4)
    await chooseBPoint(page, 92.92)
    await page.getByRole('button', { name: 'Анализировать по адресу', exact: true }).click()
    await openBlock(page, 'poi')
    await expect(block(page, 'poi').getByText(/Одинаково.*аптеки 1/)).toBeVisible()
    await expect.poll(() => calls.length).toBe(7)
    expect(calls.slice(4).every(r => r.place.kind === 'address' && r.place.address_id === 'osm:way:1')).toBe(true)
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
        await expect.poll(() => calls.length).toBe(4)
        await emptyPlace(page).getByRole('button', { name: 'Указать адрес' }).click()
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
        await expect(emptyPlace(page)).toContainText('Выберите место Б')
        expect(calls).toHaveLength(4)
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
    await showMapLayer(page, 'poi').press('Enter')
    await mapSide(page, 'Б').click()
    if (page.viewportSize().width > 820) {
        const sidebarToggle = await page.getByRole('button', { name: 'Свернуть панель анализа' }).boundingBox()
        const sidePicker = await page.getByRole('group', { name: 'На карте', exact: true }).boundingBox()
        expect(sidePicker.x).toBeGreaterThanOrEqual(sidebarToggle.x + sidebarToggle.width)
    }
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
    await showAnalysisSheet(page, 'full')
    for (const key of ['poi', 'air', 'satellite']) await toggle(page, key).press('Enter')
    await mapSide(page, 'А').click()
    await expect(school).toHaveCount(0)
    await page.locator('.pa-map-marker--pharmacy').evaluate(marker => marker.click())
    await expect(compare(page)).toHaveCount(0)
    await expect(page.getByRole('tab', { name: 'Что рядом' })).toHaveAttribute('aria-selected', 'true')
    await expect(page.locator('.pa-objects').getByRole('button', { pressed: true })).toContainText('Synthetic API pharmacy')
})

test('comparison shows one map layer independently of sections and keeps A visible while B retries', async ({ page }, info) => {
    const calls = await setup(page)
    let refused = false
    let release
    const hold = new Promise(resolve => { release = resolve })
    await page.route('**/api/v1/place-analysis', async route => {
        const input = normalized(route.request().postDataJSON())
        calls.push(input)
        const isB = input.place.lon > 92.91
        const data = responseFor(input, { poi: 'READY', satellite: 'READY', air: 'READY' })
        const poi = data.blocks.poi
        if (poi) {
            if (isB && !refused) {
                refused = true
                await hold
                return route.fulfill({ status: 503, json: { code: 'SERVICE_UNAVAILABLE' } })
            }
            const counts = { grocery: isB ? 1 : 4, pharmacy: 1, official_stop: 0, park: isB ? 0 : 1 }
            const example = poi.data.items[0]
            poi.data.items = Object.entries(counts).flatMap(([category, count]) => Array.from({ length: count }, (_, index) =>
                ({ ...example, id: `osm:node:${category === 'pharmacy' ? 100 : category === 'park' ? 200 : (isB ? 900 : 300) + index}`, category })))
            poi.data.counts_by_category = counts
            poi.data.count = poi.data.items.length
            poi.data.dataset_by_category = Object.fromEntries(Object.keys(counts).map(key => [key, 1]))
        }
        if (data.blocks.air) {
            data.blocks.air.data.stations = [comparisonStation('1001','Дальняя станция',2200,20), comparisonStation('1002','Ближайшая станция',isB ? 1430 : 640,12.8)]
            data.blocks.air.data.counts.unlocated = 2
            data.blocks.air.data.last_observed_at_raw = '2026-08-09 00:00:00'
        }
        return route.fulfill({ json: data })
    })
    await page.route('**/api/v1/weather/current', route => route.fulfill({ json: {
        reference: { lon: 92.85, lat: 56.01 }, valid_at: '2026-11-29T01:00:00Z',
        temperature_c: -3, wind_speed_m_s: 4, wind_direction_deg: 0,
    } }))
    let roseCalls = 0
    await page.route('**/api/v1/weather/wind-rose', route => {
        roseCalls++
        return route.fulfill({ json: {
            start_date: '2026-10-30', end_date: '2026-11-28', timezone: 'Asia/Krasnoyarsk', model: 'ECMWF IFS',
            expected_hours: 720, missing_hours: 20, calm_hours: 100, calm_share: 1 / 7,
            sectors: Array.from({ length: 8 }, (_, index) => ({
                direction_deg: 45 * index, hours: index === 0 ? 600 : 0, share: index === 0 ? 6 / 7 : 0,
            })),
        } })
    })
    await page.route('**/api/v1/satellite/**', route => route.fulfill({ contentType: 'image/png', body: comparisonTile }))
    if (info.project.name === 'short-desktop') await page.setViewportSize({ width: 1440, height: 900 })
    await chooseA(page)
    await page.getByRole('tab', { name: 'Растительность (NDVI)', exact: true }).click()
    await page.getByLabel('Дата снимка', { exact: true }).selectOption('2024-08-15')
    await page.getByRole('tab', { name: 'Обзор', exact: true }).click()
    await page.getByRole('button', { name: 'Сравнить с другим местом' }).click()
    await expect(emptyPlace(page)).toContainText('Выберите место Б')
    await expect(poiCount(page, 'grocery', 'b')).toHaveCount(0)
    await chooseBPoint(page, 92.92)
    await page.getByRole('button', { name: 'Использовать точку для Б' }).press('Enter')
    try {
        await expect(compare(page).getByText('Зоны не пересекаются', { exact: true })).toBeVisible()
        await expect(page.locator('.pa-map-marker, .pa-map-station')).toHaveCount(0)
        await toggle(page, 'poi').press('Enter')
        const beforeFrame = await toggle(page, 'poi').evaluate(button => {
            button.click()
            return new Promise(resolve => requestAnimationFrame(() => resolve({
                expanded: button.getAttribute('aria-expanded'),
                markers: document.querySelectorAll('.pa-map-marker.is-comparison-a').length,
            })))
        })
        expect(beforeFrame.expanded).toBe('true')
        expect(beforeFrame.markers).toBe(0)
        await showMapLayer(page, 'poi').press('Enter')
        const group = page.getByRole('button', { name: 'Продукты в группе: 4', exact: true })
        await expect(page.getByRole('button', { name: /в группе: 6/ })).toHaveCount(0)
        await expect(page.locator('.pa-map-marker--pharmacy:visible')).toHaveCount(1)
        await expect(page.locator('.pa-map-marker--park:visible')).toHaveCount(1)
        await group.press('Enter')
        const list = page.getByRole('region', { name: 'Объекты в группе', exact: true })
        await expect(list.locator('li')).toHaveCount(4)
        await expect(list.getByText('А', { exact: true })).toHaveCount(4)
        await list.getByRole('heading').press('Escape')
        await expect(group).toBeFocused()
        if (info.project.name.startsWith('phone')) {
            await expect(page.locator('#pa-panel')).toHaveAttribute('data-position', 'collapsed')
            await page.locator('.pa-sheet-handle').press('Enter')
            await expect(page.locator('#pa-panel')).toHaveAttribute('data-position', 'full')
        }
        await expect(poiCount(page, 'grocery', 'a')).toContainText('4')
        await expect(block(page, 'poi')).toContainText('Б · Загрузка…')
    } finally { release() }
    await expect(toggle(page, 'poi')).toHaveAccessibleDescription('Нужен повтор')
    await toggle(page, 'poi').press('Enter')
    await expect(toggle(page, 'poi').getByText('Нужен повтор')).toBeVisible()
    await expect(block(page, 'air')).toBeVisible()
    await toggle(page, 'poi').press('Enter')
    await compare(page).getByRole('button', { name: 'Повторить загрузку объектов' }).click()
    await expect(poiCount(page, 'grocery', 'b').locator('.pa-comparison__track span')).toHaveAttribute('style', 'width: 25%;')
    await expect(toggle(page, 'poi').getByText('Нужен повтор')).toHaveCount(0)
    const headings = block(page, 'poi').locator('.pa-comparison__poi-heading .pa-comparison__bars > span')
    await expect(headings).toHaveText(['Место А', 'Место Б'])
    const equalCounts = block(page, 'poi').locator('.pa-comparison__equal')
    await expect(equalCounts).toBeVisible()
    await expect(equalCounts).toContainText(/аптеки 1(?!\d)/)
    await expect(equalCounts).toContainText(/остановки 0(?!\d)/)
    await expect(block(page, 'poi').getByText(/Всего:|Полнота объектов/)).toHaveCount(0)
    await expect(page.locator('.pa-map-marker.is-comparison-b')).not.toHaveCount(0)
    const groceries = block(page, 'poi').getByRole('button', { name: 'Продукты', exact: true })
    await groceries.press('Enter')
    if (info.project.name.startsWith('phone')) {
        await openBlock(page, 'satellite')
        const fits = await page.locator('#pa-panel').evaluate(panel => {
            const scroll = panel.querySelector('.pa-panel__details')
            const top = panel.querySelector('.pa-comparison__top')
            const start = top.getBoundingClientRect().top
            scroll.scrollTop += 45
            const sticky = Math.abs(top.getBoundingClientRect().top - scroll.getBoundingClientRect().top) < 2
            return { sticky, fits: scroll.scrollWidth <= scroll.clientWidth && start >= scroll.getBoundingClientRect().top - 1 }
        })
        expect(fits).toEqual({ sticky: true, fits: true })
    }
    await openBlock(page, 'air')
    await expect(block(page, 'poi')).toBeVisible()
    await expect(groceries).toHaveAttribute('aria-pressed', 'true')
    const bMarkers = page.locator('.pa-map-marker.is-comparison-b')
    await expect(bMarkers).toHaveCount(1)
    await expect(page.locator('.pa-map-station')).toHaveCount(0)
    await expect(block(page, 'air')).toContainText('Одна станция для обоих')
    await expect(block(page, 'air')).toContainText('До станции по прямой')
    await expect(block(page, 'air').getByText('12,8', { exact: true })).toHaveCount(1)
    await expect(block(page, 'air').locator('.pa-comparison-bar')).toHaveCount(0)
    await expect(block(page, 'air').getByText('Ближайшая станция', { exact: false })).toHaveCount(1)
    await expect(detail(page, 'air', 'b')).toContainText('1,43 км')
    const wind = block(page, 'air').getByRole('region', { name: 'Ветер в Красноярске' })
    await expect(wind).toContainText('4 м/с')
    await expect(page.getByRole('region', { name: 'Ветер в Красноярске' })).toHaveCount(1)
    expect(roseCalls).toBe(0)
    await wind.getByRole('button', { name: 'Роза ветров', exact: true }).click()
    await expect(page.locator('.pa-wind__chart')).toBeVisible()
    expect(roseCalls).toBe(1)
    await openBlock(page, 'satellite')
    await expect(block(page, 'air')).toBeVisible()
    await expect(bMarkers).toHaveCount(1)
    await showMapLayer(page, 'air').press('Enter')
    await expect(bMarkers).toHaveCount(0)
    await expect(page.locator('.pa-map-station.is-selected')).toHaveCount(1)
    await expect.poll(() => page.locator('.pa-map-station__name').evaluate(label => {
        const sideSwitch = document.querySelector('.pa-comparison-map')
        return label.getBoundingClientRect().top >= sideSwitch.getBoundingClientRect().bottom
    })).toBe(true)
    await showAnalysisSheet(page, 'full')
    await expect(page.locator('.pa-wind__chart')).toBeVisible()
    await expect(block(page, 'satellite')).toContainText('Без различий по NDVI · 0,44')
    await expect(block(page, 'satellite').locator('.pa-comparison-bar')).toHaveCount(0)
    const activeRasters = () => page.evaluate(() => {
        const map = window.__smokeMapIn('.pa-map')
        return ['a', 'b'].map(side => map.getLayer(`pa-comparison-${side}-raster`)?.source ?? null)
    })
    await expect.poll(activeRasters).toEqual([null, null])
    await showMapLayer(page, 'satellite').press('Enter')
    await expect(page.locator('.pa-map-station, .pa-map-marker')).toHaveCount(0)
    await expect.poll(activeRasters).toEqual([expect.any(String), expect.any(String)])
    const layeredAboveRasters = await page.evaluate(() => {
        const layers = window.__smokeMapIn('.pa-map').getStyle().layers.map(layer => layer.id)
        const topRaster = Math.max(layers.indexOf('pa-comparison-a-raster'), layers.indexOf('pa-comparison-b-raster'))
        const outlines = ['a-casing', 'a-outline', 'b-casing', 'b-outline']
            .map(part => layers.indexOf(`pa-comparison-${part}`))
        return outlines.every((index, i) => index > (i === 0 ? topRaster : outlines[i - 1]))
    })
    expect(layeredAboveRasters).toBe(true)
    const layers = page.getByRole('button', { name: 'Слои карты', exact: true })
    await layers.press('Enter')
    const thematicRadios = page.locator('#pa-layers-body').getByRole('radio')
    await expect(thematicRadios).toHaveCount(4)
    await expect(page.locator('#pa-layers-body').getByRole('radio', { checked: true })).toHaveCount(1)
    await expect(page.getByRole('radio', { name: 'NDVI в зонах анализа', exact: true })).toBeChecked()
    await layers.press('Enter')
    const sampleMap = () => page.evaluate(() => new Promise(resolve => {
        const map = window.__smokeMapIn('.pa-map')
        const outlines = ['pa-comparison-outline', 'pa-comparison-a-casing', 'pa-comparison-a-outline',
            'pa-comparison-b-casing', 'pa-comparison-b-outline']
        // On a narrow map the stroke can cover the raster sample, even at the place center.
        for (const id of outlines) map.setLayoutProperty(id, 'visibility', 'none')
        map.once('render', () => {
            const canvas = map.getCanvas(), gl = canvas.getContext('webgl2')
            const samples = [[92.85, 56.01], [92.92, 56.017], [92.885, 56.0135]].map(coordinate => {
                const p = map.project(coordinate), rgba = new Uint8Array(4)
                gl.readPixels(Math.round(p.x * canvas.width / canvas.clientWidth),
                    Math.round(canvas.height - p.y * canvas.height / canvas.clientHeight), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, rgba)
                return [...rgba]
            })
            for (const id of outlines) map.setLayoutProperty(id, 'visibility', 'visible')
            resolve(samples)
        })
        map.triggerRepaint()
    }))
    await expect.poll(() => page.evaluate(() => window.__smokeMapIn('.pa-map').areTilesLoaded())).toBe(true)
    const withNdvi = await sampleMap()
    const callsBeforeHiding = calls.length
    await layers.press('Enter')
    await page.getByRole('radio', { name: 'Только зоны анализа' }).press('Space')
    await expect.poll(activeRasters).toEqual([null, null])
    const withoutNdvi = await sampleMap()
    expect(withNdvi[0]).not.toEqual(withoutNdvi[0])
    expect(withNdvi[1]).not.toEqual(withoutNdvi[1])
    expect(withNdvi[2]).toEqual(withoutNdvi[2])
    expect(calls).toHaveLength(callsBeforeHiding)
    await layers.press('Enter')
    await showAnalysisSheet(page, 'full')
    await expect(block(page, 'air')).toBeVisible()
    await expect(block(page, 'satellite')).toBeVisible()
    await dateButton(page, '07.05.2024').click()
    await expect(block(page, 'satellite')).toContainText('Без различий по NDVI · 0,31')
    await showMapLayer(page, 'air').press('Enter')
    await expect(page.locator('.pa-map-station.is-selected')).toHaveCount(1)
    await showAnalysisSheet(page, 'full')
    await toggle(page, 'satellite').press('Enter')
    await toggle(page, 'air').press('Enter')
    await toggle(page, 'poi').press('Enter')
    await expect(page.locator('.pa-map-station.is-selected')).toHaveCount(1)
    await expect(compare(page).getByRole('button', { expanded: true }).filter({ has: page.locator('.pa-comparison__block-label') })).toHaveCount(0)
    if (info.project.name === 'short-desktop') {
        const visible = await toggle(page, 'satellite').evaluate(el => el.getBoundingClientRect().bottom <= innerHeight)
        expect(visible).toBe(true)
    }
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    await page.screenshot({ path: info.outputPath('comparison.png') })

    await expect(page.getByRole('button', { name: 'Оба', exact: true })).toHaveAttribute('aria-pressed', 'true')
    await expect(page.locator('.pa-comparison-map-label')).toContainText('4,4')
    await expect(page.locator('.pa-map .pa-comparison-badge')).toHaveCount(2)
    if (info.project.name.startsWith('phone')) {
        const handle = page.locator('.pa-sheet-handle')
        await handle.press('ArrowDown')
        await handle.press('End')
        await expect.poll(() => page.locator('.pa-map .pa-comparison-badge').evaluateAll(badges => {
            const sheetTop = document.querySelector('#pa-panel').getBoundingClientRect().top
            return badges.length === 2 && badges.every(badge => badge.getBoundingClientRect().bottom <= sheetTop)
        })).toBe(true)
    }
    await layers.press('Enter')
    await expect(page.getByRole('radio', { name: 'Станции воздуха' })).toBeChecked()
    await expect(page.getByRole('radio', { name: 'Объекты рядом' })).toBeVisible()
    await layers.press('Enter')
    await compare(page).getByRole('button', { name: 'Поменять А и Б местами' }).click()
    await expect(page.locator('.pa-map .pa-comparison-badge.is-b')).toHaveCount(1)
    await editPlace(page, 'А').click()
    await compare(page).getByRole('button', { name: 'Заменить точкой на карте', exact: true }).click()
    await page.locator('.pa-pick-hint').getByRole('button', { name: 'Отмена' }).click()
    await expect(page.getByRole('button', { name: 'Оба', exact: true })).toHaveAttribute('aria-pressed', 'true')
})

test('nearly coincident zones expose the radius control and preserve unknown station and NDVI states', async ({ page }) => {
    await setup(page)
    const calls = []
    await page.route('**/api/v1/place-analysis', async route => {
        const input = normalized(route.request().postDataJSON())
        calls.push(input)
        const result = responseFor(input, { poi: 'READY', satellite: 'READY', air: 'READY' })
        if (input.place.lat > 56.01005 && result.blocks.satellite) {
            markSelectedSatelliteUnusable(result.blocks.satellite.data, '2024-08-15')
        }
        return route.fulfill({ json: result })
    })
    let attempts = 0
    await page.route('**/api/v1/place-analysis/comparison', route => {
        if (++attempts === 1) return route.fulfill({ status: 503, json: { code: 'COMPARISON_ZONES_UNAVAILABLE' } })
        const { a, b } = route.request().postDataJSON()
        const overlap = responseFor(normalized({ place: { kind: 'point', lon: a.lon, lat: b.lat }, radius_m: 490 })).analysis_area
        return route.fulfill({ json: { distance_m: 11, overlap_fraction: .98, intersection: overlap } })
    })
    await chooseA(page)
    await page.getByRole('tab', { name: 'Растительность (NDVI)', exact: true }).click()
    await page.getByLabel('Дата снимка', { exact: true }).selectOption('2024-08-15')
    await page.getByRole('tab', { name: 'Обзор', exact: true }).click()
    await page.getByRole('button', { name: 'Сравнить с другим местом' }).click()
    await chooseBPoint(page, 92.85, 56.0101)
    await page.getByRole('button', { name: 'Использовать точку для Б' }).press('Enter')
    await expect(compare(page).getByText('Пересечение недоступно')).toBeVisible()
    await compare(page).getByRole('button', { name: 'Повторить расчёт пересечения', exact: true }).click()
    await expect(compare(page).getByText(/А ≈ Б · 98\s*% пересечения/)).toBeVisible()
    await expect.poll(() => page.evaluate(() => window.__smokeMapIn('.pa-map')
        .getSource('pa-comparison').serialize().data.features.some(feature => feature.properties.role === 'intersection'))).toBe(true)
    await expect.poll(() => page.locator('.pa-map .pa-comparison-badge, .pa-comparison-map-label').evaluateAll(elements => {
        const [a, b, label] = elements.map(element => element.getBoundingClientRect())
        return !!label && (a.right < b.left || b.right < a.left) && label.bottom < Math.min(a.top, b.top)
    })).toBe(true)
    await expect(compare(page).getByRole('button', { name: 'Уменьшить зону' })).toHaveCount(0)
    await zone(page).click()
    const radius = compare(page).getByRole('slider', { name: 'Общий радиус' })
    await expect(radius).toHaveValue('500')
    await radius.press('Escape')
    await expect(zone(page)).toBeFocused()
    await openBlock(page, 'satellite')
    await expect(detail(page, 'satellite', 'a')).toContainText('0,44')
    await expect(detail(page, 'satellite', 'b')).toContainText('Для Б на эту дату нет пригодных данных')
    await expect(detail(page, 'satellite', 'b')).not.toContainText(/0\s*%/)
    const unusable = dateButton(page, '15.08.2024')
    const alternative = dateButton(page, '07.05.2024')
    await expect(unusable).toBeDisabled()
    await expect(unusable).toHaveAttribute('aria-pressed', 'true')
    await expect(unusable).toHaveAccessibleDescription(/А · Пригодно\s+Б · Нет пригодных данных/)
    await expect(alternative).toBeEnabled()
    await expect(alternative.locator('.pa-comparison__date-status')).toHaveCount(0)
    await expect(unusable.locator('.pa-comparison__date-status')).toBeVisible()
    await expect(alternative).toHaveAccessibleDescription(/А · Пригодно\s+Б · Пригодно/)
    const beforeDate = calls.length
    await block(page, 'satellite').getByRole('button', { name: 'Выбрать другую общую дату' }).press('Enter')
    await expect(alternative).toBeFocused()
    await expect(unusable).toHaveAttribute('aria-pressed', 'true')
    await alternative.press('Enter')
    await expect(alternative).toHaveAttribute('aria-pressed', 'true')
    await expect(block(page, 'satellite')).toContainText('Без различий по NDVI · 0,31')
    expect(calls.slice(beforeDate).map(call => [call.place.lat > 56.01005, call.date, call.blocks])).toEqual(
        expect.arrayContaining([[false, '2024-05-07', ['satellite']], [true, '2024-05-07', ['satellite']]]))
    expect(calls.slice(beforeDate)).toHaveLength(2)
    await expect(unusable).toBeDisabled()
    await openBlock(page, 'air')
    await expect(block(page, 'air').getByText(/Станции не найдены.*для обоих мест/)).toHaveCount(1)
    await expect(page.locator('.pa-map-station')).toHaveCount(0)
})

test('comparison reports station observations and NDVI differences without bars', async ({ page }) => {
    await setup(page)
    await page.route('**/api/v1/satellite/**', route => route.fulfill({ contentType: 'image/png', body: comparisonTile }))
    await page.route('**/api/v1/weather/**', route => route.fulfill({ status: 503, json: { code: 'WEATHER_DISABLED' } }))
    await page.route('**/api/v1/place-analysis', route => {
        const input = normalized(route.request().postDataJSON())
        const isB = input.place.lon > 92.91
        const result = responseFor(input, { poi: 'READY', satellite: 'READY', air: 'READY' })
        if (result.blocks.air) {
            const air = result.blocks.air.data
            air.stations = [comparisonStation(isB ? '1002' : '1001', isB ? 'Станция Бета' : 'Станция Альфа', isB ? 640 : 3893, isB ? 5 : 8)]
            air.counts.unlocated = 1
            air.last_observed_at_raw = '2026-08-09 00:00:00'
        }
        if (result.blocks.satellite && input.date === '2024-08-15') {
            const satellite = result.blocks.satellite.data
            const value = isB ? .30 : -.10
            satellite.selected.mean_ndvi = value
            satellite.releases.find(release => release.date === input.date).mean_ndvi = value
        }
        return route.fulfill({ json: result })
    })
    await chooseA(page)
    await page.getByRole('tab', { name: 'Растительность (NDVI)', exact: true }).click()
    await page.getByLabel('Дата снимка', { exact: true }).selectOption('2024-08-15')
    await page.getByRole('tab', { name: 'Обзор', exact: true }).click()
    await page.getByRole('button', { name: 'Сравнить с другим местом' }).click()
    const help = compare(page).getByLabel('Как это работает', { exact: true })
    const guide = compare(page).getByRole('region', { name: 'Как читать сравнение' })
    await help.press('Enter')
    await expect(guide).toContainText('слева показано число объектов в зоне А, справа — в зоне Б')
    const bounds = await guide.boundingBox()
    expect(bounds.x).toBeGreaterThanOrEqual(0)
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(page.viewportSize().width)
    await help.press('Escape')
    await expect(guide).toBeHidden()
    await expect(help).toBeFocused()
    await firstSummary(page).locator(':scope > summary').press('Enter')
    const ndviHelp = compare(page).getByLabel('Как это работает · Растительность', { exact: true })
    await ndviHelp.press('Enter')
    await expect(compare(page).getByRole('region', { name: 'Справка · Растительность' })).toContainText('долю таких пикселей')
    await expect(compare(page).getByRole('region', { name: 'Справка · Растительность' })).toContainText('одинаковых радиусов')
    await ndviHelp.press('Escape')
    await expect(ndviHelp).toBeFocused()

    await chooseBPoint(page, 92.92)
    await page.getByRole('button', { name: 'Использовать точку для Б' }).press('Enter')
    await openBlock(page, 'air')
    await expect(block(page, 'air')).toContainText('Оценки PM2,5 для выбранных мест нет')
    await expect(detail(page, 'air', 'a')).toContainText(/8.*Станция Альфа/)
    await expect(detail(page, 'air', 'a')).toContainText('3,89 км по прямой')
    await expect(detail(page, 'air', 'b')).toContainText(/5.*Станция Бета/)
    await expect(block(page, 'air').locator('.pa-comparison-bar')).toHaveCount(0)
    await expect(block(page, 'air')).not.toContainText('показание выше')
    await expect(block(page, 'air').getByText(/09.08.2026, 00:00/)).toHaveCount(1)
    const wind = block(page, 'air').getByRole('region', { name: 'Ветер в Красноярске' })
    await expect(wind).toContainText('Погодный источник отключён')
    await wind.getByRole('button', { name: 'Роза ветров', exact: true }).click()
    await expect(wind).toContainText('Исторический источник отключён')

    await toggle(page, 'air').press('Enter')
    await openBlock(page, 'satellite')
    await expect(block(page, 'satellite')).toContainText('Средний NDVI для Б выше на 0,40')
    await expect(block(page, 'satellite').locator('.pa-comparison-bar')).toHaveCount(0)
    await compare(page).getByRole('button', { name: 'Поменять А и Б местами' }).click()
    await expect(block(page, 'satellite')).toContainText('Средний NDVI для А выше на 0,40')
    await dateButton(page, '07.05.2024').click()
    await expect(block(page, 'satellite')).toContainText('Без различий по NDVI · 0,31')
    await expect(block(page, 'satellite').locator('.pa-comparison-bar')).toHaveCount(0)
})

test('partial POI failure identifies the category and retries only B', async ({ page }) => {
    await setup(page)
    const calls = []
    await page.route('**/api/v1/place-analysis', route => {
        const request = normalized(route.request().postDataJSON())
        const result = responseFor(request, { poi: 'READY', satellite: 'READY', air: 'READY' })
        const poi = result.blocks.poi
        if (poi) calls.push(request.place.lon > 92.91 ? 'b' : 'a')
        if (poi && calls.at(-1) === 'b' && calls.length === 2) {
            poi.availability_by_category = Object.fromEntries(Object.keys(poi.data.counts_by_category).map(key =>
                [key, key === 'grocery' ? { status: 'ERROR', code: 'CATEGORY_CALCULATION_FAILED', message: 'Failure' }
                    : { status: 'READY', code: null, message: 'Ready' }]))
            poi.data.counts_by_category.grocery = poi.data.count = null
            poi.coverage.status = poi.coverage.by_category.grocery.status = 'UNKNOWN'
            poi.coverage.available_radius_m = poi.coverage.by_category.grocery.available_radius_m = null
        }
        return route.fulfill({ json: result })
    })
    await chooseA(page)
    await page.getByRole('button', { name: 'Сравнить с другим местом' }).click()
    await chooseBPoint(page, 92.92)
    await page.getByRole('button', { name: 'Использовать точку для Б' }).press('Enter')
    await openBlock(page, 'poi')
    await expect(poiCount(page, 'grocery', 'b')).toContainText('Ошибка расчёта')
    const retry = block(page, 'poi').getByRole('button', { name: 'Повторить загрузку объектов' })
    await retry.press('Enter')
    await expect(block(page, 'poi')).not.toContainText('Ошибка расчёта')
    await expect(retry).toHaveCount(0)
    expect(calls).toEqual(['a', 'b', 'b'])
})

test('settings preserve shared satellite results without reloading either place', async ({ page }) => {
    await setup(page)
    await chooseA(page)
    await page.getByRole('button', { name: 'Сравнить с другим местом' }).click()
    await chooseBPoint(page, 92.92)
    await page.getByRole('button', { name: 'Использовать точку для Б' }).press('Enter')
    await openBlock(page, 'satellite')
    await expect(block(page, 'satellite')).toContainText('Без различий по NDVI')
    await page.getByRole('button', { name: 'Настройки', exact: true }).click()
    // Count even a fetch aborted before Playwright can intercept the network request.
    await page.evaluate(() => {
        const send = window.fetch
        window.satelliteRequests = 0
        window.fetch = (...args) => {
            if (args[0] === '/api/v1/place-analysis' && JSON.parse(args[1].body).blocks.includes('satellite')) {
                window.satelliteRequests++
            }
            return send(...args)
        }
    })
    await expect(page.getByRole('checkbox', { name: /Показывать растительность/ })).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Восстановить настройки' })).toBeDisabled()
    await page.getByLabel('Радиус по умолчанию').selectOption('700')
    await page.getByLabel('Радиус по умолчанию').press('Escape')
    await expect(block(page, 'satellite')).toContainText('Без различий по NDVI')
    expect(await page.evaluate(() => window.satelliteRequests)).toBe(0)
})

test('editing a place name survives a late result and Escape discards only the draft', async ({ page }) => {
    await setup(page)
    await chooseA(page)
    await page.getByRole('button', { name: 'Сравнить с другим местом' }).click()
    const pending = Promise.withResolvers()
    await page.route('**/api/v1/place-analysis', async route => {
        const input = normalized(route.request().postDataJSON())
        if (input.place.lon > 92.91 && input.blocks.includes('poi')) await pending.promise
        await route.fallback()
    })
    try {
        await chooseBPoint(page, 92.92)
        await page.getByRole('button', { name: 'Использовать точку для Б' }).press('Enter')
        await editPlace(page, 'Б').click()
        const name = compare(page).getByRole('textbox', { name: 'Название места Б' })
        await name.fill('Дом')
        pending.resolve()
        await expect(block(page, 'poi')).toContainText(/Одинаково.*аптеки 1/)
        await expect(name).toHaveValue('Дом')
        await compare(page).getByRole('button', { name: 'Сохранить', exact: true }).click()
        await expect(placeCard(page, 'Б')).toContainText('Дом')
        await editPlace(page, 'Б').click()
        await name.fill('Отмена')
        await name.press('Escape')
        await editPlace(page, 'Б').click()
        await expect(name).toHaveValue('Дом')
    } finally { pending.resolve() }
})

test.describe('mobile map controls', () => {
    test.use({ isMobile: true, hasTouch: true })

    for (const width of [320, 360, 390, 768]) {
        for (const colorScheme of ['light', 'dark']) {
            test(`tap targets at ${width}px in ${colorScheme}`, async ({ page }, info) => {
                test.skip(info.project.name !== 'phone-390', 'Viewport set by this scenario')
                await page.setViewportSize({ width, height: width <= 360 ? 500 : 844 })
                await page.emulateMedia({ colorScheme })
                await setup(page)
                await chooseA(page)
                await expect(page.locator('html')).toHaveAttribute('data-site-theme', colorScheme)
                const osm = page.locator('.maplibregl-ctrl-attrib a[href*="openstreetmap.org/copyright"]').first()
                // Observe a real, trusted tap without navigating to an external site.
                await osm.evaluate(link => link.addEventListener('click', event => {
                    event.preventDefault()
                    if (event.isTrusted) link.dataset.tapped = String(Number(link.dataset.tapped ?? 0) + 1)
                }))
                let taps = 0
                const sheet = page.locator('#pa-panel')
                const layers = page.getByRole('button', { name: 'Слои карты', exact: true })
                const menu = page.getByRole('complementary', { name: 'Слои карты', exact: true })
                const zoom = page.getByRole('group', { name: 'Масштаб карты' })
                const currentZoom = () => page.evaluate(() => window.__smokeMapIn('.pa-map').getZoom())

                for (const comparing of [false, true]) {
                    if (comparing) {
                        await showAnalysisSheet(page)
                        await page.getByRole('button', { name: 'Сравнить с другим местом' }).tap()
                        await chooseBPoint(page, 92.92)
                        await page.getByRole('button', { name: 'Использовать точку для Б', exact: true }).tap()
                        await expect(mapSide(page, 'Б')).toBeVisible()
                    }
                    for (const position of ['collapsed', 'half', 'full']) {
                        await showAnalysisSheet(page, position)
                        await expect(sheet).toHaveAttribute('data-position', position)
                        await osm.tap()
                        await expect(osm).toHaveAttribute('data-tapped', String(++taps))
                        const initial = await currentZoom()
                        await zoom.getByRole('button', { name: 'Приблизить карту' }).tap()
                        await expect.poll(currentZoom).toBeCloseTo(initial + 1, 1)
                        await zoom.getByRole('button', { name: 'Отдалить карту' }).tap()
                        await expect.poll(currentZoom).toBeCloseTo(initial, 1)

                        await layers.tap()
                        await expect(menu).toBeVisible()
                        if (comparing) {
                            await menu.getByRole('radio', { name: 'Только зоны анализа' }).tap()
                            await expect(menu.getByRole('radio', { name: 'Только зоны анализа' })).toBeChecked()
                        } else {
                            const objects = menu.locator('[data-layer-key="objects"]')
                            await expect(objects.getByRole('button', { name: /Закрепить|По вкладке/ })).toHaveCount(0)
                            const categories = objects.getByRole('button', { name: 'Категории объектов на карте' })
                            if (await categories.getAttribute('aria-expanded') === 'false') await categories.tap()
                            const order = menu.getByRole('button', { name: 'Порядок слоёв' })
                            if (await order.getAttribute('aria-pressed') === 'false') await order.tap()
                            const buildings = menu.getByRole('checkbox', { name: 'Категории и статистика зданий' })
                            await buildings.locator('..').scrollIntoViewIfNeeded()
                            expect(await menu.evaluate(element => element.clientHeight)).toBeGreaterThan(180)
                            await expect(buildings).toBeInViewport()
                        }
                        await expect(menu).toBeInViewport({ ratio: 1 })
                        await expect(sheet).toHaveAttribute('data-position', position)
                        await menu.locator('input').first().press('Escape')
                        await expect(menu).toBeHidden()
                        await expect(layers).toBeFocused()
                    }
                }
            })
        }
    }
})

async function openReadyPair(page) {
    const calls = await setup(page, { recommendDate: true })
    await chooseA(page)
    await page.getByRole('button', { name: 'Сравнить с другим местом' }).click()
    await chooseBPoint(page, 92.92)
    await page.getByRole('button', { name: 'Использовать точку для Б' }).press('Enter')
    await expect(block(page, 'satellite')).toContainText('Без различий по NDVI')
    return calls
}

test('replacing A keeps the shared recommended date without reloading B', async ({ page }) => {
    const calls = await openReadyPair(page)
    const before = calls.length
    await editPlace(page, 'А').click()
    await compare(page).getByRole('button', { name: 'Заменить точкой на карте' }).click()
    await page.evaluate(() => window.__smokeMapIn('.pa-map').jumpTo({ center: [92.87, 56.017], zoom: 12 }))
    await page.locator('.pa-map').press('Enter')
    await page.getByRole('button', { name: 'Использовать точку для А' }).press('Enter')
    await expect.poll(() => calls.slice(before).filter(r => r.place.lon < 92.91).length).toBe(3)
    await expect(block(page, 'satellite')).toContainText('Без различий по NDVI')
    expect(calls.slice(before)).toHaveLength(3)
    expect(calls.slice(before).every(r => r.date === '2024-08-15')).toBe(true)
})

test('cancelled A POI can resume independently in comparison', async ({ page }) => {
    const calls = await setup(page, { recommendDate: true })
    let release
    const pending = new Promise(resolve => { release = resolve })
    let held = false
    await page.route('**/api/v1/place-analysis', async route => {
        if (held || route.request().postDataJSON().blocks[0] !== 'poi') return route.fallback()
        held = true
        await pending
        await route.abort()
    })
    try {
        await chooseA(page)
        await expect.poll(() => held && calls.length === 2).toBe(true)
        await page.getByRole('button', { name: 'Отменить загрузку' }).click()
        await page.getByRole('button', { name: 'Сравнить с другим местом' }).click()
        await chooseBPoint(page, 92.92)
        await page.getByRole('button', { name: 'Использовать точку для Б' }).press('Enter')
        const poi = block(page, 'poi')
        await expect(poi).toContainText('Загрузка отменена')
        await expect.poll(() => calls.filter(r => r.place.lon > 92.91).length).toBe(3)
        const before = calls.length
        await poi.getByText('Повторить загрузку объектов').click()
        await expect(poi).toContainText('Одинаково')
        expect(calls.slice(before).map(r => [r.place.lon < 92.91, r.blocks])).toEqual([[true, ['poi']]])
    } finally { release() }
})

test('zones survive a failed B POI request after changing radius', async ({ page }) => {
    await openReadyPair(page)
test('dining stays visible when other POI sources fail and can be retried', async ({ page }) => {
    await setup(page)
    let attempts = 0
    await page.route('**/api/v1/place-analysis', route => {
        const input = normalized(route.request().postDataJSON())
        if (!input.blocks.includes('poi')) return route.fallback()
        const response = responseFor(input, { poi: ++attempts === 1 ? 'UNAVAILABLE' : 'ERROR' })
        response.blocks.poi.dining = { status: 'READY', data: {
            snapshot: 7, version: 'test', coverage: 'COVERED', completeness: 'UNKNOWN', observed_at: null,
            places: [{ ...response.place.point, id: 1, name: 'Тестовое кафе', price: 250, kind: 'кафе', cuisine: 'русская', distance_m: 0 }],
        } }
        return route.fulfill({ json: response })
    })
    await chooseA(page)
    await page.getByRole('tab', { name: 'Что рядом', exact: true }).click()
    const retry = page.getByRole('button', { name: 'Повторить загрузку объектов' })
    await expect(retry).toBeVisible()
    await page.getByRole('button', { name: 'Выбрать категории' }).click()
    await page.getByRole('checkbox', { name: /Кафе и рестораны/ }).check()
    await page.getByRole('button', { name: 'Выбрать категории' }).click()
    await page.getByRole('combobox', { name: 'Категории объектов' }).selectOption('food')
    await expect(page.locator('.pa-dining')).toContainText('Медиана 250 ₽')
    await expect(page.locator('.pa-map-marker--food')).toHaveCount(1)
    await retry.click()
    await expect.poll(() => attempts).toBe(2)
    await expect(page.locator('.pa-found-summary')).toContainText('1 объект')
    await expect(page.getByText('Тестовое кафе', { exact: true }).first()).toBeVisible()
    await expect(retry).toBeVisible()
})

    const relation = compare(page).locator('.pa-comparison__relation')
    await expect(relation).toContainText('Между точками')
    const radii = []
    await page.route('**/api/v1/place-analysis/comparison', route => {
        radii.push(route.request().postDataJSON().b.radius_m)
        return route.fallback()
    })
    let fail = true
    await page.route('**/api/v1/place-analysis', route => {
        if (!fail || route.request().postDataJSON().blocks[0] !== 'poi') return route.fallback()
        fail = false
        return route.fulfill({ status: 503, json: {} })
    })
    await zone(page).click()
    await compare(page).getByRole('checkbox', { name: 'Отдельный радиус для каждого места' }).check()
    const slider = compare(page).getByRole('slider', { name: 'Радиус Б', exact: true })
    await slider.press('End')
    await slider.press('Escape')
    const retry = block(page, 'poi').getByText('Повторить загрузку объектов')
    await expect(retry).toBeVisible()
    await expect(block(page, 'satellite')).toContainText('разные радиусы')
    await expect(relation).toContainText('Между точками')
    expect(radii).toEqual([1000])
    await retry.click()
    await expect(retry).toBeHidden()
    await expect(block(page, 'poi')).toContainText('Одинаково')
    expect(radii).toEqual([1000])
})

test('dining filters, map layer and independent prices on both sides', async ({ page }, info) => {
    await page.emulateMedia({ colorScheme: ['phone-320', 'short-desktop'].includes(info.project.name) ? 'dark' : 'light' })
    await setup(page)
    await page.route('**/api/v1/place-analysis', route => {
        const input = normalized(route.request().postDataJSON())
        const response = responseFor(input, { poi: 'READY', satellite: 'READY', air: 'READY' })
        const p = response.place.point
        if (response.blocks.poi) response.blocks.poi.dining = { status: 'READY', data: {
            snapshot: 7, version: 'test', coverage: 'PARTIAL', completeness: 'UNKNOWN', observed_at: null,
            places: [
                { ...p, id: 1, name: 'Тест А', price: 250, kind: 'кафе', cuisine: 'русская', distance_m: 0 },
                { ...p, lon: p.lon + .001, id: 2, name: 'Тест Б', price: p.lon > 92.91 ? 950 : 550, kind: 'бар', cuisine: 'европейская', distance_m: 65 },
            ],
        } }
        return route.fulfill({ json: response })
    })
    await chooseA(page)
    await page.getByRole('tab', { name: 'Что рядом', exact: true }).click()
    await page.getByRole('button', { name: 'Выбрать категории' }).click()
    await page.getByRole('checkbox', { name: /Кафе и рестораны/ }).check()
    await page.getByRole('button', { name: 'Выбрать категории' }).click()
    await page.getByRole('combobox', { name: 'Категории объектов' }).selectOption('food')
    const dining = page.locator('.pa-dining')
    await expect(dining).toContainText('Медиана 400 ₽')
    await expect(dining).not.toContainText('дополнено по 2ГИС')
    await dining.getByRole('combobox', { name: 'Тип' }).selectOption('бар')
    await expect(dining).toContainText('Медиана 550 ₽')
    await expect(dining.getByRole('status')).toContainText('Подходит 1 из 2')
    await expect(dining.getByRole('status')).not.toContainText('От 550 до 550')
    await dining.getByRole('combobox', { name: 'Тип' }).selectOption('')
    expect(await dining.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true)
    const low = dining.getByRole('slider', { name: 'Минимальный чек' })
    const high = dining.getByRole('slider', { name: 'Максимальный чек' })
    await low.scrollIntoViewIfNeeded()
    const track = await dining.locator('.pa-dining__range').boundingBox()
    const y = track.y + track.height / 2
    await expect(page.locator('.pa-found-summary')).toContainText('Нет заведений по выбранным фильтрам')
    await page.mouse.move(track.x + 12, y)
    await page.mouse.down()
    await page.mouse.move(track.x + track.width - 36, y, { steps: 6 })
    await page.mouse.up()
    await expect(low).toHaveAttribute('aria-valuetext', /550\s₽/)
    await expect(dining).toContainText('Медиана 550 ₽')
    await expect(page.locator('.pa-objects > li')).toHaveCount(1)
    await low.press('Home')
    await high.press('Home')
    await expect(dining).toContainText('Медиана 250 ₽')
    await expect(page.locator('.pa-objects > li')).toHaveCount(1)
    await expect(page.locator('.pa-objects')).toContainText('Средний чек 250 ₽')
    const marker = page.locator('.pa-map-marker--food')
    await expect(marker).toHaveCount(1)
    await marker.dispatchEvent('pointerenter', { pointerType: 'mouse' })
    const popup = page.locator('.pa-dining-popup')
    await expect(popup).toContainText('русская кухня')
    await expect(popup).toContainText('Средний чек 250 ₽')
    await marker.dispatchEvent('pointerleave', { pointerType: 'mouse' })
    await expect(popup).toHaveCount(0)
    await marker.focus()
    await expect(popup).toContainText('Тест А')
    await marker.press('Escape')
    await expect(popup).toHaveCount(0)
    await marker.press('Enter')
    await expect(popup).toContainText('Тест А')
    await dining.getByLabel('Кухня').selectOption('европейская')
    await expect(page.locator('.pa-map-marker--food')).toHaveCount(0)
    await expect(dining).toContainText('Нет совпадений')
    await page.getByRole('tab', { name: 'Обзор', exact: true }).click()
    await page.getByRole('button', { name: 'Сравнить с другим местом' }).click()
    await chooseBPoint(page, 92.92)
    await page.getByRole('button', { name: 'Использовать точку для Б' }).press('Enter')
    await openBlock(page, 'poi')
    await dining.locator('summary').press('Enter')
    await expect(dining).toContainText('Медиана чека 400 ₽')
    await expect(dining).toContainText('Медиана чека 600 ₽')
    await expect(dining).not.toContainText('дополнено по 2ГИС')
})

test('dining replaces OSM food even for an empty circle and retries only the failed place after swapping', async ({ page }) => {
    await setup(page)
    const calls = []
    await page.route('**/api/v1/place-analysis', route => {
        const input = normalized(route.request().postDataJSON())
        if (!input.blocks.includes('poi')) return route.fallback()
        const response = infrastructureResponse(input)
        const poi = response.blocks.poi
        const second = response.place.point.lon > 92.91
        const failed = second && !calls.includes('b')
        calls.push(second ? 'b' : 'a')
        poi.data.items[0].name = 'Кафе из OSM'
        poi.dining = failed ? { status: 'ERROR', data: null } : { status: 'READY', data: {
            snapshot: 7, version: 'test', coverage: 'COVERED', completeness: 'UNKNOWN', observed_at: null,
            places: second ? [{ ...response.place.point, id: 8, name: 'Чайная', price: 350, kind: 'кафе', cuisine: 'русская', distance_m: 0 }] : [],
        } }
        return route.fulfill({ json: response })
    })
    await chooseA(page)
    await page.getByRole('tab', { name: 'Что рядом' }).click()
    await expect(page.locator('.pa-dining')).toHaveCount(0)
    await page.getByRole('button', { name: 'Выбрать категории' }).click()
    const categories = page.getByRole('group', { name: 'Показывать категории POI' })
    await categories.getByRole('button', { name: 'Все', exact: true }).click()
    await expect(categories.getByRole('checkbox', { name: /Кафе и рестораны/ })).toBeChecked()
    await expect(page.locator('.pa-objects')).not.toContainText('Кафе из OSM')
    await expect(page.locator('.pa-map-marker--food')).toHaveCount(0)
    await page.getByRole('tab', { name: 'Обзор', exact: true }).click()
    await page.getByRole('button', { name: 'Сравнить с другим местом' }).click()
    await chooseBPoint(page, 92.92)
    await page.getByRole('button', { name: 'Использовать точку для Б' }).press('Enter')
    await openBlock(page, 'poi')
    const panel = block(page, 'poi')
    const dining = panel.locator('.pa-dining')
    await dining.locator('summary').press('Enter')
    await expect(dining).toContainText('ошибка загрузки цен')
    await expect(dining).toContainText('OpenStreetMap · найдено 1 · без цен')
    await expect(dining).toContainText('Источники или выпуски различаются')
    await expect(panel.locator('[data-category="food"] .pa-comparison__track')).toHaveCount(0)
    await expect(toggle(page, 'poi')).toContainText('Нужен повтор')
    await showMapLayer(page, 'poi').press('Enter')
    const foodMarkers = page.locator('.pa-map-marker--food')
    await expect(foodMarkers).toHaveCount(0)
    await mapSide(page, 'Б').click()
    await expect(foodMarkers).toHaveCount(1)
    await expect(foodMarkers).toHaveAttribute('data-poi-id', 'osm:node:11')
    await page.getByRole('button', { name: 'Оба', exact: true }).click()
    await expect(foodMarkers).toHaveCount(0)
    await showAnalysisSheet(page, 'full')
    await compare(page).getByRole('button', { name: 'Поменять А и Б местами' }).click()
    await panel.getByRole('button', { name: 'Повторить загрузку объектов' }).press('Enter')
    await expect(dining).toContainText('Медиана чека 350 ₽')
    await expect(dining.locator('.pa-dining__body > div').first()).toContainText('Место А · Cafe_QGIS · найдено 1')
    await expect(dining.locator('.pa-dining__body > div').last()).toContainText('Место Б · Cafe_QGIS · найдено 0')
    await expect(toggle(page, 'poi')).not.toContainText('Нужен повтор')
    await expect(dining).not.toContainText('Источники или выпуски различаются')
    await expect(foodMarkers).toHaveCount(1)
    await expect(foodMarkers).toHaveAttribute('data-poi-id', 'dining:7:8')
    expect(calls).toEqual(['a', 'b', 'b'])
})
