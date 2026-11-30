<script setup lang="ts">
import { computed, useTemplateRef } from 'vue'
import { ChevronDown, Wind } from '@lucide/vue'
import type { CurrentWeather, StationSide, WindRose } from '@/api/weather'
import type { WindResource } from '@/composables/useMapWind'
import { windCompass, windReading } from '@/utils/wind'

const props = defineProps<{
    current: WindResource<CurrentWeather>
    rose: WindResource<WindRose>
    roseOpen: boolean
    stationSide: StationSide
}>()
const emit = defineEmits<{ toggle: []; 'retry-current': []; 'retry-rose': [] }>()
const toggle = useTemplateRef<HTMLButtonElement>('toggle')
const number = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 })
const percent = new Intl.NumberFormat('ru-RU', { style: 'percent', maximumFractionDigits: 1 })
const modelTime = new Intl.DateTimeFormat('ru-RU', { timeZone: 'Asia/Krasnoyarsk', dateStyle: 'short', timeStyle: 'short' })
const archiveDate = new Intl.DateTimeFormat('ru-RU', { timeZone: 'UTC', dateStyle: 'short' })
const weather = computed(() => props.current.phase === 'ready' ? props.current.data : null)
const archive = computed(() => props.rose.phase === 'ready' ? props.rose.data : null)
const halfSector = 16 * Math.PI / 180
const spokes = computed(() => {
    const maximum = Math.max(...(archive.value?.sectors.map(sector => sector.share ?? 0) ?? [0]))
    // Use the next 25% interval on the radial scale so short bars remain legible.
    const scale = Math.max(.25, Math.ceil(maximum * 4) / 4)
    return {
        scale,
        bars: archive.value?.sectors.map(sector => {
            const radius = 58 * (sector.share ?? 0) / scale
            const x = radius * Math.sin(halfSector)
            const y = -radius * Math.cos(halfSector)
            return {
                angle: sector.direction_deg,
                label: windCompass[sector.direction_deg / 45][0],
                path: radius > 0 ? `M0 0 L${-x} ${y} A${radius} ${radius} 0 0 1 ${x} ${y} Z` : null,
            }
        }) ?? [],
    }
})

function closeRose(event: KeyboardEvent) {
    if (!props.roseOpen) return
    event.stopPropagation()
    emit('toggle')
    toggle.value?.focus()
}
</script>

<template>
    <section id="pa-wind-summary" class="pa-wind" aria-label="Ветер в Красноярске" tabindex="-1" @keydown.esc="closeRose">
        <div class="pa-wind__heading"><Wind :size="16" aria-hidden="true" /><strong>Ветер в Красноярске</strong></div>
        <div v-if="weather" class="pa-wind__current">
            <p><strong>{{ windReading(weather) }}</strong></p>
            <p v-if="weather.temperature_c !== null">{{ number.format(weather.temperature_c) }} °C</p>
            <p>Модель на <time :datetime="weather.valid_at">{{ modelTime.format(new Date(weather.valid_at)) }}</time></p>
            <p>Опорная точка города · <a href="https://open-meteo.com/">Open-Meteo</a></p>
        </div>
        <p v-else-if="current.phase === 'loading'" role="status">Загружаем текущий ветер…</p>
        <p v-else-if="current.phase === 'disabled'" role="status">Погодный источник отключён.</p>
        <div v-else-if="current.phase === 'error'" class="pa-wind__error">
            <p role="status">Текущая погода недоступна.</p>
            <button type="button" class="pa-outline" @click="emit('retry-current')">Повторить погоду</button>
        </div>
        <p v-if="stationSide" class="pa-wind__side">
            <strong>{{ stationSide === 'from' ? 'Станция со стороны, откуда дует' : 'Станция со стороны, куда дует' }}</strong>
            <small>По текущей городской модели</small>
        </p>
        <button ref="toggle" type="button" class="pa-outline pa-wind__toggle" :aria-expanded="roseOpen"
            aria-controls="pa-wind-rose" @click="emit('toggle')">
            Роза ветров <ChevronDown :size="15" aria-hidden="true" />
        </button>
        <div id="pa-wind-rose" v-show="roseOpen" class="pa-wind__rose">
            <p v-if="rose.phase === 'loading'" role="status">Загружаем розу ветров…</p>
            <p v-else-if="rose.phase === 'disabled'" role="status">Исторический источник отключён.</p>
            <div v-else-if="rose.phase === 'error'" class="pa-wind__error">
                <p role="status">История ветра недоступна.</p>
                <button type="button" class="pa-outline" @click="emit('retry-rose')">Повторить историю</button>
            </div>
            <template v-else-if="archive">
                <p><strong>{{ archiveDate.format(new Date(archive.start_date)) }} – {{ archiveDate.format(new Date(archive.end_date)) }}</strong></p>
                <p>30 суток · Красноярское время</p>
                <template v-if="archive.calm_share !== null">
                    <svg v-if="spokes.bars.some(bar => bar.path)" viewBox="-79 -79 158 158" class="pa-wind__chart" aria-hidden="true">
                        <circle v-for="ring in [14.5, 29, 43.5, 58]" :key="ring" :r="ring" class="pa-wind__ring" />
                        <g v-for="bar in spokes.bars" :key="bar.angle" :transform="`rotate(${bar.angle})`">
                            <line x1="0" y1="0" x2="0" y2="-58" class="pa-wind__ring" />
                            <path v-if="bar.path" :d="bar.path" class="pa-wind__bar" />
                            <text x="0" y="-67" :transform="`rotate(${-bar.angle}, 0, -70)`">{{ bar.label }}</text>
                        </g>
                    </svg>
                    <p>Откуда дул ветер<span v-if="spokes.bars.some(bar => bar.path)"> · край шкалы {{ percent.format(spokes.scale) }}</span></p>
                    <dl class="pa-wind__sectors">
                        <div v-for="(sector, index) in archive.sectors" :key="sector.direction_deg">
                            <dt>{{ windCompass[index][0] }}</dt><dd>{{ percent.format(sector.share ?? 0) }}</dd>
                        </div>
                    </dl>
                    <p>Штиль {{ percent.format(archive.calm_share) }}</p>
                </template>
                <p v-else role="status">В этом периоде нет пригодных данных о ветре.</p>
                <p>Пропуски {{ archive.missing_hours }} из {{ archive.expected_hours }} ч</p>
                <p>ECMWF IFS · <a href="https://open-meteo.com/en/docs/historical-weather-api">Open-Meteo</a></p>
            </template>
        </div>
    </section>
</template>
