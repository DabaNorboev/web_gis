<script setup lang="ts">
import { useTemplateRef } from 'vue'
import type { AirSnapshotState } from '@/composables/useAirSnapshotRequest'
import { observationHour } from '@/utils/observationDate'

defineProps<{
    airHour: string | null
    chartOnly: boolean
    explicitHour: string | null
    defaultAirHour: string | null | undefined
    hourPhase: AirSnapshotState<unknown>['phase']
}>()
const emit = defineEmits<{ 'clear-air-hour': []; 'retry-hour': [] }>()
const hourSummary = useTemplateRef<HTMLElement>('hourSummary')

function changeHour(action: 'clear-air-hour' | 'retry-hour') {
    hourSummary.value?.focus({ preventScroll: true })
    if (action === 'clear-air-hour') emit('clear-air-hour')
    else emit('retry-hour')
}
</script>

<template>
    <section ref="hourSummary" tabindex="-1" class="pa-air-hour-panel"
        :aria-label="explicitHour ? 'Выбранный час PM2,5' : 'Показания станций'">
        <p><strong>{{ chartOnly ? 'Этот час доступен только на графике'
            : explicitHour && explicitHour !== defaultAirHour ? 'Архив PM2,5 на карте' : 'PM2,5 на карте' }}</strong><template v-if="airHour">
            · <time :datetime="airHour.replace(' ', 'T')">{{ observationHour(airHour) }}</time>
        </template></p>
        <p v-if="airHour && !chartOnly">Время источника, часовой пояс не подтверждён. Актуальность неизвестна.</p>
        <div v-if="!chartOnly" role="status">
            <span v-if="!airHour">{{ defaultAirHour === null ? 'В выпуске нет числовых наблюдений.' : 'Общий час не указан.' }}</span>
            <span v-else-if="hourPhase === 'loading'">Загрузка значений за час…</span>
            <span v-else-if="hourPhase === 'snapshot-changed'">Выпуск изменился. Нажмите «Обновить» у списка станций.</span>
            <span v-else-if="hourPhase === 'error'">Не удалось загрузить значения за час.</span>
        </div>
        <div v-if="chartOnly || explicitHour || hourPhase === 'error'" class="pa-air-hour-panel__actions">
            <button v-if="explicitHour || chartOnly" class="pa-outline" type="button" @click="changeHour('clear-air-hour')">
                {{ defaultAirHour ? 'Вернуться к последнему часу' : 'Снять выбор часа' }}
            </button>
            <button v-if="!chartOnly && airHour && hourPhase === 'error'" class="pa-outline" type="button"
                @click="changeHour('retry-hour')">Повторить</button>
        </div>
    </section>
</template>
