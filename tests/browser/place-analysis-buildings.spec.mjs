import { test, expect } from '@playwright/test'
import { responseFor } from '../frontend/fixtures/place-analysis.mjs'
import { showAnalysisSheet } from './support/map-controls.mjs'

test('the coursework map never loads building statistics for the viewport or a confirmed place', async ({ page }) => {
    const scopes = []
    await page.route('**/api/v1/place-analysis/buildings', route => {
        scopes.push(route.request().postDataJSON())
        return route.abort()
    })
    await page.route('**/api/v1/addresses/resolve-point', route => route.fulfill({ json: {} }))
    await page.route('**/api/v1/place-analysis', route => route.fulfill({ json: responseFor(route.request().postDataJSON()) }))
    await page.goto('/')
    await showAnalysisSheet(page)
    await expect.poll(() => page.evaluate(() => !!window.__smokeMapIn('.pa-map')?.isStyleLoaded())).toBe(true)
    const view = page.getByRole('button', { name: 'Вид карты', exact: true })
    await view.press('Enter')
    const viewPanel = page.getByRole('complementary', { name: 'Вид карты' })
    await expect(viewPanel.getByRole('group', { name: 'Подложка карты' })).toBeVisible()
    await expect(viewPanel.getByRole('checkbox', { name: 'Категории и статистика зданий' })).toHaveCount(0)
    const layers = page.getByRole('button', { name: 'Слои карты', exact: true })
    await layers.press('Enter')
    const layersPanel = page.getByRole('complementary', { name: 'Слои карты' })
    await expect(layersPanel.getByRole('group', { name: 'Подложка карты' })).toHaveCount(0)
    const buildings = layersPanel.getByRole('checkbox', { name: 'Категории и статистика зданий' })
    await expect(layersPanel).toBeVisible()
    await expect(buildings).toHaveCount(0)
    await layers.press('Enter')
    await page.getByRole('button', { name: 'Точка на карте', exact: true }).press('Enter')
    await page.locator('.pa-map').press('Enter')
    await page.getByRole('button', { name: 'Использовать точку', exact: true }).press('Enter')
    await expect(page.getByRole('tab', { name: 'Обзор', exact: true })).toBeVisible()
    await layers.press('Enter')
    await expect(layersPanel).toBeVisible()
    await expect(buildings).toHaveCount(0)
    await expect(page.getByRole('region', { name: 'Статистика по зданиям' })).toHaveCount(0)
    await expect(layersPanel.getByRole('button', { name: 'Статистика зданий в радиусе' })).toHaveCount(0)
    expect(scopes).toEqual([])
})
