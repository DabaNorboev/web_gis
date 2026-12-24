<script setup lang="ts">
import { SlidersHorizontal, X } from '@lucide/vue'
import UiIconButton from '@/components/ui/UiIconButton.vue'
import { computed, ref } from 'vue'
import { poiGroups, type PoiCategory, type PoiPreset } from '@/place-analysis'
import PoiCategoryCheckbox from './PoiCategoryCheckbox.vue'

const props = defineProps<{
    enabled: readonly PoiCategory[]
    available: readonly PoiCategory[]
    availability?: Partial<Record<PoiCategory, { status: string; message: string }>>
}>()
function reason(key: PoiCategory) {
    if (!props.available.includes(key)) return 'Нет источника'
    const state = props.availability?.[key]
    if (state?.status === 'ERROR') return 'Ошибка загрузки'
    if (state?.status === 'UNAVAILABLE') return 'Нет активного набора'
    return null
}
const ready = computed(() => props.available.filter(key => !reason(key)))
const open = defineModel<boolean>('open', { required: true })
const emit = defineEmits<{ toggle: [PoiCategory]; preset: [PoiPreset] }>()
const trigger = ref<HTMLButtonElement | null>(null)

function close() {
    open.value = false
    trigger.value?.focus()
}
</script>

<template>
    <div class="pa-poi-filter-bar">
        <slot />
        <button ref="trigger" class="pa-poi-settings" title="Выбрать категории" aria-label="Выбрать категории" type="button" :aria-expanded="open"
            aria-controls="pa-poi-category-settings" @click="open = !open" @keydown.esc="open && close()">
            <SlidersHorizontal :size="17" aria-hidden="true" />
            <span>{{ enabled.filter(key => ready.includes(key)).length }} из {{ ready.length }}</span>
        </button>
    </div>
    <div v-show="open" id="pa-poi-category-settings" class="pa-poi-category-settings" role="group"
        aria-label="Показывать категории POI" @keydown.esc.stop="close">
        <div class="pa-poi-presets">
            <button type="button" class="pa-outline" @click="emit('preset', 'all')">Все</button>
            <button type="button" class="pa-outline" @click="emit('preset', 'none')">Снять выбор</button>
            <button type="button" class="pa-outline" @click="emit('preset', 'defaults')">По умолчанию</button>
            <UiIconButton class="pa-poi-close" label="Закрыть выбор категорий" :icon="X" :size="17" @click="close" />
        </div>
        <fieldset v-for="group in poiGroups" :key="group.label">
            <legend>{{ group.label }}</legend>
            <PoiCategoryCheckbox v-for="key in group.categories" :key="key" class="pa-poi-category"
                :category="key" :size="15" :checked="enabled.includes(key)" :disabled="!!reason(key)" @toggle="emit('toggle', $event)">
                <small v-if="reason(key)">{{ reason(key) }}</small>
            </PoiCategoryCheckbox>
        </fieldset>
    </div>
</template>
