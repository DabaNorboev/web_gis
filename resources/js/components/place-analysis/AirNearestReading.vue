<script setup lang="ts">
import { computed } from 'vue'
import { Navigation } from '@lucide/vue'
import type { CurrentWeather } from '@/api/weather'
import type { AnalysisStation } from '@/types/placeAnalysis'
import { airHourLabel, airReadingLabel, airStationDistanceLabel } from '@/utils/airObservation'
import { airChart } from '@/utils/airChart'
import { windReading } from '@/utils/wind'

const props = defineProps<{ station: AnalysisStation; wind?: CurrentWeather }>()
const concentration = new Intl.NumberFormat('ru-RU', { maximumSignificantDigits: 4 })
const reading = computed(() => props.station.latest)
const rows = computed(() => props.station.recent_rows ?? [])
const trend = computed(() => {
    const { primary, zero } = airChart(rows.value, [], false)
    const fills: string[] = []
    const dots: number[] = []
    let segment = ''
    primary.points.forEach((point, i, points) => {
        if (!point) return
        if (!points[i - 1]) segment = 'M' + point.x + ',' + (100 - zero)
        segment += 'L' + point.x + ',' + point.y
        if (!points[i + 1]) {
            if (points[i - 1]) fills.push(segment + 'V' + (100 - zero) + 'Z')
            else dots.push(i)
        }
    })
    return { ...primary, fills, dots }
})
</script>

<template>
    <div class="pa-air-nearest pa-overview-reading">
        <div class="pa-overview-reading__line">
            <span v-if="reading && reading.value !== null" class="pa-air-nearest__reading">
                <span>PM2,5</span> <strong :title="airReadingLabel(reading)">{{ concentration.format(reading.value) }}</strong> мкг/м³
            </span>
            <span v-else>Нет данных PM2,5<template v-if="reading"> · {{ airReadingLabel(reading) }}</template></span>
            <time v-if="reading" title="Время источника, часовой пояс не подтверждён"
                :datetime="reading.observed_at_raw.replace(' ', 'T')">{{ airHourLabel(reading.observed_at_raw) }}</time>
        </div>
        <div v-if="trend.path" class="pa-air-trend">
            <div>
                <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
                    <path :d="trend.fills.join('')" fill="currentColor" opacity=".13" />
                    <path :d="trend.path" fill="none" stroke="currentColor" stroke-width="2" vector-effect="non-scaling-stroke" />
                </svg>
                <i v-for="i in trend.dots" :key="i" :style="{ left: trend.points[i]!.x + '%', top: trend.points[i]!.y + '%' }"></i>
            </div>
            <span>{{ rows.length }} ч</span>
        </div>
        <p v-else-if="rows.length">За {{ rows.length }} ч нет измерений</p>
        <div class="pa-air-tags">
            <span><span class="sr-only">Ближайшая станция · </span>{{ station.name }} · {{ airStationDistanceLabel(station.distance_m) }}</span>
            <span v-if="wind && wind.wind_speed_m_s !== null" title="Текущий ветер в Красноярске">
                <Navigation v-if="wind.wind_direction_deg !== null && wind.wind_speed_m_s" :size="14" aria-hidden="true"
                    :style="{ transform: 'rotate(' + (wind.wind_direction_deg + 135) + 'deg)' }" />
                {{ windReading(wind) }}
            </span>
        </div>
    </div>
</template>
