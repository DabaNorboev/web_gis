<script setup lang="ts">
import { CircleHelp } from '@lucide/vue'

defineProps<{ topic?: string; caption?: boolean }>()

function close(event: KeyboardEvent) {
    const details = event.currentTarget as HTMLDetailsElement
    if (!details.open) return
    event.stopPropagation()
    details.open = false
    details.querySelector('summary')?.focus()
}
</script>

<template>
    <details @keydown.esc="close">
        <summary :aria-label="topic ? `Как это работает · ${topic}` : 'Как это работает'" title="Как это работает">
            <CircleHelp :size="18" aria-hidden="true" />
            <template v-if="caption">Как это работает</template>
        </summary>
        <slot />
    </details>
</template>
