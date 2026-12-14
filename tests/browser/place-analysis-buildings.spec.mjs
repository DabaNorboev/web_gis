import { test, expect } from '@playwright/test'
import { responseFor } from '../frontend/fixtures/place-analysis.mjs'

test('building statistics switch from the visible map to the confirmed radius', async ({ page }) => {
    const scopes = []
    await page.route('**/api/v1/place-analysis/buildings', route => {
        const input = route.request().postDataJSON()
        scopes.push(input)
        if (scopes.length === 1) return route.fulfill({ status: 503, json: { code: 'BUILDINGS_TEMPORARILY_UNAVAILABLE' } })
        const total = input.scope === 'circle' ? 3 : 5
        return route.fulfill({ json: { snapshot_id: 7, scope: input.scope, found: total,
            coverage: input.scope === 'circle' ? 'PARTIAL' : 'COVERED', total: input.scope === 'circle' ? null : total,
            counts: { residential: total - 1, unknown: 1 },
            map_limited: false, geometry: { type: 'FeatureCollection', features: [] } } })
    })
    await page.route('**/api/v1/addresses/resolve-point', route => route.fulfill({ json: {} }))
    await page.route('**/api/v1/place-analysis', route => route.fulfill({ json: responseFor(route.request().postDataJSON()) }))
    await page.goto('/')
    await expect.poll(() => page.evaluate(() => !!window.__smokeMapIn('.pa-map')?.isStyleLoaded())).toBe(true)
    const view = page.getByRole('button', { name: 'Вид карты', exact: true })
    await view.press('Enter')
    const buildings = page.getByRole('checkbox', { name: 'Категории и статистика зданий' })
    await buildings.check()
    const stats = page.getByRole('region', { name: 'Статистика по зданиям' })
    await stats.getByRole('button', { name: 'Повторить' }).press('Enter')
    await expect(stats).toContainText('Здания в видимой области')
    expect(scopes[1]).toEqual(scopes[0])
    expect(scopes[1].corners).toHaveLength(4)
    await expect(stats).toContainText('Всего в наборе: 5')
    expect(scopes.at(-1)).toMatchObject({ scope: 'viewport' })
    await view.press('Enter')

    await page.getByRole('button', { name: 'Точка на карте', exact: true }).press('Enter')
    await page.locator('.pa-map').press('Enter')
    await page.getByRole('button', { name: 'Использовать точку', exact: true }).press('Enter')
    await expect.poll(() => scopes.at(-1)?.scope).toEqual('circle')
    expect(scopes.at(-1).radius_m).toBe(500)
    await view.press('Enter')
    await expect(stats).toContainText('Здания в радиусе')
    await expect(stats).toContainText('Общее число зданий неизвестно')
    await expect(stats).toContainText('Найдено в доступных данных: 3')
    await buildings.uncheck()
    await expect(stats).toHaveCount(0)
})
