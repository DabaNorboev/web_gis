<script setup lang="ts">
import { Copy, Layers, MapPin, Satellite, Search, Wind } from '@lucide/vue'

defineProps<{ drafting: boolean; vegetation: boolean; comparison: boolean }>()
const emit = defineEmits<{ search: []; pick: [] }>()
</script>

<template>
    <section class="pa-panel__scroll pa-start" aria-labelledby="pa-selection-title">
        <header class="pa-result-heading pa-start__heading">
            <h1 id="pa-selection-title">Анализ территории</h1>
            <p class="pa-card__status">Красноярск</p>
        </header>
        <p class="pa-start__intro">{{ drafting ? 'Укажите или подтвердите точку на карте.' : 'Выберите адрес или точку на карте.' }}</p>
        <template v-if="!drafting">
            <div class="pa-start__actions">
                <button class="pa-primary" type="button" @click="emit('search')">
                    <Search :size="16" aria-hidden="true" /> Найти адрес
                </button>
                <button class="pa-outline" type="button" @click="emit('pick')">
                    <MapPin :size="16" aria-hidden="true" /> Выбрать точку
                </button>
            </div>
            <slot />
            <ul class="pa-start__features" role="list" aria-label="Что покажет анализ">
                <li class="pa-card pa-card--analysis">
                    <span class="pa-card__glyph"><Layers :size="20" aria-hidden="true" /></span>
                    <div><strong>Что рядом</strong><small>Магазины, остановки, аптеки и парки</small></div>
                </li>
                <li v-if="vegetation" class="pa-card pa-card--analysis">
                    <span class="pa-card__glyph pa-card__glyph--sat"><Satellite :size="20" aria-hidden="true" /></span>
                    <div><strong>Растительность</strong><small>Спутниковые снимки и NDVI</small></div>
                </li>
                <li class="pa-card pa-card--analysis">
                    <span class="pa-card__glyph pa-card__glyph--air"><Wind :size="20" aria-hidden="true" /></span>
                    <div><strong>Воздух</strong><small>Наблюдения на станциях</small></div>
                </li>
                <li v-if="comparison" class="pa-card pa-card--analysis">
                    <span class="pa-card__glyph"><Copy :size="20" aria-hidden="true" /></span>
                    <div><strong>Сравнение мест</strong><small>Два места на одной карте</small></div>
                </li>
            </ul>
        </template>
    </section>
</template>
