<script setup lang="ts">
import { computed, ref } from 'vue'
import type { SatelliteLegend, SatelliteSelected } from '@/types/placeAnalysis'
import { formatCircleFraction, formatMeanNdvi, ndviBands, ndviMarker } from '@/utils/satellite'

const props = defineProps<{ legend: SatelliteLegend; observation?: SatelliteSelected }>()
const selected = defineModel<number[]>('bands', { default: () => [] })
const bands = computed(() => ndviBands(props.legend))
const detail = ref<number | null>(null)
const marker = computed(() => props.observation?.mean_ndvi == null ? null : ndviMarker(props.observation.mean_ndvi, bands.value))
function share(index: number) {
    const coverage = props.observation?.coverage
    const count = coverage?.ndvi_band_pixels?.[index]
    return coverage?.usable_pixels && count !== undefined
        ? formatCircleFraction(count / coverage.usable_pixels) + ' пригодной площади' : 'Доля неизвестна'
}
function toggle(index: number) {
    detail.value = index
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
                    :aria-label="band.label + ' NDVI · ' + number(band.min) + ' … ' + number(band.max) + ' · ' + share(i)"
                    :style="{ background: band.background }" @pointerenter="detail = i" @focus="detail = i" @click="toggle(i)">
                    <span v-if="selected.includes(i)" aria-hidden="true">✓</span>
                </button>
                <span v-if="marker !== null" class="pa-band-scale__marker" :style="{ left: marker + '%' }" aria-hidden="true"></span>
            </div>
            <div class="pa-band-scale__edges" aria-hidden="true">
                <span v-for="band in bands" :key="band.min">{{ number(band.min) }}</span><span>1</span>
            </div>
            <p v-if="marker !== null">▼ Среднее А · {{ formatMeanNdvi(observation.mean_ndvi) }}</p>
            <p role="status">{{ detail === null ? 'Выберите диапазон, чтобы узнать его долю.' : bands[detail].label + ' NDVI · А · ' + share(detail) }}</p>
            <button v-if="selected.length" type="button" class="pa-outline" @click="selected = []; detail = null">Сбросить выделение</button>
        </div>
        <div v-for="item in bands.length ? bands : legend.classes" :key="item.label" class="pa-legend__row">
            <span class="pa-legend__swatch" :style="{ background: 'background' in item ? item.background : item.color }" aria-hidden="true" />
            {{ item.label }} · {{ number(item.min) }} … {{ number(item.max) }}
        </div>
        <div class="pa-legend__row">
            <span class="pa-legend__swatch pa-legend__swatch--unknown" aria-hidden="true" />
            {{ legend.unknown.label }}
        </div>
    </div>
</template>
