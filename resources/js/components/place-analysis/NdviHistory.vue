<script setup lang="ts">
import { computed } from 'vue'
import type { SatelliteRelease } from '@/types/placeAnalysis'
import { formatMeanNdvi, formatObservationDate } from '@/utils/satellite'

const props = defineProps<{ releases: readonly SatelliteRelease[]; date: string }>()
const series = computed(() => {
    const rows = props.releases
    const times = rows.map(row => Date.parse(row.date))
    const start = times[0]!
    const duration = times.at(-1)! - start
    const values = rows.map(row => row.status === 'READY' ? row.mean_ndvi : null)
    const valid = values.filter(value => value !== null)
    if (!valid.length) return null
    const low = Math.max(-1, Math.floor(Math.min(...valid) * 20 - 0.1) / 20)
    const high = Math.min(1, Math.ceil(Math.max(...valid) * 20 + 0.1) / 20)
    const ticks = Array.from({ length: 4 }, (_, i) => Math.round((high - i * (high - low) / 3) * 100) / 100 || 0)
    const points = rows.map((row, i) => {
        const value = values[i]
        const x = duration ? 100 * (times[i]! - start) / duration : 50
        const y = value == null ? null : 100 * (high - value) / (high - low)
        return { date: row.date, x, y, label: formatMeanNdvi(value ?? null), warning: !!row.warnings.length }
    })
    // Keep unavailable acquisitions as gaps, including isolated observations.
    const segments = points.flatMap((p, i) => {
        const prev = points[i - 1]
        if (prev?.y == null || p.y === null) return []
        const line = `${prev.x},${prev.y} ${p.x},${p.y}`
        return [{ line, area: `${line} ${p.x},100 ${prev.x},100` }]
    })
    const labels = points.filter((p, i) => i === 0 || i === points.length - 1)
    const middle = points.find(p => p.x >= 40 && p.x <= 60)
    if (middle) labels.splice(1, 0, middle)
    return { points, ticks, segments, labels, selected: points.find(p => p.date === props.date && p.y !== null) }
})
</script>

<template>
    <div v-if="series" class="pa-ndvi-history" role="img" aria-label="Средний NDVI по датам съёмки. Значения и покрытие доступны в таблице.">
        <div v-for="(tick, i) in series.ticks" :key="i" class="pa-ndvi-history__grid" :style="{ top: i * 100 / 3 + '%' }">
            <span>{{ formatMeanNdvi(tick) }}</span>
        </div>
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
            <defs>
                <linearGradient id="pa-history-fill" gradientUnits="userSpaceOnUse" x2="0" y2="100">
                    <stop stop-color="currentColor" stop-opacity=".2" />
                    <stop offset="1" stop-color="currentColor" stop-opacity=".02" />
                </linearGradient>
            </defs>
            <g v-for="(segment, i) in series.segments" :key="i">
                <polygon :points="segment.area" fill="url(#pa-history-fill)" />
                <polyline :points="segment.line" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" vector-effect="non-scaling-stroke" />
            </g>
        </svg>
        <span v-for="point in series.points" :key="point.date" class="pa-ndvi-history__dot"
            :class="{ 'is-gap': point.y === null, 'is-current': point === series.selected }"
            :style="{ left: point.x + '%', top: (point.y ?? 100) + '%' }"
            :title="formatObservationDate(point.date) + ' · ' + point.label + (point.warning ? ' · ограничение' : '')"></span>
        <strong v-if="series.selected" :style="{ left: 'clamp(18px, ' + series.selected.x + '%, 100% - 18px)', top: series.selected.y + '%' }">
            {{ series.selected.label }}
        </strong>
        <div class="pa-ndvi-history__dates">
            <time v-for="point in series.labels" :key="point.date" :datetime="point.date">{{ formatObservationDate(point.date) }}</time>
        </div>
    </div>
    <p v-else class="pa-note">Для этих дат нет значений NDVI.</p>
</template>

<style scoped>
.pa-ndvi-history { position: relative; margin: 35px 8px 36px 44px; height: 116px; color: var(--pa-accent); font-variant-numeric: tabular-nums; }
.pa-ndvi-history svg { position: absolute; inset: 0; width: 100%; height: 100%; overflow: visible; }
.pa-ndvi-history__grid { position: absolute; width: 100%; border-top: 1px solid var(--pa-line); }
.pa-ndvi-history__grid span { position: absolute; right: calc(100% + 7px); transform: translateY(-50%); }
.pa-ndvi-history__dot { position: absolute; transform: translate(-50%, -50%); width: 9px; height: 9px; border-radius: 50%; border: 2px solid currentColor; background: var(--pa-surface); }
.pa-ndvi-history__dot.is-current { background: currentColor; }
.pa-ndvi-history__dot.is-gap { border: 0; border-radius: 0; height: 2px; background: var(--pa-muted); }
.pa-ndvi-history strong { position: absolute; transform: translate(-50%, calc(-100% - 7px)); padding: 2px 6px; border-radius: 5px; background: var(--pa-accent); color: var(--pa-on-accent); pointer-events: none; }
.pa-ndvi-history__dates { position: absolute; inset: calc(100% + 9px) -6px auto; display: flex; justify-content: space-between; }
.pa-ndvi-history__grid, .pa-ndvi-history__dates { font-size: var(--pa-text-caption); color: var(--pa-muted); }
</style>
