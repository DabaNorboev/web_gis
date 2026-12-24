<script setup lang="ts">
import { computed, ref } from 'vue'
import { ChevronDown, ChevronUp, CircleDashed, MapPin, RadioTower, Leaf, ArrowUpDown } from '@lucide/vue'
import UiIconButton from '@/components/ui/UiIconButton.vue'
import type { AnalysisLayer } from '@/place-analysis'
import type { AnalysisBlockKey } from '@/types/placeAnalysis'

const props = defineProps<{
    order: readonly AnalysisLayer[]
    checked: Record<AnalysisLayer, boolean>
    partialObjects: boolean
    objectCount: string
    comparing: boolean
    satelliteLabel: string
    ndvi: boolean
    radius: number
}>()
const comparisonLayer = defineModel<AnalysisBlockKey | null>('comparisonLayer', { required: true })
const emit = defineEmits<{ toggle: [AnalysisLayer, boolean]; move: [number, -1 | 1] }>()
const expanded = ref<'objects' | 'buildings' | null>(null)
function toggleGroup(key: 'objects' | 'buildings') {
    expanded.value = expanded.value === key ? null : key
}
const categoriesAvailable = computed(() => !props.comparing || comparisonLayer.value === 'poi')
const layerOrderOpen = ref(false)
const ordering = computed(() => layerOrderOpen.value && !props.comparing && props.order.length > 1)
const sections = computed(() => {
    const keys = (...allowed: AnalysisLayer[]) => allowed.filter(key => props.order.includes(key))
    if (ordering.value) return [{ id: 'order', name: 'Порядок сверху вниз', keys: props.order }]
    return [
        { id: 'objects', name: 'Объекты', keys: keys('objects') },
        { id: 'environment', name: 'Окружающая среда', keys: keys('stations', 'satellite') },
        { id: 'area', name: 'Территория', keys: keys('radius') },
    ]
})
const comparisonLayerBlocks = { objects: 'poi', stations: 'air', satellite: 'satellite' } as const
const layerIcons = { objects: MapPin, satellite: Leaf, stations: RadioTower, radius: CircleDashed }
const labels = computed(() => ({
    objects: 'Объекты рядом',
    stations: 'Станции воздуха',
    satellite: props.satelliteLabel,
    radius: `Радиус анализа (${props.radius} м)`,
}))
</script>

<template>
    <header class="pa-layers-title">
        <h2>Слои карты</h2>
        <UiIconButton v-if="!comparing && order.length > 1" class="pa-layer-sort" :icon="ArrowUpDown"
            label="Порядок слоёв" title="Порядок слоёв" :aria-pressed="layerOrderOpen"
            @click="layerOrderOpen = !layerOrderOpen" />
    </header>
    <label v-if="comparing" class="pa-layer-row">
        <input type="radio" name="comparison-map-layer" :checked="comparisonLayer === null" @change="comparisonLayer = null">
        <CircleDashed :size="15" class="pa-layer-icon" aria-hidden="true" />
        <span>Только зоны анализа</span>
    </label>
    <template v-for="section in sections" :key="section.id">
        <h3 v-if="section.keys.length || section.id === 'area' || (section.id === 'objects' && !comparing)
            || (section.id === 'environment' && $slots.wind)" class="pa-layer-heading">{{ section.name }}</h3>
        <slot v-if="section.id === 'area'" name="boundary" />
        <template v-for="(key, index) in section.keys" :key="key">
            <div class="pa-layer-item" :data-layer-key="key">
                <button v-if="key === 'objects' && categoriesAvailable" type="button" class="pa-layer-row pa-map-categories-toggle"
                    :aria-expanded="expanded === 'objects'" aria-controls="pa-map-categories"
                    aria-label="Категории объектов на карте" @click="toggleGroup('objects')">
                    <MapPin class="pa-layer-icon" :size="18" aria-hidden="true" />
                    <span>Объекты рядом</span>
                    <small class="pa-layer-count">{{ objectCount }}</small>
                    <ChevronDown :size="16" aria-hidden="true" />
                </button>
                <label class="pa-layer-row">
                    <input v-if="comparing && key !== 'radius'" type="radio" name="comparison-map-layer" :aria-label="labels[key]"
                        :checked="comparisonLayer === comparisonLayerBlocks[key]" @change="comparisonLayer = comparisonLayerBlocks[key]">
                    <input v-else type="checkbox" :aria-label="labels[key]" :checked="checked[key]" :indeterminate.prop="key === 'objects' && partialObjects"
                        @change="emit('toggle', key, ($event.target as HTMLInputElement).checked)">
                    <template v-if="key !== 'objects' || !categoriesAvailable">
                        <component :is="layerIcons[key]" class="pa-layer-icon" :size="18" aria-hidden="true" />
                        <span v-if="key === 'satellite' && !comparing && ndvi" :title="labels[key]">Растительность</span>
                        <span v-else-if="key === 'radius'">Радиус · {{ radius }} м</span>
                        <span v-else>{{ labels[key] }}</span>
                    </template>
                </label>
                <div v-show="ordering" class="pa-layer-order" role="group" :aria-label="`Порядок слоя «${labels[key]}»`">
                    <UiIconButton class="pa-layer-move" :icon="ChevronUp" :size="13"
                        :label="`Поднять слой «${labels[key]}»`" :disabled="index === 0" @click="emit('move', index, -1)" />
                    <UiIconButton class="pa-layer-move" :icon="ChevronDown" :size="13"
                        :label="`Опустить слой «${labels[key]}»`" :disabled="index === order.length - 1"
                        @click="emit('move', index, 1)" />
                </div>
                <div v-if="key === 'objects' && categoriesAvailable" v-show="expanded === 'objects'" id="pa-map-categories"
                    class="pa-map-categories" role="group" aria-label="Объекты на карте">
                    <slot name="categories" />
                </div>
                <slot v-if="key === 'satellite'" name="satellite" />
            </div>
        </template>
        <slot v-if="!comparing && (ordering || section.id === 'objects')" name="buildings"
            :expanded="expanded === 'buildings'" :toggle="() => toggleGroup('buildings')" />
        <slot v-if="ordering || section.id === 'environment'" name="wind" />
        <slot v-if="ordering" name="boundary" />
    </template>
</template>
