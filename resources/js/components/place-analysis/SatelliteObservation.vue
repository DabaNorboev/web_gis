<script setup lang="ts">
import { observationDate } from '@/utils/observationDate'
import { computed } from 'vue'
import { TriangleAlert } from '@lucide/vue'
import type { SatelliteSelected } from '@/types/placeAnalysis'
import {
    formatCircleFraction, formatMeanNdvi, formatObservationDate,
    satelliteReasonLabel, satelliteWarningMessages,
} from '@/utils/satellite'

const props = defineProps<{ selected: SatelliteSelected; radius: number }>()
const selectedCoverage = computed(() => props.selected.coverage)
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
                <dt>Средний NDVI в круге</dt>
                <dd>{{ formatMeanNdvi(selected.mean_ndvi) }}</dd>
            </div>
            <div class="pa-sat-context">
                <dt class="sr-only">Дата снимка и радиус</dt>
                <dd><time :datetime="selected.date ?? undefined">{{ observationDate(selected.date) }}</time> · Радиус {{ radius }} м</dd>
            </div>
            <div v-if="selectedCoverage" data-satellite-coverage>
                <dt class="sr-only">Пригодные данные NDVI</dt>
                <dd>Данные для {{ formatCircleFraction(selectedCoverage.usable_fraction) }} круга</dd>
            </div>
            <div v-if="selectedCoverage" data-satellite-gaps>
                <dt class="sr-only">Пропуски NDVI в круге</dt>
                <dd>Исключено маской {{ formatCircleFraction((selectedCoverage.geographic_pixels - selectedCoverage.usable_pixels) / selectedCoverage.circle_pixels) }}
                    · Нет данных {{ formatCircleFraction((selectedCoverage.circle_pixels - selectedCoverage.geographic_pixels) / selectedCoverage.circle_pixels) }}</dd>
            </div>
            <div class="pa-sat-source"><dt class="sr-only">Источник</dt><dd>Copernicus Sentinel-2 L2A</dd></div>
        </dl>
        <p v-if="selected.mean_ndvi !== null" class="pa-note">NDVI — индекс, а не процент растительности.</p>
        <div v-if="selectedWarningList.length" class="pa-alert pa-alert--warning" role="status">
            <TriangleAlert :size="16" aria-hidden="true" />
            <div><p v-for="message in selectedWarningList" :key="message">{{ message }}</p></div>
        </div>
        <slot />
    </template>
</template>
