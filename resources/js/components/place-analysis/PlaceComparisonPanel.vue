<script setup lang="ts">
import type { usePlaceComparisonView } from '@/composables/usePlaceComparisonView'
import type { ComparisonPlace } from './comparisonColumn'
import AnalysisHelp from './AnalysisHelp.vue'
import ComparisonPoi from './ComparisonPoi.vue'
import ComparisonAir from './ComparisonAir.vue'
import UiIconButton from '@/components/ui/UiIconButton.vue'
import { computed, nextTick, onMounted, onUnmounted, reactive, useTemplateRef } from 'vue'
import { ArrowDown, ArrowLeftRight, ArrowUp, ChevronDown, Leaf, MapPin, Wind, X } from '@lucide/vue'
import { DragDropProvider, type DragEndEvent } from '@dnd-kit/vue'
import { isSortable } from '@dnd-kit/vue/sortable'
import PlaceComparisonSortable from './PlaceComparisonSortable.vue'
import { overlapLabel } from '@/utils/placeComparisonMetrics'
import type { PoiCategory } from '@/place-analysis'
import ComparisonPlaceCard from './ComparisonPlaceCard.vue'
import ComparisonVegetation from './ComparisonVegetation.vue'
import { comparisonDistanceLabel, type PlaceComparisonSummary } from '@/utils/placeComparisonSummary'
import type { ComparisonZones } from '@/api/placeAnalysis'
import type { ComparisonSide } from '@/composables/usePlaceComparison'
import type { AnalysisBlockKey } from '@/types/placeAnalysis'

const props = defineProps<{
    first: ComparisonPlace & { label: string; radius: number; summary: PlaceComparisonSummary }
    second: ComparisonPlace
    dateA: string | null
    canEditA: boolean
    canEditDateA: boolean
    openBlocks: ReadonlySet<AnalysisBlockKey>
    mapLayer: AnalysisBlockKey | null
    category: PoiCategory | null
    relation: { zones: ComparisonZones | null; phase: 'idle' | 'loading' | 'ready' | 'error'; samePlace: boolean }
    vegetation: boolean
    choosing: boolean
    sharedZone: boolean
    labels: ReturnType<typeof usePlaceComparisonView>['comparisonLabels']
}>()
const emit = defineEmits<{
    close: []; choose: [ComparisonSide, 'address' | 'point']; radius: [ComparisonSide, number]; date: [string];
    retry: [ComparisonSide, AnalysisBlockKey]; 'shared-zone': [boolean]
    'toggle-block': [AnalysisBlockKey]; 'show-map': [AnalysisBlockKey]; 'show-place': [ComparisonSide]
    category: [PoiCategory]; 'retry-zones': []; 'open-controls': []
}>()
const columns = computed(() => props.labels.order.map((side, index) => ({
    side, index, letter: props.labels.letter(side), name: props.labels.name(side),
    ...(side === 'a' ? props.first : props.second),
})))
const placeCards = computed(() => props.second.label ? columns.value : [...columns.value].reverse())
const resultColumns = computed(() => props.second.label ? columns.value : columns.value.filter(column => column.side === 'a'))
const retrySections = computed(() => new Set(resultColumns.value.flatMap(column => column.retryable)))
const equalRadius = computed(() => props.second.radius === null || props.first.radius === props.second.radius)
const overlap = computed(() => overlapLabel(props.relation.zones?.overlap_fraction))
const blockOrder = reactive<AnalysisBlockKey[]>(['poi', 'air', 'satellite'])
const blockDetails = {
    poi: { label: 'Что рядом', icon: MapPin, help: 'Сравнивайте число объектов при одинаковых радиусах и выпусках данных. Прочерк означает, что значение неизвестно.' },
    air: { label: 'Воздух', icon: Wind, help: 'Для каждого места показана ближайшая станция с известным расстоянием. PM₂.₅ измерен на станции. Пригодность показаний для адреса не подтверждена.' },
    satellite: { label: 'Растительность', icon: Leaf, help: 'Средний NDVI рассчитан по пригодным пикселям в круге. Процент рядом показывает долю таких пикселей. Разница показана для одной даты, одинаковых радиусов и одного выпуска данных.' },
}
const blocks = computed(() => blockOrder
    .filter(key => key !== 'satellite' || props.vegetation)
    .map(key => ({ key, ...blockDetails[key] })))
function reorderBlocks(event: DragEndEvent) {
    const { source } = event.operation
    if (!event.canceled && isSortable(source)) moveBlock(source.initialIndex, source.index)
}
function moveBlock(from: number, to: number) {
    const order = blocks.value.map(block => block.key)
    if (from === to || from < 0 || from >= order.length || to < 0 || to >= order.length) return false
    const [moved] = order.splice(from, 1)
    order.splice(to, 0, moved!)
    if (!props.vegetation) order.splice(blockOrder.indexOf('satellite'), 0, 'satellite')
    blockOrder.splice(0, blockOrder.length, ...order)
    return true
}
async function moveBlockWithButton(index: number, direction: -1 | 1, event: MouseEvent) {
    const button = event.currentTarget as HTMLButtonElement
    if (moveBlock(index, index + direction)) {
        await nextTick()
        button.focus({ preventScroll: true })
    }
}
const comparisonPanel = useTemplateRef('comparisonPanel')
const radiusPreview = reactive<Partial<Record<ComparisonSide, number>>>({})
const radiusColumns = computed(() => columns.value.flatMap(column => column.radius === null || props.sharedZone && column.side !== 'a'
    ? [] : [{ ...column, radius: column.radius, preview: radiusPreview[column.side] ?? column.radius }]))
function previewRadius(side: ComparisonSide, event: Event) {
    radiusPreview[side] = (event.target as HTMLInputElement).valueAsNumber
}
function changeRadius(side: ComparisonSide, current: number, event: Event) {
    const radius = (event.target as HTMLInputElement).valueAsNumber
    delete radiusPreview[side]
    if (radius !== current) emit('radius', side, radius)
}
function onMenuToggle(event: Event) {
    const menu = event.target
    if (menu instanceof HTMLDetailsElement && menu.name === 'pa-comparison-controls' && menu.open) emit('open-controls')
}
function resetRadiusPreview(event: Event) {
    if ((event.currentTarget as HTMLDetailsElement).open) return
    delete radiusPreview.a
    delete radiusPreview.b
}
function closeMenu(event: KeyboardEvent) {
    if (!(event.target instanceof Element)) return
    const menu = event.target.closest<HTMLDetailsElement>('details[name="pa-comparison-controls"]')
    if (!menu?.open) return
    event.stopPropagation()
    menu.open = false
    menu.querySelector('summary')?.focus()
}
function closeMenuOutside(event: PointerEvent) {
    const menu = comparisonPanel.value?.querySelector<HTMLDetailsElement>('details[name="pa-comparison-controls"][open]')
    if (menu && event.target instanceof Node && !menu.contains(event.target)) menu.open = false
}
onMounted(() => document.addEventListener('pointerdown', closeMenuOutside))
onUnmounted(() => document.removeEventListener('pointerdown', closeMenuOutside))
</script>

<template>
    <section ref="comparisonPanel" @toggle.capture="onMenuToggle" @keydown.esc="closeMenu" class="pa-comparison" aria-labelledby="pa-comparison-title">
        <div class="pa-comparison__top" :class="{ 'is-paired': second.label && !choosing }">
            <div class="pa-comparison__heading">
                <div class="pa-comparison__title">
                    <h2 id="pa-comparison-title" tabindex="-1">Сравнение мест</h2>
                    <AnalysisHelp name="pa-comparison-controls" class="pa-comparison__menu pa-comparison__help">
                        <div class="pa-comparison__options" role="region" aria-label="Как читать сравнение">
                            <strong>Как читать сравнение</strong>
                            <p>А отмечено кругом, Б квадратом. Зоны строятся вокруг выбранных мест. «Показать на карте» включает слой раздела.</p>
                            <p>В «Что рядом» слева показано число объектов в зоне А, справа — в зоне Б. Столбики показывают величину этих чисел.</p>
                        </div>
                    </AnalysisHelp>
                </div>
                <div class="pa-comparison__actions">
                    <details name="pa-comparison-controls" class="pa-comparison__menu pa-comparison__menu--end pa-comparison__zone-menu" @toggle="resetRadiusPreview">
                        <summary class="pa-outline">
                            {{ sharedZone ? `Общий радиус: ${first.radius}\u00a0м` : 'Радиусы мест' }}
                            <ChevronDown :size="14" aria-hidden="true" />
                        </summary>
                        <div class="pa-comparison__options pa-comparison__zone-options">
                            <label v-if="second.label" class="pa-comparison__check">
                                <input type="checkbox" :checked="!sharedZone" :disabled="choosing || !canEditA && !sharedZone"
                                    @change="emit('shared-zone', !($event.target as HTMLInputElement).checked)">
                                Отдельный радиус для каждого места
                            </label>
                            <label v-for="column in radiusColumns" :key="column.side" class="pa-comparison__radius">
                                <span class="pa-comparison__radius-label">
                                    {{ sharedZone ? 'Общий радиус' : `Радиус ${column.letter}` }}
                                    <strong aria-hidden="true">{{ column.preview }} м</strong>
                                </span>
                                <input type="range" min="200" max="1000" :value="column.preview" :aria-valuetext="`${column.preview} м`"
                                    :disabled="choosing || column.side === 'a' && !canEditA" @input="previewRadius(column.side, $event)"
                                    @change="changeRadius(column.side, column.radius, $event)">
                            </label>
                            <div class="pa-comparison__radius-label pa-comparison__radius-limits" aria-hidden="true">
                                <span>200 м</span><span>1000 м</span>
                            </div>
                        </div>
                    </details>
                    <button v-if="second.label" class="pa-outline pa-comparison__swap" type="button" aria-label="Поменять А и Б местами"
                        title="Поменять А и Б местами" :disabled="choosing" @click="labels.swap()">
                        <span aria-hidden="true">А</span><ArrowLeftRight :size="15" aria-hidden="true" /><span aria-hidden="true">Б</span>
                    </button>
                    <UiIconButton class="pa-outline" :icon="X" label="Закрыть сравнение" title="Закрыть сравнение" @click="emit('close')" />
                </div>
            </div>
            <div class="pa-comparison__places" :class="{ 'is-awaiting-place': !second.label }">
                <ComparisonPlaceCard v-for="column in placeCards" :key="column.side" :column="column"
                    :paired="!!second.label" :choosing="choosing" :shared-zone="sharedZone"
                    @rename="labels.rename(column.side, $event)" @show-place="emit('show-place', column.side)"
                    @choose="emit('choose', column.side, $event)" />
            </div>
            <slot />
            <div v-if="second.label" class="pa-comparison__relation" role="status">
                <template v-if="relation.zones">
                    <span>Между точками {{ comparisonDistanceLabel(relation.zones.distance_m) }} по прямой</span>
                    <span>{{ overlap }}</span>
                </template>
                <span v-else-if="relation.phase === 'loading'">Считаем пересечение…</span>
                <template v-else-if="relation.phase === 'error'">
                    <span>Пересечение недоступно</span>
                    <button type="button" class="pa-comparison__link" @click="emit('retry-zones')">Повторить расчёт пересечения</button>
                </template>
                <span v-else-if="resultColumns.some(column => column.summary?.poi.loading || column.summary?.satellite.loading)">Уточняем границы зон…</span>
                <span v-else-if="retrySections.has('poi')">Нет границ зон. Повторите загрузку в разделе «Что рядом».</span>
                <span v-else-if="relation.samePlace">Выбрана одна и та же точка</span>
            </div>
        </div>
        <details v-if="second.label" name="pa-comparison-controls" class="pa-comparison__section-order">
            <summary class="pa-outline">Порядок разделов <ChevronDown :size="14" aria-hidden="true" /></summary>
            <ol>
                <li v-for="(block, index) in blocks" :key="block.key">
                    <span>{{ block.label }}</span>
                    <UiIconButton class="pa-outline" :icon="ArrowUp" :label="`Поднять раздел «${block.label}»`"
                        :aria-disabled="index === 0" @click="moveBlockWithButton(index, -1, $event)" />
                    <UiIconButton class="pa-outline" :icon="ArrowDown" :label="`Опустить раздел «${block.label}»`"
                        :aria-disabled="index === blocks.length - 1" @click="moveBlockWithButton(index, 1, $event)" />
                </li>
            </ol>
        </details>
        <component :is="second.label ? 'div' : 'details'" :class="{ 'pa-comparison__first-summary': !second.label }">
        <summary v-if="!second.label" class="pa-outline">Результаты места А <ChevronDown :size="14" aria-hidden="true" /></summary>
        <DragDropProvider @drag-end="reorderBlocks">
        <div class="pa-comparison__blocks">
            <PlaceComparisonSortable v-for="(block, index) in blocks" :key="block.key" :id="block.key" :index="index"
                as="section" class="pa-comparison__block" :disabled="!second.label" :label="`Перетащить блок «${block.label}»`">
                <h3>
                    <button :id="`pa-compare-${block.key}-toggle`" class="pa-comparison__block-toggle" type="button"
                        :aria-label="block.label" :aria-describedby="retrySections.has(block.key) ? `pa-compare-${block.key}-problem` : undefined"
                        :aria-expanded="openBlocks.has(block.key)" :aria-controls="`pa-compare-${block.key}`" @click="emit('toggle-block', block.key)">
                        <component :is="block.icon" :size="18" aria-hidden="true" />
                        <span class="pa-comparison__block-label">
                            <strong>{{ block.label }}</strong>
                            <span v-if="retrySections.has(block.key)" :id="`pa-compare-${block.key}-problem`" class="pa-problem-tag">Нужен повтор</span>
                        </span>
                        <ChevronDown :size="16" class="pa-comparison__chevron" aria-hidden="true" />
                    </button>
                </h3>
                <AnalysisHelp name="pa-comparison-controls" class="pa-comparison__menu pa-comparison__menu--end pa-comparison__help pa-comparison__block-help" :topic="block.label">
                    <div class="pa-comparison__options" role="region" :aria-label="`Справка · ${block.label}`">{{ block.help }}</div>
                </AnalysisHelp>
                <div v-show="openBlocks.has(block.key)" :id="`pa-compare-${block.key}`" class="pa-comparison__block-body"
                    role="region" :aria-labelledby="`pa-compare-${block.key}-toggle`">
                    <div class="pa-comparison__map-action">
                        <button class="pa-outline pa-comparison__show-map" type="button"
                            :aria-label="`Показать на карте · ${block.label}`" @click="emit('show-map', block.key)">
                            <MapPin :size="15" aria-hidden="true" /> Показать на карте
                        </button>
                        <span v-if="mapLayer === block.key" class="pa-comparison__note">Слой выбран</span>
                    </div>
                    <ComparisonPoi v-if="block.key === 'poi'" :columns="resultColumns" :equal-radius="equalRadius" :category="category"
                        @category="emit('category', $event)" @retry="emit('retry', $event, 'poi')" />
                    <template v-else-if="block.key === 'air'">
                        <ComparisonAir :columns="resultColumns" :first="first.summary.air" :second="second.summary?.air"
                            @retry="emit('retry', $event, 'air')" />
                        <slot v-if="second.label" name="wind" />
                    </template>
                    <ComparisonVegetation v-else :columns="resultColumns" :first="first.summary" :second="second.summary"
                        :equal-radius="equalRadius" :date="dateA" :can-choose-date="!choosing && canEditA && canEditDateA"
                        @date="emit('date', $event)" @retry="emit('retry', $event, 'satellite')" />
                </div>
            </PlaceComparisonSortable>
        </div>
        </DragDropProvider>
        </component>
    </section>
</template>
