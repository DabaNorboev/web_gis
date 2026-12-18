<script setup lang="ts">
import { useTemplateRef } from 'vue'
import { useSortable } from '@dnd-kit/vue/sortable'
import { GripVertical } from '@lucide/vue'

const props = defineProps<{ id: string; index: number; label: string; as: 'div' | 'section'; disabled?: boolean }>()
const element = useTemplateRef<HTMLElement>('element')
const handle = useTemplateRef<HTMLButtonElement>('handle')
const { isDragging } = useSortable({
    id: () => props.id, index: () => props.index, disabled: () => !!props.disabled,
    element: () => props.disabled ? null : element.value, handle,
})
</script>

<template>
    <component :is="as" ref="element" class="pa-comparison__sortable" :class="{ 'is-dragging': isDragging }">
        <button v-if="!disabled" ref="handle" type="button" class="pa-comparison__grip" :aria-label="label" :title="label">
            <GripVertical :size="16" aria-hidden="true" />
        </button>
        <slot />
    </component>
</template>
