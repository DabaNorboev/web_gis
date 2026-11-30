export async function openMapSettings(page) {
    const toggle = page.getByRole('button', { name: 'Вид карты', exact: true })
    if (await toggle.getAttribute('aria-expanded') === 'false') {
        await toggle.click()
    }
}

export async function openMapLayers(page) {
    const toggle = page.getByRole('button', { name: 'Слои карты', exact: true })
    if (await toggle.getAttribute('aria-expanded') === 'false') {
        await toggle.click()
    }
}

export async function enableVegetation(page) {
    await page.addInitScript(() => localStorage.setItem('placelens:vegetation:v1', 'true'))
}

export async function showAnalysisSheet(page, position = 'half') {
    if (page.viewportSize().width > 820) return
    const handle = page.locator('.pa-sheet-handle')
    if (await page.locator('#pa-panel').getAttribute('data-position') === position) return
    await handle.press(position === 'full' ? 'End' : 'Home')
    if (position === 'half') await handle.press('ArrowUp')
}

export async function startPointSelection(page) {
    const control = page.locator('header .pa-search-point')
    if (await control.getAttribute('aria-expanded') === null) {
        await control.press('Enter')
        return
    }
    if (await control.getAttribute('aria-expanded') === 'false') await control.press('Enter')
    await page.getByRole('button', { name: 'Выбрать другую точку' }).press('Enter')
}
