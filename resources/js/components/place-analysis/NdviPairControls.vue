<script setup lang="ts">
import type { useNdviComparison } from '@/composables/useNdviComparison'
import { formatCircleFraction } from '@/utils/satellite'

const props = defineProps<{ comparison: ReturnType<typeof useNdviComparison> }>()
function setThreshold(event: Event, field: 'epsilon' | 'threshold') {
    const input = event.target as HTMLInputElement
    if (input.checkValidity()) props.comparison[field] = input.valueAsNumber
    else input.value = String(props.comparison[field])
}
</script>

<template>
    <label class="pa-field pa-sat-field">
        <span class="pa-sat-field__label">Режим сравнения</span>
        <select v-model="comparison.mode" class="pa-select">
            <option value="swipe">Шторка</option>
            <option value="changes">Изменения Б − А</option>
            <option value="zones">Зоны NDVI</option>
        </select>
    </label>
    <template v-if="comparison.active">
        <label v-if="comparison.mode === 'changes'" class="pa-field pa-sat-field">
            <span class="pa-sat-field__label">Порог чувствительности ε</span>
            <input type="number" min="0" step="any" required class="pa-select" :value="comparison.epsilon"
                @change="setThreshold($event, 'epsilon')">
        </label>
        <label v-else class="pa-field pa-sat-field">
            <span class="pa-sat-field__label">Порог T для NDVI ≥ T</span>
            <input type="number" min="-1" max="1" step="any" required class="pa-select" :value="comparison.threshold"
                @change="setThreshold($event, 'threshold')">
        </label>
        <p>{{ comparison.mode === 'changes' ? 'Превышение порога не доказывает статистическую значимость. Узкие полосы вдоль границ объектов могут возникать из-за смещения снимков на один пиксель (10 м).'
            : 'Площадь выше порога не подтверждает площадь растительности.' }}</p>
        <p v-if="comparison.pending" role="status">Сравниваем пиксели…</p>
        <template v-else-if="comparison.error">
            <p role="status">{{ comparison.error }}</p>
            <button type="button" class="pa-outline" @click="comparison.retry()">Повторить сравнение</button>
        </template>
        <template v-else-if="comparison.groups.length">
            <p>Доли от общей пригодной части круга. Нажмите на группу, чтобы скрыть или показать её на карте.</p>
            <button v-for="(group, index) in comparison.groups" :key="group.label" class="pa-outline pa-ndvi-class"
                type="button" :aria-pressed="group.visible" @click="comparison.toggle(index)">
                <span :style="{ backgroundColor: group.color }" aria-hidden="true"></span>
                {{ group.label }} · {{ group.area_m2?.toLocaleString('ru-RU') }} м² · {{ group.fraction === null ? '—' : formatCircleFraction(group.fraction) }}
            </button>
        </template>
    </template>
</template>
