<script setup lang="ts">
import { ArrowRight, Copy, Leaf, MapPin, Search, Store, Wind } from '@lucide/vue'

defineProps<{ drafting: boolean; checking: boolean; vegetation: boolean; comparison: boolean }>()
defineEmits<{ search: []; point: []; example: [] }>()
</script>

<template>
    <section class="pa-panel__scroll pa-start" aria-labelledby="pa-selection-title">
        <header class="pa-result-heading pa-start__heading">
            <h1 id="pa-selection-title">Анализ территории</h1>
            <p class="pa-card__status">Красноярск</p>
        </header>
        <p v-if="drafting" class="pa-start__intro">Укажите или подтвердите точку на карте.</p>
        <slot v-else>
            <p class="pa-start__intro">Выберите адрес или точку на карте. Узнайте, что находится в радиусе от 200 м до 1 км.</p>
            <div class="pa-start__actions">
                <button class="pa-primary" type="button" @click="$emit('search')"><Search :size="16" aria-hidden="true" />Найти адрес</button>
                <button class="pa-outline" type="button" @click="$emit('point')"><MapPin :size="16" aria-hidden="true" />Выбрать точку</button>
            </div>
            <ul class="pa-start__sections" aria-label="Разделы анализа">
                <li><span class="pa-card__glyph"><Store :size="18" aria-hidden="true" /></span>
                    <div><strong>Что рядом</strong><small>Магазины, остановки, парки и другие объекты</small></div></li>
                <li v-if="vegetation"><span class="pa-card__glyph pa-card__glyph--sat"><Leaf :size="18" aria-hidden="true" /></span>
                    <div><strong>Растительность</strong><small>Спутниковые снимки и сравнение NDVI по датам</small></div></li>
                <li><span class="pa-card__glyph pa-card__glyph--air"><Wind :size="18" aria-hidden="true" /></span>
                    <div><strong>Воздух</strong><small>Измерения и история наблюдений на станциях</small></div></li>
                <li v-if="comparison"><span class="pa-card__glyph"><Copy :size="18" aria-hidden="true" /></span>
                    <div><strong>Сравнение мест</strong><small>Два места на одной карте</small></div></li>
            </ul>
            <button type="button" class="pa-outline pa-start__example" :disabled="checking" @click="$emit('example')">
                <span>Посмотреть пример<small>Точка в центре Красноярска</small></span>
                <ArrowRight :size="18" aria-hidden="true" />
            </button>
        </slot>
    </section>
</template>
