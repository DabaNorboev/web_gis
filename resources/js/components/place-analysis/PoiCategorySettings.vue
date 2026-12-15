<script setup lang="ts">
import { ChevronDown } from '@lucide/vue'
import { ref } from 'vue'
import { categoryOrder, plannedPoiCategories, type PoiCategory } from '@/place-analysis'
import PoiCategoryCheckbox from './PoiCategoryCheckbox.vue'

defineProps<{ enabled: readonly PoiCategory[]; available: readonly PoiCategory[] }>()
const open = defineModel<boolean>('open', { required: true })
const emit = defineEmits<{ toggle: [PoiCategory] }>()
const trigger = ref<HTMLButtonElement | null>(null)

function close() {
    open.value = false
    trigger.value?.focus()
}
</script>

<template>
    <div class="pa-poi-filter-bar">
        <slot />
        <button ref="trigger" class="pa-outline pa-poi-settings" type="button" :aria-expanded="open"
            aria-controls="pa-poi-category-settings" @click="open = !open" @keydown.esc="open && close()">
            Выбрать категории <ChevronDown :size="14" aria-hidden="true" />
        </button>
    </div>
    <div v-show="open" id="pa-poi-category-settings" class="pa-poi-category-settings" role="group"
        aria-label="Показывать категории POI" @keydown.esc.stop="close">
        <PoiCategoryCheckbox v-for="key in categoryOrder" :key="key" class="pa-poi-category"
            :category="key" :size="15" :checked="enabled.includes(key)" :disabled="!available.includes(key)" @toggle="emit('toggle', $event)">
            <small v-if="!available.includes(key)">Нет источника</small>
            <small v-else-if="key === 'park'">Парки и скверы</small>
        </PoiCategoryCheckbox>
        <p class="pa-poi-catalog-caption">Источники пока не подключены</p>
        <label v-for="label in plannedPoiCategories" :key="label" class="pa-layer-row pa-poi-category">
            <input type="checkbox" disabled>
            <span>{{ label }}</span>
        </label>
    </div>
</template>
