<script setup lang="ts">
import { computed } from 'vue'
import { TriangleAlert } from '@lucide/vue'
import type { SatelliteSelected } from '@/types/placeAnalysis'
import {
    formatCircleFraction, formatMeanNdvi, formatObservationDate,
    satelliteReasonLabel, satelliteWarnings,
} from '@/utils/satellite'

const props = defineProps<{ selected: SatelliteSelected }>()
const selectedCoverage = computed(() => props.selected.coverage)
const selectedWarningList = computed(() => satelliteWarnings(props.selected))
</script>

<template>
    <template v-for="warning in selectedWarningList" :key="warning.code + warning.message">
        <div class="pa-alert pa-alert--warning" role="status">
            <TriangleAlert :size="16" aria-hidden="true" />
            <div><strong>Ограничение выбранной даты</strong><p>{{ warning.message }}</p></div>
        </div>
    </template>
    <p v-if="selected.reason === 'DATE_NOT_IN_CATALOG'" class="pa-note pa-note--strong" role="status">
        Даты {{ formatObservationDate(selected.date) }} нет в каталоге для этого круга. Выберите другую дату.
    </p>
    <template v-else-if="selected.reason !== 'DATE_NOT_SELECTED'">
        <p v-if="selected.status !== 'READY'" class="pa-note pa-note--strong" role="status">
            Средний NDVI недоступен. {{ satelliteReasonLabel(selected.mean_ndvi_reason) }}.
        </p>
        <p v-if="selectedCoverage && selectedCoverage.usable_fraction < 1" class="pa-alert pa-alert--warning" role="status">
            Покрытие неполное. Значения за пределами пригодной части круга неизвестны.
        </p>
        <dl class="pa-sat-meta">
            <div class="pa-sat-mean"><dt>Средний NDVI в круге</dt><dd>{{ formatMeanNdvi(selected.mean_ndvi) }}</dd></div>
            <div v-if="selectedCoverage" data-satellite-coverage>
                <dt>Пригодные данные NDVI</dt>
                <dd>{{ formatCircleFraction(selectedCoverage.usable_fraction) }} круга</dd>
            </div>
            <div><dt>Дата съёмки</dt><dd>{{ formatObservationDate(selected.date) }}</dd></div>
            <div><dt>Источник</dt><dd>Copernicus Sentinel-2 L2A</dd></div>
        </dl>
        <slot />
    </template>
</template>
