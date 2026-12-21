<script setup lang="ts">
import { computed, ref } from 'vue'
import { ChevronDown, ChevronUp, CircleDashed, MapPin, RadioTower, Satellite } from '@lucide/vue'
import UiIconButton from '@/components/ui/UiIconButton.vue'
import type { AnalysisLayer } from '@/place-analysis'

const props = defineProps<{
    order: readonly AnalysisLayer[]
    checked: Record<AnalysisLayer, boolean>
    manual: Partial<Record<AnalysisLayer, boolean>>
    partialObjects: boolean
    satelliteLabel: string
    radius: number
}>()
const emit = defineEmits<{ toggle: [AnalysisLayer, boolean | null]; move: [number, -1 | 1] }>()
const mapCategoriesOpen = ref(true)
const layerOrderOpen = ref(false)
const layerIcons = { objects: MapPin, satellite: Satellite, stations: RadioTower, radius: CircleDashed }
function modeAction(key: AnalysisLayer) {
    return props.manual[key] === undefined ? 'Закрепить' : 'По вкладке'
}
const labels = computed(() => ({
    objects: 'Объекты рядом',
    stations: 'Станции воздуха',
    satellite: props.satelliteLabel,
    radius: `Радиус анализа (${props.radius} м)`,
}))
</script>

<template>
    <div v-for="(key, index) in order" :key="key" class="pa-layer-item" :data-layer-key="key">
        <label class="pa-layer-row">
            <input type="checkbox" :checked="checked[key]" :indeterminate.prop="key === 'objects' && partialObjects"
                @change="emit('toggle', key, ($event.target as HTMLInputElement).checked)">
            <component :is="layerIcons[key]" class="pa-layer-icon" :size="15" aria-hidden="true" />
            <span>{{ labels[key] }}</span>
        </label>
        <button v-if="key !== 'radius'" type="button" class="pa-layer-order-toggle"
            :aria-label="`${modeAction(key)} — ${labels[key]}`"
            :title="manual[key] === undefined ? 'Сохранить текущую видимость на всех вкладках' : 'Вернуть автоматическую видимость по вкладке'"
            @click="emit('toggle', key, manual[key] === undefined ? checked[key] : null)">
            {{ modeAction(key) }}
        </button>
        <UiIconButton v-if="key === 'objects'" class="pa-map-categories-toggle"
            :icon="ChevronDown" :size="15"
            :aria-expanded="mapCategoriesOpen" aria-controls="pa-map-categories"
            label="Категории объектов на карте" @click="mapCategoriesOpen = !mapCategoriesOpen" />
        <div v-show="layerOrderOpen" class="pa-layer-order" role="group" :aria-label="`Порядок слоя «${labels[key]}»`">
            <UiIconButton class="pa-layer-move" :icon="ChevronUp" :size="13"
                :label="`Поднять слой «${labels[key]}»`" :disabled="index === 0" @click="emit('move', index, -1)" />
            <UiIconButton class="pa-layer-move" :icon="ChevronDown" :size="13"
                :label="`Опустить слой «${labels[key]}»`" :disabled="index === order.length - 1"
                @click="emit('move', index, 1)" />
        </div>
        <div v-if="key === 'objects'" v-show="mapCategoriesOpen" id="pa-map-categories"
            class="pa-map-categories" role="group" aria-label="Объекты на карте">
            <slot name="categories" />
        </div>
        <slot v-if="key === 'satellite'" name="satellite" />
    </div>
    <slot />
    <button v-if="order.length > 1" class="pa-layer-order-toggle" type="button" :aria-pressed="layerOrderOpen"
        @click="layerOrderOpen = !layerOrderOpen">Порядок слоёв</button>
</template>
