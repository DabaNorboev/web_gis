<script setup lang="ts">
import type { SatelliteLegend } from '@/types/placeAnalysis'

defineProps<{ legend: SatelliteLegend }>()
</script>

<template>
    <div>
        <div v-for="legendClass in legend.classes" :key="legendClass.label" class="pa-legend__row">
            <span class="pa-legend__swatch" :style="{ background: legendClass.color }" aria-hidden="true" />
            {{ legendClass.label }}
        </div>
        <div class="pa-legend__row">
            <span class="pa-legend__swatch pa-legend__swatch--unknown" aria-hidden="true" />
            {{ legend.unknown.label }}
        </div>
    </div>
</template>
