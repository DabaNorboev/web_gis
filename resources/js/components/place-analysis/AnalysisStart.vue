<script setup lang="ts">
import { Building2, Leaf, MapPin, Wind } from '@lucide/vue'

defineProps<{ drafting: boolean }>()
</script>

<template>
    <section class="pa-panel__scroll pa-start" aria-labelledby="pa-selection-title">
        <header class="pa-result-heading pa-start__heading">
            <h1 id="pa-selection-title">Анализ территории</h1>
            <p class="pa-card__status">Красноярск</p>
        </header>
        <p v-if="drafting" class="pa-start__intro">Укажите или подтвердите точку на карте.</p>
        <slot v-else>
            <p class="pa-start__intro">Выберите адрес или точку на карте.</p>
            <ul class="pa-start-features">
                <li><MapPin aria-hidden="true" /><div><strong>Что рядом</strong>Магазины, школы, аптеки и остановки</div></li>
                <li><Leaf aria-hidden="true" /><div><strong>Растительность</strong>Снимки Sentinel-2 и сравнение двух дат</div></li>
                <li><Wind aria-hidden="true" /><div><strong>Воздух</strong>Измерения ближайших станций по часам</div></li>
                <li><Building2 aria-hidden="true" /><div><strong>Застройка</strong>Типы и количество зданий в «Слоях карты»</div></li>
            </ul>
        </slot>
    </section>
</template>
