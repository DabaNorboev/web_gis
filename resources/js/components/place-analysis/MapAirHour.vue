<script setup lang="ts">
import { X } from '@lucide/vue'
import UiIconButton from '@/components/ui/UiIconButton.vue'
import type { AirSnapshotState } from '@/composables/useAirSnapshotRequest'
import { airHourLabel } from '@/utils/airObservation'

defineProps<{
    compact: boolean
    explicitHour: string | null
    selectedHour: string | null
    defaultHour: string | null
    phase: AirSnapshotState<unknown>['phase']
}>()
const emit = defineEmits<{ clear: []; retry: [] }>()
</script>

<template>
    <section class="pa-air-map-hour"
        :class="{ 'pa-air-map-hour--overview': compact && !explicitHour }"
        :aria-label="explicitHour ? 'Выбранный час PM2,5' : 'Последний час PM2,5'">
        <div class="pa-air-map-hour__heading">
            <div>
                <strong>PM2,5, мкг/м³</strong>
                <time v-if="selectedHour" :datetime="selectedHour.replace(' ', 'T')">{{ airHourLabel(selectedHour) }}</time>
            </div>
            <UiIconButton v-if="explicitHour" class="pa-icon-button" :icon="X" :size="15"
                :label="defaultHour ? 'Вернуться к последнему часу' : 'Снять выбор часа'" @click="emit('clear')" />
        </div>
        <div role="status">
            <span v-if="!selectedHour">В выпуске нет числовых наблюдений.</span>
            <span v-else-if="phase === 'loading'">Загрузка значений за час…</span>
            <span v-else-if="phase === 'snapshot-changed'">Выпуск изменился. Нажмите «Обновить» у списка станций.</span>
            <span v-else-if="phase === 'error'">Не удалось загрузить значения за час.</span>
        </div>
        <button v-if="selectedHour && phase === 'error'" class="pa-outline" type="button" @click="emit('retry')">Повторить</button>
    </section>
</template>
