<script setup lang="ts">
import { formatObservationDate } from '@/utils/satellite'
import type { PlaceComparisonSummary } from '@/utils/placeComparisonSummary'
import type { ComparisonSide } from '@/composables/usePlaceComparison'
import type { AnalysisBlockKey } from '@/types/placeAnalysis'

defineProps<{
    active: ComparisonSide
    labelA: string
    labelB: string | null
    radiusA: number
    radiusB: number | null
    dateA: string | null
    datesA: readonly string[]
    dateB: string | null
    datesB: readonly string[]
    canEditA: boolean
    canEditDateA: boolean
    sideA: PlaceComparisonSummary
    sideB: PlaceComparisonSummary | null
    differences: readonly string[]
    vegetation: boolean
    choosing: boolean
    retryable: readonly AnalysisBlockKey[]
}>()
const emit = defineEmits<{
    close: []; activate: [ComparisonSide]; address: []; point: []; radius: [ComparisonSide, number]; date: [ComparisonSide, string]; retry: [AnalysisBlockKey]
}>()
function changeRadius(side: ComparisonSide, current: number | null, event: Event) {
    const input = event.target as HTMLInputElement
    const radius = Number.isFinite(input.valueAsNumber) ? Math.min(1000, Math.max(200, Math.round(input.valueAsNumber))) : current
    input.value = radius === null ? '' : String(radius)
    if (radius !== null && radius !== current) emit('radius', side, radius)
}
const blockLabels = { poi: 'объекты', satellite: 'растительность', air: 'воздух' }
</script>

<template>
    <section class="pa-comparison" aria-labelledby="pa-comparison-title">
        <div class="pa-comparison__heading">
            <h2 id="pa-comparison-title" tabindex="-1">Сравнение двух мест</h2>
            <button type="button" class="pa-outline" @click="emit('close')">Закрыть</button>
        </div>
        <div class="pa-comparison__actions">
            <button type="button" class="pa-outline" @click="emit('address')">{{ labelB ? 'Заменить адрес Б' : 'Выбрать адрес Б' }}</button>
            <button type="button" class="pa-outline" @click="emit('point')">Место Б на карте</button>
        </div>
        <slot />
        <p v-if="!labelB && !choosing" class="pa-note">Выберите второе место. Первый анализ останется на месте.</p>
        <ul v-if="differences.length" class="pa-comparison__differences">
            <li v-for="line in differences" :key="line">{{ line }}</li>
        </ul>
        <div class="pa-comparison__sides" role="group" aria-label="Результаты по местам">
            <article v-for="side in (['a', 'b'] as const)" v-show="side === 'a' || !!sideB" :key="side" class="pa-comparison__side">
                <template v-if="side === 'a' || sideB">
                    <h3>{{ side === 'a' ? 'Место А' : 'Место Б' }}</h3>
                    <p class="pa-comparison__place">{{ side === 'a' ? labelA : labelB }}</p>
                    <button type="button" class="pa-outline" :aria-pressed="active === side" @click="emit('activate', side)">
                        {{ side === 'a' ? 'Показать А на карте' : 'Показать Б на карте' }}
                    </button>
                    <label class="pa-comparison__field">Радиус {{ side === 'a' ? 'А' : 'Б' }}, м
                        <input :value="side === 'a' ? radiusA : radiusB" type="number" min="200" max="1000" :disabled="choosing || side === 'a' && !canEditA"
                            @change="changeRadius(side, side === 'a' ? radiusA : radiusB, $event)">
                    </label>
                    <template v-for="summary in [side === 'a' ? sideA : sideB!]" :key="side">
                        <div class="pa-comparison__metric">
                            <h4>Что рядом</h4>
                            <p>{{ summary.poi.text }}</p>
                            <p v-if="summary.poi.condition" class="pa-note">{{ summary.poi.condition }}</p>
                            <dl v-if="summary.poi.categories.length">
                                <div v-for="item in summary.poi.categories" :key="item.label"><dt>{{ item.label }}</dt><dd>{{ item.value }}</dd></div>
                            </dl>
                        </div>
                        <div v-if="vegetation" class="pa-comparison__metric">
                            <h4>Растительность · NDVI</h4>
                            <template v-for="options in [side === 'a' ? datesA : datesB]" :key="side">
                                <label v-if="options.length" class="pa-comparison__field">Дата снимка {{ side === 'a' ? 'А' : 'Б' }}
                                    <select :value="(side === 'a' ? dateA : dateB) ?? ''" :disabled="choosing || side === 'a' && (!canEditA || !canEditDateA)" @change="emit('date', side, ($event.target as HTMLSelectElement).value)">
                                        <option value="">Не выбрана</option>
                                        <option v-if="side === 'b' && dateB && !options.includes(dateB)" :value="dateB">{{ formatObservationDate(dateB) }} · недоступна</option>
                                        <option v-for="date in options" :key="date" :value="date">{{ formatObservationDate(date) }}</option>
                                    </select>
                                </label>
                            </template>
                            <p>{{ summary.satellite.text }}</p>
                            <p v-if="summary.satellite.date || summary.satellite.coverage" class="pa-note">
                                {{ [summary.satellite.date, summary.satellite.coverage].filter(Boolean).join(' · ') }}
                            </p>
                        </div>
                        <div class="pa-comparison__metric">
                            <h4>Воздух · PM₂.₅</h4>
                            <p>{{ summary.air.text }}</p>
                            <p v-if="summary.air.station || summary.air.hour" class="pa-note">
                                {{ [summary.air.station, summary.air.hour].filter(Boolean).join(' · ') }}
                            </p>
                        </div>
                    </template>
                    <template v-if="side === 'b'">
                        <button v-for="key in retryable" :key="key" type="button" class="pa-outline" @click="emit('retry', key)">Повторить: {{ blockLabels[key] }}</button>
                    </template>
                </template>
            </article>
        </div>
        <p v-if="sideB" class="pa-note">Воздух показан по наблюдениям станций, не по точкам. Часы указаны как у источника, без пересчёта часового пояса. NDVI не означает процент зелени.</p>
    </section>
</template>

<style scoped>
.pa-comparison { padding: .8rem; display: grid; gap: .75rem; }
.pa-comparison__heading, .pa-comparison__actions { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: .4rem; }
.pa-comparison h2, .pa-comparison h3, .pa-comparison h4, .pa-comparison p, .pa-comparison dl { margin: 0; }
.pa-comparison h2 { font-size: 1.15rem; }
.pa-comparison h3 { font-size: 1rem; }
.pa-comparison h4 { font-size: .86rem; }
.pa-comparison__sides { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: .5rem; }
.pa-comparison__side { display: grid; min-width: 0; align-content: start; gap: .45rem; border: 1px solid var(--pa-border); padding: .55rem; background: var(--pa-surface); border-radius: 10px; }
.pa-comparison__side button[aria-pressed=true] { border-color: var(--pa-accent); background: var(--pa-accent-soft); color: var(--pa-accent); }
.pa-comparison__place { overflow-wrap: anywhere; font-weight: 600; }
.pa-comparison__field { display: grid; gap: .15rem; color: var(--pa-muted); }
.pa-comparison__field input, .pa-comparison__field select { width: 100%; min-width: 0; color: var(--pa-ink); background: var(--pa-surface); border: 1px solid var(--pa-border); border-radius: 6px; padding: 3px 5px; }
.pa-comparison__metric { display: grid; gap: .15rem; padding-top: .35rem; border-top: 1px solid var(--pa-line); overflow-wrap: anywhere; }
.pa-comparison__metric dl div { display: flex; justify-content: space-between; align-items: baseline; gap: .35rem; }
.pa-comparison__metric dd { margin: 0; text-align: right; }
.pa-comparison__differences { margin: 0; padding: .45rem .45rem .45rem 1.6rem; border-radius: 6px; color: var(--pa-info); background: var(--pa-canvas); }
@media (max-width: 820px) { .pa-comparison__sides { grid-template-columns: minmax(0, 1fr); } }
</style>
