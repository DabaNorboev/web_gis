import { test, expect } from '@playwright/test'

test('closing Layers during its first download preserves focus and does not reopen it', async ({ page }) => {
    let requests = 0
    let release
    const download = new Promise(resolve => { release = resolve })
    await page.route('**/assets/MapLayersPanel-*.js', async route => {
        requests++
        await download
        await route.continue()
    })
    await page.goto('/analysis')
    const toggle = page.getByRole('button', { name: 'Слои карты', exact: true })
    const panel = page.locator('#pa-layers-body')
    await expect(toggle).toHaveAttribute('aria-controls', 'pa-layers-body')
    await expect(panel).toBeAttached()
    expect(requests).toBe(0)
    try {
        await toggle.press('Enter')
        await expect.poll(() => requests).toBe(1)
        await toggle.press('Escape')
        await expect(toggle).toBeFocused()
    } finally {
        release()
    }
    const boundary = panel.getByRole('checkbox', { name: 'Граница территории анализа', includeHidden: true })
    await expect(boundary).toBeAttached()
    await expect(panel).toBeHidden()
    await expect(toggle).toBeFocused()
    await toggle.press('Enter')
    await boundary.uncheck()
    await boundary.press('Escape')
    await expect(toggle).toBeFocused()
    await toggle.press('Enter')
    await expect(boundary).toBeVisible()
    await expect(boundary).not.toBeChecked()
    expect(requests).toBe(1)
})

test('failed layer download leaves the map view menu accessible', async ({ page }) => {
    await page.route('**/assets/MapLayersPanel-*.js', route => route.abort())
    await page.goto('/analysis')
    const toggle = page.getByRole('button', { name: 'Слои карты', exact: true })
    await toggle.press('Enter')
    await expect(page.locator('#pa-layers-body').getByRole('alert')).toBeVisible()
    await toggle.press('Escape')
    await expect(toggle).toBeFocused()
    const view = page.getByRole('button', { name: 'Вид карты', exact: true })
    await view.press('Enter')
    const theme = page.getByLabel('Тема подложки карты')
    await expect(theme).toBeVisible()
    await theme.press('Escape')
    await expect(theme).toBeHidden()
    await expect(view).toBeFocused()
})
