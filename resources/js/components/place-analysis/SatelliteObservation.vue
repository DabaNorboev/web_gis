<script setup lang="ts">
import { observationDate } from '@/utils/observationDate'
import { computed } from 'vue'
import { Info, Leaf, TriangleAlert } from '@lucide/vue'
import type { SatelliteSelected } from '@/types/placeAnalysis'
import {
    formatCircleFraction, formatMeanNdvi, formatObservationDate,
    satelliteReasonLabel, satelliteWarningMessages,
} from '@/utils/satellite'

const props = defineProps<{ selected: SatelliteSelected; radius: number }>()
const selectedCoverage = computed(() => props.selected.coverage)
const greenShare = computed(() => {
    const coverage = selectedCoverage.value
    const bands = coverage?.ndvi_band_pixels
    if (props.selected.status !== 'READY' || !coverage?.usable_pixels || !bands) return null
    return formatCircleFraction((bands[3]! + bands[4]!) / coverage.usable_pixels)
})
function closeDetails(event: KeyboardEvent) {
    if (event.currentTarget instanceof HTMLDetailsElement && event.currentTarget.open) {
        event.stopPropagation()
        event.currentTarget.open = false
    }
}
const selectedWarningList = computed(() => satelliteWarningMessages(props.selected))
</script>

<template>
    <p v-if="selected.reason === 'DATE_NOT_IN_CATALOG'" class="pa-note pa-note--strong" role="status">
        Даты {{ formatObservationDate(selected.date) }} нет в каталоге для этого круга. Выберите другую дату.
    </p>
    <template v-else-if="selected.reason !== 'DATE_NOT_SELECTED'">
        <p v-if="selected.status !== 'READY'" class="pa-note pa-note--strong" role="status">
            Средний NDVI недоступен. {{ satelliteReasonLabel(selected.mean_ndvi_reason) }}.
        </p>
        <dl class="pa-sat-meta">
            <div class="pa-sat-mean">
                <dt>Средний NDVI</dt>
                <dd>{{ formatMeanNdvi(selected.mean_ndvi) }}</dd>
            </div>
            <div v-if="greenShare" class="pa-sat-green">
                <dt><Leaf :size="15" aria-hidden="true" />Озеленение</dt>
                <dd>{{ greenShare }}</dd>
            </div>
        </dl>
        <details class="pa-sat-context" @keydown.esc="closeDetails">
            <summary>
                <span>Радиус {{ radius }} м<template
                    v-if="selectedCoverage && selectedCoverage.usable_fraction < 1"> · <span data-satellite-coverage>Покрытие {{ formatCircleFraction(selectedCoverage.usable_fraction) }}</span></template></span>
                <Info :size="16" aria-hidden="true" />
                <span class="sr-only">Источник и метод расчёта NDVI</span>
            </summary>
            <p><time :datetime="selected.date ?? undefined">{{ observationDate(selected.date) }}</time> · Снимок Copernicus Sentinel-2 L2A. Покрытие показывает, какая часть круга пригодна для расчёта NDVI.</p>
            <p v-if="greenShare">Озеленение — оценка по снимку. Это доля пригодной площади с NDVI ≥ 0,4.</p>
        </details>
        <div v-if="selectedWarningList.length" class="pa-alert pa-alert--warning" role="status">
            <TriangleAlert :size="16" aria-hidden="true" />
            <div><p v-for="message in selectedWarningList" :key="message">{{ message }}</p></div>
        </div>
    </template>
</template>
