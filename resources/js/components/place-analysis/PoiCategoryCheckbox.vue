<script setup lang="ts">
import { categoryMeta, type PoiCategory } from '@/place-analysis'
import { categoryIcons } from './categoryIcons'

defineProps<{ category: PoiCategory; checked: boolean; disabled?: boolean; label?: string; size?: number }>()
const emit = defineEmits<{ toggle: [PoiCategory] }>()
</script>

<template>
    <label class="pa-layer-row">
        <input type="checkbox" :checked="checked" :disabled="disabled" @change="emit('toggle', category)">
        <component :is="categoryIcons[category]" :class="`pa-summary-icon--${category}`" :size="size ?? 16" aria-hidden="true" />
        <span>{{ label ?? categoryMeta[category].label }}</span>
        <slot />
    </label>
</template>
