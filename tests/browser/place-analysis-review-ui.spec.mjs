import { enableVegetation, showAnalysisSheet, startPointSelection } from './support/map-controls.mjs'
import { switchAddressMode } from './support/geocoding.mjs'
import {test,expect} from '@playwright/test'
import {responseFor} from '../frontend/fixtures/place-analysis.mjs'
import {pointReference} from '../frontend/fixtures/point-address-reference.mjs'

test.beforeEach(async ({ page }) => enableVegetation(page))
async function setup(page,partial=false){
 const calls=[]
 await page.route('**/api/v1/addresses/resolve-point',r=>r.fulfill({json:pointReference()}))
 await page.route('**/api/v1/place-analysis',route=>{const request=route.request().postDataJSON();calls.push(request);const result=responseFor(request,{poi:'READY'});if(partial&&result.blocks.poi){
  const poi=result.blocks.poi
  poi.coverage.status='PARTIAL'
  poi.coverage.by_category.park.status='OUTSIDE_SERVICE_AREA'
  poi.coverage.by_category.official_stop.status='UNKNOWN'
  poi.data.counts_by_category.park=null
  poi.data.counts_by_category.official_stop=null
  poi.data.count=null
  poi.availability_by_category=Object.fromEntries(Object.keys(poi.data.counts_by_category).map(category=>[category,
   category==='official_stop' ? {status:'ERROR',code:'CATEGORY_CALCULATION_FAILED',message:'Fixture error'} : {status:'READY',code:null,message:'Fixture ready'}]))
 }return route.fulfill({json:result})})
 await page.goto('/analysis');await expect.poll(()=>page.evaluate(()=>!!window.__smokeMapIn('.pa-map')?.isStyleLoaded())).toBe(true)
 await pick(page);await page.getByRole('button',{name:'Использовать точку',exact:true}).click();await expect(page.locator('[data-analysis-block="poi"] [role="status"]')).toHaveText('Готово');return calls
}
async function pick(page){await startPointSelection(page);await page.keyboard.press('Enter');await expect(page.getByRole('dialog',{name:'Подтвердите точку'})).toBeVisible()}

test('place controls stay in the header and search precedes tabs in the desktop panel', async ({ page }, info) => {
    const widths = { 'phone-320': 320, 'phone-390': 390, 'short-desktop': 1440, 'very-short-desktop': 960 }
    const width = widths[info.project.name] ?? page.viewportSize().width
    await page.setViewportSize({ width, height: width <= 960 ? 500 : 900 })
    await page.goto('/')
    await showAnalysisSheet(page)
    const header = page.getByRole('banner')
    const panel = page.getByRole('complementary', { name: 'Панель анализа места' })
    const search = (width > 820 ? panel : header).getByRole('search')
    const point = header.getByRole('button', { name: 'Точка на карте', exact: true })
    const radius = header.getByRole('button', { name: 'Радиус 500 м', exact: true })
    const analyze = header.getByRole('button', { name: 'Анализировать место', exact: true })
    const preferences = header.getByRole('button', { name: 'Настройки', exact: true })
    const tabs = page.getByRole('complementary', { name: 'Панель анализа места' }).getByRole('tablist')
    await expect(analyze).toHaveCount(0)
    await expect(tabs).toHaveCount(0)
    const searchInput = search.getByRole('combobox', { name: 'Поиск адреса' })
    await expect(searchInput).toHaveAttribute('placeholder', 'Поиск адреса')
    await expect(radius).toHaveCount(0)
    await searchInput.click()
    await expect(searchInput).toBeFocused()
    const [field, pickButton, bar, results, settingsButton] = await Promise.all(
        [search, point, header, page.getByRole('region', { name: 'Анализ территории', exact: true }), preferences].map(item => item.boundingBox()),
    )
    expect(results.y).toBeGreaterThanOrEqual(bar.y + bar.height - 1)
    if (width > 820) {
        expect(field.y).toBeGreaterThanOrEqual(bar.height)
        expect(field.y + field.height).toBeLessThanOrEqual(results.y)
        expect(pickButton.y).toBe(settingsButton.y)
        const collapse = page.getByRole('button', { name: 'Свернуть панель анализа' })
        await expect(collapse.locator('svg')).toBeVisible()
        await searchInput.fill('М')
        await collapse.click()
        await expect(header.getByRole('combobox', { name: 'Поиск адреса' })).toHaveValue('М')
        await page.getByRole('button', { name: 'Показать панель анализа' }).click()
        await expect(searchInput).toHaveValue('М')
        await expect(page.getByRole('search')).toHaveCount(1)
    } else {
        expect(settingsButton.y).toBe(field.y)
        expect(settingsButton.x).toBeGreaterThan(field.x + field.width)
        expect(pickButton.y).toBeGreaterThanOrEqual(field.y + field.height)
    }
    await setup(page)
    await expect(tabs).toBeVisible()
    if (width > 820) {
        const input = await search.boundingBox()
        expect(input.y + input.height).toBeLessThanOrEqual((await tabs.boundingBox()).y)
    }
    await expect(radius).toBeVisible()
    const selectedHeader = await header.boundingBox()
    expect(selectedHeader.height).toBe(bar.height)
    await radius.click()
    await expect(header.getByRole('slider', { name: 'Радиус анализа', exact: true })).toBeVisible()
    expect(await header.boundingBox()).toEqual(selectedHeader)
    const popup = await page.locator('#pa-radius-options').boundingBox()
    expect(popup.width).toBeLessThanOrEqual(280)
    const settings = await preferences.boundingBox()
    expect(settings.x + settings.width).toBeGreaterThanOrEqual(width - 25)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
    await header.getByRole('slider', { name: 'Радиус анализа', exact: true }).press('Escape')
    await expect(radius).toBeFocused()
    await radius.click()
    await startPointSelection(page)
    await expect(page.getByRole('region', { name: 'Карта анализа' }).getByText('Укажите точку на карте')).toBeVisible()
    await expect(header.getByRole('slider')).toBeHidden()
    await expect(radius).toBeDisabled()
    expect(await header.boundingBox()).toEqual(selectedHeader)
    await page.getByRole('region', { name: 'Карта анализа' }).getByRole('button', { name: 'Отмена', exact: true }).click()
    await expect(point).toBeFocused()
})

test('selected place actions share one menu without resizing the map or changing tabs', async ({ page }) => {
    const calls = await setup(page)
    await page.getByRole('tab', { name: 'Воздух', exact: true }).click()
    const map = await page.locator('.pa-map').boundingBox()
    const count = calls.length
    const menu = page.getByRole('region', { name: 'Анализируемое место' })
    const headerControl = page.getByRole('banner').getByRole('button', { name: 'Точка на карте', exact: true })
    const origin = page.viewportSize().width <= 820
        ? page.getByRole('button', { name: 'Действия для места: Точка на карте' }) : headerControl
    await expect(menu).toHaveCount(0)
    await origin.press('Enter')
    await expect(menu).toBeFocused()
    await expect(menu.getByText(/Synthetic reference 1/)).toBeVisible()
    await expect(menu.getByRole('button', { name: 'Анализировать по адресу' })).toBeVisible()
    await expect(menu.getByRole('button', { name: 'Сдвинуть текущий маркер' })).toBeVisible()
    await expect(menu.getByRole('button', { name: 'Выбрать новую точку' })).toBeVisible()
    expect(await page.locator('.pa-map').boundingBox()).toEqual(map)
    expect(calls).toHaveLength(count)
    await menu.press('Escape')
    await expect(origin).toBeFocused()
    await expect(menu).toHaveCount(0)
    await expect(page.getByRole('tab', { name: 'Воздух', exact: true })).toHaveAttribute('aria-selected', 'true')
})

test('pending card stays above markers; selected marker stays at its geographic screen anchor; explicit reverse belongs to search',async({page})=>{
 const calls = await setup(page)
 await switchAddressMode(page)
 await expect(page.getByRole('button',{name:'Найти адрес поблизости',exact:true})).toBeVisible()
 await expect(page.getByRole('banner').getByRole('button', { name: 'Точка на карте', exact: true })).toBeVisible()
 await expect(page.locator('[data-geocoding] button').filter({hasText:'Найти адрес поблизости'})).toHaveCount(1)
 await expect(page.locator('.pa-point-reference')).toHaveCount(1)
 await page.getByRole('tab',{name:'Что рядом',exact:true}).click();await page.getByRole('button',{name:'Аптеки (1)',exact:true}).click()
 const marker=page.locator('.pa-map-marker[data-poi-id="osm:node:1"]')
 const center=()=>marker.evaluate(el=>{const r=el.getBoundingClientRect();return{x:r.x+r.width/2,y:r.y+r.height/2}})
 await page.locator('.pa-objects [data-poi-id="osm:node:1"] > button').click()
 const after=await center()
 const projected=await page.evaluate(({ lon, lat })=>{
  const map=window.__smokeMapIn('.pa-map'), rect=map.getCanvas().getBoundingClientRect()
  const point=map.project([lon,lat])
  return {x:rect.x+point.x,y:rect.y+point.y}
 }, calls[0].place)
 expect(Math.abs(after.x-projected.x)).toBeLessThan(2);expect(Math.abs(after.y-projected.y)).toBeLessThan(2)
 await pick(page)
 // Force a marker to the point-card centre through the real MapLibre API;
 // its z-index must remain confined to the map's stacking context.
 await page.evaluate(()=>{const map=window.__smokeMapIn('.pa-map');map.jumpTo({center:[map.getCenter().lng,map.getCenter().lat]})})
 await page.locator('.pa-point-card').scrollIntoViewIfNeeded()
 const above=await page.locator('.pa-point-card').evaluate(card=>{const r=card.getBoundingClientRect();const hits=[[.5,.15],[.5,.5],[.5,.85]].map(([x,y])=>document.elementFromPoint(r.x+r.width*x,r.y+r.height*y));return hits.every(el=>card.contains(el))})
 expect(above).toBe(true)
 await expect(page.getByText('Результаты API.',{exact:false})).toHaveCount(0)
})
test('overview shows real counts and independent states; refresh and details are separate actions',async({page})=>{
 const calls=await setup(page,true)
 const poi=page.locator('[data-analysis-block="poi"]'),sat=page.locator('[data-analysis-block="satellite"]'),air=page.locator('[data-analysis-block="air"]')
 await expect(poi).toHaveClass(/is-partial/);await expect(poi.getByText('Данные загружены частично',{exact:true})).toBeVisible()
 await expect(poi.locator('.pa-card__counts')).toContainText('Аптеки');await expect(poi.locator('.pa-card__counts dd')).toContainText(['Ошибка','0','1','Вне покрытия'])
 await expect(sat).toHaveClass(/is-unavailable/);await expect(sat).toContainText('Спутниковые снимки пока недоступны.')
 await expect(air).toHaveClass(/is-unavailable/);await expect(air).toContainText('Данные о станциях и наблюдениях пока недоступны.')
 await expect(page.getByText('Покрытие: COVERED.',{exact:false})).toHaveCount(0)
 await expect(page.getByText('Полнота: PARTIAL.',{exact:false})).toHaveCount(0)
 const objectsTab = page.getByRole('tab', { name: 'Объекты', exact: true })
 await expect(objectsTab).toHaveAccessibleDescription('Сбой части')
 await expect(poi.getByRole('button', { name: 'Повторить загрузку объектов', exact: true })).toBeVisible()
 const old = calls.length
 await poi.click({ position: { x: 12, y: 16 } });await expect(page.getByRole('tab',{name:'Что рядом',exact:true})).toHaveAttribute('aria-selected','true');await expect(page.getByRole('tab',{name:'Что рядом',exact:true})).toBeFocused()
 const reason = page.getByRole('status').filter({ hasText: 'Не загрузились категории' })
 await expect(reason).toContainText('Остановки')
 const pharmacy = page.locator('.pa-objects').getByRole('button', { name: /Synthetic API pharmacy/ })
 await expect(pharmacy).toBeVisible()
 let retry
 await page.route('**/api/v1/place-analysis', route => {
    calls.push(route.request().postDataJSON())
    retry = route
 })
 await page.getByRole('button', { name: 'Повторить загрузку объектов', exact: true }).click()
 await expect.poll(() => calls.length).toBe(old + 1)
 expect(calls.at(-1).blocks).toEqual(['poi'])
 await expect(pharmacy).toBeVisible()
 await retry.fulfill({ json: responseFor(calls.at(-1), { poi: 'READY' }) })
 await expect(objectsTab.locator('.pa-problem-tag')).toHaveCount(0)
 await page.getByRole('tab',{name:'Обзор',exact:true}).click();await sat.getByRole('button',{name:'Открыть растительность',exact:true}).click();await expect(page.getByRole('tab',{name:'Спутник',exact:true})).toHaveAttribute('aria-selected','true')
 await page.getByRole('tab',{name:'Обзор',exact:true}).click();await air.getByRole('button',{name:'Открыть воздух',exact:true}).press('Enter');await expect(page.getByRole('tab',{name:'Воздух',exact:true})).toHaveAttribute('aria-selected','true')
 expect(calls.length).toBe(old+1)
})

test('map controls float over the canvas with separate view and layer popovers', async ({ page }) => {
    const mobile = page.viewportSize().width <= 820
    await page.setViewportSize(mobile ? { width: 320, height: 500 } : { width: 1440, height: 900 })
    await page.goto('/analysis')
    const toolbar = page.getByRole('group', { name: 'Управление картой' })
    const toggle = toolbar.getByRole('button', { name: 'Слои карты' })
    const view = toolbar.getByRole('button', { name: 'Вид карты' })
    const zoomIn = toolbar.getByRole('button', { name: 'Приблизить карту' })
    const zoomOut = toolbar.getByRole('button', { name: 'Отдалить карту' })
    const theme = toolbar.getByLabel('Тема подложки карты')
    const layers = page.locator('#pa-layers-body')
    const canvas = await page.locator('.pa-map').boundingBox()
    const header = await page.getByRole('banner').boundingBox()
    expect(canvas.y).toBeCloseTo(header.y + header.height, 0)
    if (!mobile) await expect(page.getByRole('separator', { name: 'Ширина панели анализа' })).toHaveAttribute('aria-valuenow', '475')

    await expect(layers).toBeHidden()
    await toggle.press('Enter')
    await expect(layers).toBeVisible()
    await expect(theme).toBeHidden()
    await expect(layers.getByRole('checkbox', { name: 'Граница территории анализа' })).toBeVisible()
    await expect(layers.getByRole('checkbox', { name: 'Объекты рядом' })).toHaveCount(0)
    const menu = await layers.boundingBox()
    const opener = await toggle.boundingBox()
    expect(menu.x).toBeGreaterThanOrEqual(0)
    if (mobile) {
        const boxes = await Promise.all([view, toggle, zoomIn, zoomOut].map(control => control.boundingBox()))
        for (const box of boxes) {
            expect(box.width).toBeGreaterThanOrEqual(44)
            expect(box.height).toBeGreaterThanOrEqual(44)
            expect(menu.y).toBeGreaterThanOrEqual(box.y + box.height)
        }
        expect(menu.x + menu.width).toBeLessThanOrEqual(canvas.x + canvas.width)
    }
    else expect(menu.y).toBeGreaterThanOrEqual(opener.y + opener.height)
    expect(opener.y).toBeGreaterThan(canvas.y)
    await expect(layers.getByRole('group', { name: 'Подложка карты' })).toHaveCount(0)
    await view.press('Enter')
    await expect(layers).toBeHidden()
    await expect(theme).toBeVisible()
    expect(await page.locator('.pa-map').boundingBox()).toEqual(canvas)
    await theme.selectOption('dark')
    await expect(page.locator('.pa-map-host')).toHaveAttribute('data-map-theme', 'dark')
    await toolbar.getByRole('button', { name: '2D' }).press('Escape')
    await expect(layers).toBeHidden()
    await expect(view).toBeFocused()

    const zoom = () => page.evaluate(() => window.__smokeMapIn('.pa-map').getZoom())
    const initialZoom = await zoom()
    await zoomIn.press('Enter')
    await expect.poll(zoom).toBeCloseTo(initialZoom + 1, 2)
    await zoomOut.press('Enter')
    await expect.poll(zoom).toBeCloseTo(initialZoom, 2)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    if (!mobile) {
        await page.setViewportSize({ width: 821, height: 560 })
        const separator = page.getByRole('separator', { name: 'Ширина панели анализа' })
        await expect(separator).toHaveAttribute('aria-valuenow', '320')
        await separator.press('End')
        await expect(separator).toHaveAttribute('aria-valuenow', '399')
        const bar = await toolbar.boundingBox()
        const zoomOutBox = await zoomOut.boundingBox()
        expect(zoomOutBox.x + zoomOutBox.width).toBeLessThanOrEqual(bar.x + bar.width)
    }
})
