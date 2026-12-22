<script setup lang="ts">
import { computed } from 'vue'
import { diningSummary } from '@/utils/dining'
import { differentFoodSources } from '@/place-analysis'
import type { ComparisonResultColumn } from './comparisonColumn'

const props = defineProps<{ columns: readonly ComparisonResultColumn[]; equalRadius: boolean }>()
const sides = computed(() => props.columns.map(column => {
    const poi = column.summary?.poi
    const data = poi?.dining?.data
    return { letter: column.letter, poi, data, stats: data && diningSummary(data.places) }
}))
</script>

<template>
    <details v-if="sides.some(s => s.poi?.dining)" class="pa-dining">
        <summary>Общепит и цены</summary>
        <div class="pa-dining__body">
            <div v-for="{ letter, poi, data, stats } in sides" :key="letter">
                <strong>Место {{ letter }}</strong>
                <template v-if="data && stats">
                    · ИАР · найдено {{ data.places.length }}
                    <div v-if="stats.median !== null">
                        Медиана чека {{ stats.median }} ₽
                        <span v-if="stats.min !== stats.max"> · от {{ stats.min }} до {{ stats.max }} ₽</span>
                        <div>Типов {{ stats.kinds.length }} · кухонь {{ stats.cuisines.length }}</div>
                    </div>
                    <div v-if="data.coverage !== 'COVERED'">Покрытие круга не подтверждено</div>
                </template>
                <span v-else-if="poi?.loading"> · загружаем</span>
                <template v-else>
                    <span v-if="poi?.dining?.status === 'ERROR'"> · ошибка загрузки цен</span>
                    <span v-if="poi?.foodSource === 'OSM'"> · OpenStreetMap · {{ poi.counts.food == null ? 'количество неизвестно' : 'найдено ' + poi.counts.food }} · без цен</span>
                    <span v-else-if="poi?.dining?.status !== 'ERROR'"> · нет данных</span>
                </template>
            </div>
            <strong v-if="!equalRadius">Радиусы различаются.</strong>
            <strong v-if="differentFoodSources(sides[0]?.poi, sides[1]?.poi)">
                Источники или выпуски различаются. Сравнение некорректно. На карте выберите одно место.
            </strong>
            <small v-if="sides.some(s => s.data)">ИАР М. Золотухиной · © OpenStreetMap contributors · дополнено по 2ГИС. Полнота и дата цен неизвестны.</small>
        </div>
    </details>
</template>
