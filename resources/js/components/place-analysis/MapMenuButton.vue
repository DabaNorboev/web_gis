<script setup lang="ts">
import { useTemplateRef, type Component } from 'vue'
import { ChevronDown } from '@lucide/vue'

defineProps<{ label: string; icon: Component; expanded: boolean; controls: string }>()
const button = useTemplateRef<HTMLButtonElement>('button')
defineExpose({ focus: () => button.value?.focus() })
</script>

<template>
    <button ref="button" class="pa-map-menu-toggle" type="button" :aria-label="label" :title="label"
        :aria-expanded="expanded" :aria-controls="controls">
        <component :is="icon" :size="16" aria-hidden="true" />
        <span>{{ label }}</span>
        <ChevronDown :size="14" aria-hidden="true" />
    </button>
</template>
