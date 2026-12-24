<script setup lang="ts">
import { computed, ref } from 'vue'
import type { SatelliteLegend, SatelliteSelected } from '@/types/placeAnalysis'
import { formatCircleFraction, ndviBands, ndviMarker } from '@/utils/satellite'

const props = defineProps<{ legend: SatelliteLegend; observation?: SatelliteSelected }>()
const selected = defineModel<number[]>('bands', { default: () => [] })
const bands = computed(() => ndviBands(props.legend))
const hovered = ref<number | null>(null)
const focused = ref<number | null>(null)
const detail = computed(() => hovered.value ?? focused.value ?? selected.value.at(-1))
function describe(index: number) {
    const band = bands.value[index]!
    return `${band.label} NDVI · ${number(band.min)}–${number(band.max)} · ${share(index)}`
}
const marker = computed(() => props.observation?.mean_ndvi == null ? null : ndviMarker(props.observation.mean_ndvi, bands.value))
function share(index: number, compact = false) {
    const coverage = props.observation?.coverage
    const count = coverage?.ndvi_band_pixels?.[index]
    return coverage?.usable_pixels && count !== undefined
        ? formatCircleFraction(count / coverage.usable_pixels) + (compact ? '' : ' пригодной площади') : 'Доля неизвестна'
}
function toggle(index: number) {
    selected.value = selected.value.includes(index)
        ? selected.value.filter(item => item !== index) : [...selected.value, index].sort()
}
const number = (value: number) => value.toLocaleString('ru-RU').replace('-', '−')
</script>

<template>
    <div>
        <div v-if="observation && bands.length" class="pa-band-scale">
            <div class="pa-band-scale__bar" role="group" aria-label="Выделить диапазоны NDVI на карте">
                <button v-for="(band, i) in bands" :key="i" type="button" :aria-pressed="selected.includes(i)"
                    :aria-label="describe(i)" :style="{ background: band.background }"
                    @pointermove="hovered = i" @pointerleave="hovered = null" @pointercancel="hovered = null"
                    @focus="hovered = null; focused = i" @blur="focused = null" @click="toggle(i)">
                    <span v-if="selected.includes(i)" aria-hidden="true">✓</span>
                </button>
                <span v-if="marker !== null" class="pa-band-scale__marker" :style="{ left: marker + '%' }" aria-hidden="true"></span>
            </div>
            <div class="pa-band-scale__edges" aria-hidden="true">
                <span v-for="band in bands" :key="band.min">{{ number(band.min) }}</span><span>1</span>
            </div>
            <p role="status">
                <template v-if="detail !== undefined && bands[detail]">
                    <i :style="{ background: bands[detail].background }" aria-hidden="true"></i>
                    <span>{{ bands[detail].label }} NDVI · {{ number(bands[detail].min) }}–{{ number(bands[detail].max) }}</span>
                    <strong>{{ share(detail, true) }}</strong>
                </template>
            </p>
            <button v-if="selected.length" type="button" class="pa-outline" @click="selected = []">Сбросить выделение</button>
        </div>
        <template v-else>
            <div v-for="item in bands.length ? bands : legend.classes" :key="item.label" class="pa-legend__row">
                <span class="pa-legend__swatch" :style="{ background: 'background' in item ? item.background : item.color }" aria-hidden="true" />
                {{ item.label }} · {{ number(item.min) }} … {{ number(item.max) }}
            </div>
        </template>
        <div class="pa-legend__row">
            <span class="pa-legend__swatch pa-legend__swatch--unknown" aria-hidden="true" />
            {{ legend.unknown.label }}
        </div>
    </div>
</template>
