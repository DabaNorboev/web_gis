<script setup lang="ts">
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
        </slot>
    </section>
</template>
