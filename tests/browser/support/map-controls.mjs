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

export async function showSatelliteInLayers(page) {
    const layers = page.getByRole('button', { name: 'Слои карты', exact: true })
    const view = page.getByRole('button', { name: 'Вид карты', exact: true })
    const layersOpen = await layers.getAttribute('aria-expanded') === 'true'
    const viewOpen = await view.getAttribute('aria-expanded') === 'true'
    await openMapLayers(page)
    await page.locator('[data-layer-key="satellite"] input[type="checkbox"]').check()
    if (viewOpen) await openMapSettings(page)
    else if (!layersOpen) await layers.click()
}

export async function enablePlaceComparison(page) {
    await page.addInitScript(() => localStorage.setItem('placelens:place-comparison:v1', 'true'))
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
    await page.getByRole('button', { name: 'Выбрать новую точку' }).press('Enter')
}
