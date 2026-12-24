<script setup lang="ts">
import { gradient, scaleLabels } from '@/utils/airScale'
</script>

<template>
    <div class="pa-air-key__scale" :style="{ background: gradient }" role="img"
        aria-label="От зелёного к бордовому концентрация растёт"></div>
    <div class="pa-air-key__labels">
        <span v-for="(value, index) in scaleLabels" :key="value">{{ value }}{{ index === scaleLabels.length - 1 ? '+' : '' }}</span>
    </div>
</template>
