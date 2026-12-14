<script setup lang="ts">
defineProps<{
    replacingSelection: boolean
    geometryStale: boolean
    mapRadius: number
    loading: boolean
    cancelled: boolean
    canResume: boolean
}>()
const emit = defineEmits<{ cancel: []; resume: [] }>()
</script>

<template>
    <div v-if="replacingSelection || geometryStale || loading || cancelled" class="pa-selection-context">
        <p v-if="replacingSelection" class="pa-radius-note" role="status">Предыдущее место</p>
        <p v-else-if="geometryStale" class="pa-radius-note" role="status">На карте прежний контур · {{ mapRadius }} м</p>
        <p v-if="loading || cancelled" class="pa-analysis-load-status" role="status">
            {{ loading ? 'Загрузка анализа…' : 'Загрузка отменена' }}
        </p>
        <button v-if="loading || cancelled" class="pa-analysis-load-action"
            :class="loading ? 'pa-outline' : 'pa-primary'" type="button"
            :disabled="!loading && !canResume"
            @click="loading ? emit('cancel') : emit('resume')">
            {{ loading ? 'Отменить загрузку' : 'Загрузить анализ' }}
        </button>
    </div>
</template>
