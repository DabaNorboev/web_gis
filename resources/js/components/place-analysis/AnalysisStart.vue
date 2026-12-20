<script setup lang="ts">
import { Leaf, MapPin, Search, Store, Wind } from '@lucide/vue'

defineProps<{ drafting: boolean }>()
defineEmits<{ search: []; point: [] }>()
</script>

<template>
    <section class="pa-panel__scroll pa-start" aria-labelledby="pa-selection-title">
        <header class="pa-result-heading pa-start__heading">
            <h1 id="pa-selection-title">Анализ территории</h1>
            <p class="pa-card__status">Красноярск</p>
        </header>
        <p v-if="drafting" class="pa-start__intro">Укажите или подтвердите точку на карте.</p>
        <template v-else>
            <p class="pa-start__intro">Выберите адрес или точку на карте. Узнайте, что находится в радиусе от 200 м до 1 км.</p>
            <div class="pa-start__actions">
                <button class="pa-primary" type="button" @click="$emit('search')"><Search :size="16" aria-hidden="true" />Найти адрес</button>
                <button class="pa-outline" type="button" @click="$emit('point')"><MapPin :size="16" aria-hidden="true" />Выбрать точку</button>
            </div>
            <ul class="pa-start__sections" aria-label="Разделы анализа">
                <li><span class="pa-card__glyph"><Store :size="18" aria-hidden="true" /></span>
                    <div><strong>Объекты</strong><small>Продукты, аптеки, остановки, парки и скверы</small></div></li>
                <li><span class="pa-card__glyph pa-card__glyph--sat"><Leaf :size="18" aria-hidden="true" /></span>
                    <div><strong>Спутник</strong><small>Снимок и индекс растительности NDVI</small></div></li>
                <li><span class="pa-card__glyph pa-card__glyph--air"><Wind :size="18" aria-hidden="true" /></span>
                    <div><strong>Воздух</strong><small>Измерения и история наблюдений на станциях</small></div></li>
            </ul>
        </template>
    </section>
</template>
