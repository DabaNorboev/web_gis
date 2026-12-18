import { addProtocol } from 'maplibre-gl'

// Only the display copy of a categorical PNG is masked. Never infer statistics from tiles.
addProtocol('placelens-ndvi', async ({ url }, { signal }) => {
    const match = /^placelens-ndvi:\/\/filter\/([a-f0-9]{6}(?:-[a-f0-9]{6}){0,6})(\/api\/v1\/satellite\/[a-f0-9]{64}\/\d{4}-\d\d-\d\d\/ndvi\/1[0-3]\/\d{1,5}\/\d{1,5}\.png)$/.exec(url)
    if (!match) throw new Error('Invalid NDVI tile')
    const keep = new Set(match[1].split('-').map(color => parseInt(color, 16)))
    const response = await fetch(match[2], { signal, mode: 'same-origin', referrerPolicy: 'no-referrer' })
    if (!response.ok) throw new Error('NDVI tile unavailable')
    const image = await createImageBitmap(await response.blob(), { colorSpaceConversion: 'none' })
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 256
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    try {
        signal.throwIfAborted()
        if (!ctx || image.width !== 256 || image.height !== 256) throw new Error('Invalid NDVI image')
        ctx.drawImage(image, 0, 0)
    } finally { image.close() }
    const pixels = ctx.getImageData(0, 0, 256, 256)
    const rgba = pixels.data
    for (let i = 0; i < rgba.length; i += 4) {
        if (!keep.has((rgba[i] << 16) | (rgba[i + 1] << 8) | rgba[i + 2])) rgba[i + 3] = 0
    }
    ctx.putImageData(pixels, 0, 0)
    return { data: await createImageBitmap(canvas) }
})
