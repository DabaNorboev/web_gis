<script setup lang="ts">
import { TriangleAlert } from '@lucide/vue'
defineProps<{ action?: string }>()
const emit = defineEmits<{ action: [] }>()
</script>

<template>
    <p class="pa-map-alert" role="alert">
        <TriangleAlert :size="16" aria-hidden="true" />
        <span><slot /></span>
        <button v-if="action" type="button" class="pa-outline" @click="emit('action')">{{ action }}</button>
    </p>
</template>
