<script setup lang="ts">
import { computed } from 'vue'
import { categoryRingBackground } from '@/utils/categoryRing'
import { buildingCategories, type BuildingCategory, type BuildingResponse } from '@/utils/buildingMap'

const props = defineProps<{ result: BuildingResponse | null; status: string; retryable: boolean; selected: BuildingCategory[]; radius?: number }>()
const emit = defineEmits<{ retry: [] }>()
const coverageNotes = {
    PARTIAL: 'Снимок покрывает только часть области.',
    OUTSIDE: 'Область за пределами снимка.',
    UNKNOWN: 'Граница снимка неизвестна.',
}
const items = computed(() => Object.entries(buildingCategories)
    .filter(([category]) => props.selected.includes(category as BuildingCategory))
    .map(([category, meta]) => ({
        ...meta, category, count: props.result?.counts[category as BuildingCategory] ?? 0,
    })))
const selectedCount = computed(() => items.value.reduce((sum, item) => sum + item.count, 0))
const ringBackground = computed(() => categoryRingBackground(items.value))
</script>
<template>
    <section class="pa-building-stats" aria-label="Статистика по зданиям">
        <template v-if="status">
            <p role="status">{{ status }}</p>
            <button v-if="retryable" type="button" class="pa-outline" @click="emit('retry')">Повторить</button>
        </template>
        <template v-else-if="result">
            <h2>Здания {{ result.scope === 'circle' ? `в круге радиусом ${radius} м` : 'в видимой области' }}</h2>
            <p v-if="result.coverage === 'COVERED'">Всего в наборе: {{ result.total }}</p>
            <template v-else>
                <p>{{ coverageNotes[result.coverage] }} Общее число зданий неизвестно.</p>
                <p>Найдено в доступных данных: {{ result.found }}</p>
            </template>
            <p v-if="!selected.length">Выберите типы зданий в слоях карты.</p>
            <p v-else-if="result.found || result.coverage === 'COVERED'">В выбранных категориях: {{ selectedCount }}</p>
            <div v-if="selected.length && (result.found || result.coverage === 'COVERED')" class="pa-building-distribution">
                <div v-if="result.scope === 'viewport' && selectedCount" class="pa-building-ring" :style="{ background: ringBackground }" aria-hidden="true">
                    <span></span>
                </div>
                <ul>
                    <li v-for="item in items" :key="item.category">
                        <i :style="{ backgroundColor: item.color }" aria-hidden="true"></i>{{ item.label }} <strong>{{ item.count }}</strong>
                    </li>
                </ul>
            </div>
            <small>Источник: OpenStreetMap. Полнота в пределах выбранной области не подтверждена.</small>
            <small v-if="result.map_limited">На карте показана часть контуров; в списке учтены все найденные здания.</small>
        </template>
    </section>
</template>
