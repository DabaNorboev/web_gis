<script setup lang="ts">
defineProps<{ previous: string; loading: boolean; failed: boolean; disabled: boolean; radius: number; compact?: boolean }>()
const emit = defineEmits<{ reload: [] }>()
</script>

<template>
    <div class="pa-satellite-recalculate">
        <p v-if="previous" class="pa-satellite-previous">{{ previous }}</p>
        <p v-if="!compact && loading" role="status">Пересчитываем спутниковые данные…</p>
        <p v-else-if="failed" :class="{ 'pa-note': compact }" :role="compact ? undefined : 'status'">Не удалось пересчитать спутниковые данные.</p>
        <button class="pa-outline" type="button" :disabled="disabled || loading"
            @click="emit('reload')">Пересчитать для {{ radius }} м</button>
    </div>
</template>
