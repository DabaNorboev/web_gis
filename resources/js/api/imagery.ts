const googleSatelliteTiles = 'https://mt1.google.com/vt/lyrs=s&hl=ru&x={x}&y={y}&z={z}'
const googleTiles = '/api/v1/basemap/imagery/{z}/{x}/{y}?style=satellite'

export type Imagery = {
    provider: 'google_direct' | 'google'
    attribution: string
    maxZoom: number
    tileSize: number
    tiles: string
}

export async function loadImagery(bounds: { west: number; east: number; south: number; north: number; zoom: number }, signal: AbortSignal): Promise<Imagery> {
    const result = await fetch('/api/v1/basemap/imagery/viewport', {
        method: 'POST', signal, cache: 'no-store',
        headers: { 'Accept': 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify(bounds),
    })
    if (!result.ok) throw new Error('Imagery metadata unavailable')
    const data = await result.json()
    if (data?.provider === 'google_direct') {
        return {
            provider: 'google_direct', tiles: googleSatelliteTiles, maxZoom: 21, tileSize: 256,
            attribution: '© Google',
        }
    }
    if (data?.provider === 'google' && typeof data.attribution === 'string' && data.attribution.trim()
        && Number.isInteger(data.max_zoom) && data.max_zoom >= 0 && data.max_zoom <= 22
        && [256, 512].includes(data.tile_size)) {
        return {
            provider: 'google', tiles: googleTiles, maxZoom: data.max_zoom,
            tileSize: data.tile_size, attribution: data.attribution,
        }
    }
    throw new Error('Invalid imagery metadata')
}
