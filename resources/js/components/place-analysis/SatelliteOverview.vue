<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { MercatorCoordinate } from 'maplibre-gl'
import type { SatelliteData } from '@/types/placeAnalysis'
import { formatCircleFraction, formatMeanNdvi, formatObservationDate, ndviBands } from '@/utils/satellite'

const props = defineProps<{ satellite: SatelliteData; radius: number; bounds?: [number, number, number, number] }>()
const observation = computed(() => props.satellite.selected)
const coverage = computed(() => observation.value.coverage)
const shares = computed(() => {
    const counts = coverage.value?.ndvi_band_pixels
    const total = coverage.value?.usable_pixels
    const bands = ndviBands(props.satellite.legend)
    if (!counts || !total || !bands.length) return []
    return [
        { label: '< 0,2', count: counts[0]! + counts[1]!, color: bands[1]!.colors[0] },
        { label: '0,2 – < 0,4', count: counts[2]!, color: bands[2]!.colors[0] },
        { label: '≥ 0,4', count: counts[3]! + counts[4]!, color: bands[4]!.colors[0] },
    ].map(item => ({ ...item, share: formatCircleFraction(item.count / total) }))
})

// Frame the existing XYZ tiles using the server bounds. Statistics come only from coverage.
const preview = computed(() => {
    const layer = observation.value.layers?.ndvi
    if (!layer || !props.bounds) return null
    const [west, south, east, north] = props.bounds
    const [w, s, e, n] = layer.bounds
    const a = MercatorCoordinate.fromLngLat([west, north])
    const b = MercatorCoordinate.fromLngLat([east, south])
    const scale = 2 ** layer.maxzoom
    const width = (b.x - a.x) * scale, height = (b.y - a.y) * scale
    if (!(width > 0 && height > 0 && width <= 1 && height <= 1)) return null
    const start = MercatorCoordinate.fromLngLat([w, n])
    const end = MercatorCoordinate.fromLngLat([e, s])
    const tiles = []
    for (let x = Math.floor(Math.max(a.x, start.x) * scale); x < Math.min(b.x, end.x) * scale; x++) {
        for (let y = Math.floor(Math.max(a.y, start.y) * scale); y < Math.min(b.y, end.y) * scale; y++) {
            const src = layer.tiles[0]!.replace('{z}', String(layer.maxzoom)).replace('{x}', String(x)).replace('{y}', String(y))
            tiles.push({ src, x: 100 * (x - a.x * scale) / width, y: 100 * (y - a.y * scale) / height })
        }
    }
    return { tiles, width: 100 / width, height: 100 / height }
})
const failed = ref(false)
watch(preview, () => { failed.value = false })
</script>

<template>
    <div class="pa-overview-reading">
        <div class="pa-ndvi-summary">
            <div>
                NDVI
                <strong>{{ formatMeanNdvi(observation.mean_ndvi) }}</strong>
                <time :datetime="observation.date ?? undefined">Sentinel-2 · {{ formatObservationDate(observation.date) }}</time>
            </div>
            <svg v-if="preview?.tiles.length && !failed" class="pa-ndvi-thumbnail" viewBox="0 0 100 100"
                preserveAspectRatio="none" role="img" aria-label="NDVI в круге анализа">
                <image v-for="tile in preview.tiles" :key="tile.src" :href="tile.src" :x="tile.x" :y="tile.y"
                    :width="preview.width" :height="preview.height" preserveAspectRatio="none" @error="failed = true" />
                <circle cx="50" cy="50" r="5" fill="currentColor" stroke="white" vector-effect="non-scaling-stroke" stroke-width="2" />
            </svg>
        </div>
        <div v-if="shares.length" class="pa-ndvi-shares" role="group" aria-label="Доли пригодной площади по диапазонам NDVI">
            <div aria-hidden="true"><i v-for="item in shares" :key="item.label" :style="{ background: item.color, flex: item.count }"></i></div>
            <span v-for="item in shares" :key="item.label"><i :style="{ background: item.color }"></i>{{ item.label }} <b>{{ item.share }}</b></span>
        </div>
        <p>Радиус {{ radius }} м<template v-if="coverage && coverage.usable_fraction < 1"> · Данные для {{ formatCircleFraction(coverage.usable_fraction) }} круга</template></p>
        <p v-if="observation.warnings?.length">Есть ограничения съёмки. Подробности во вкладке NDVI.</p>
    </div>
</template>
