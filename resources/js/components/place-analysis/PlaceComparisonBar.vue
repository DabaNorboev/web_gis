<script setup lang="ts">
import { computed } from 'vue'

const props = defineProps<{ value: number; minimum: number; maximum: number; second: boolean }>()
const range = computed(() => props.maximum - props.minimum)
const zero = computed(() => -props.minimum / range.value * 100)
const start = computed(() => (Math.min(0, props.value) - props.minimum) / range.value * 100)
const width = computed(() => Math.abs(props.value) / range.value * 100)
</script>

<template>
    <div class="pa-comparison-bar" :class="{ 'has-zero-label': second }" aria-hidden="true" :style="{ '--zero': `${zero}%` }">
        <span class="pa-comparison-bar__fill" :class="{ 'is-b': second }" :style="{ left: `${start}%`, width: `${width}%` }"></span>
        <span v-if="second" class="pa-comparison-bar__zero">0</span>
    </div>
</template>

<style scoped>
.pa-comparison-bar {
    position: relative;
    height: 12px;
    margin-inline-start: 31px;
}
.pa-comparison-bar::after {
    content: '';
    position: absolute;
    inset-block: 0;
    left: var(--zero);
    border-left: 1px solid var(--pa-comparison-muted);
}
.pa-comparison-bar__fill {
    position: absolute;
    inset-block: 2px;
    border-radius: 2px;
    background: light-dark(var(--pa-compare-a), var(--pa-compare-a-ink));
}
.pa-comparison-bar__fill.is-b { background: light-dark(var(--pa-compare-b), var(--pa-compare-b-ink)); }
.pa-comparison-bar.has-zero-label { margin-bottom: 13px; }
.pa-comparison-bar__zero {
    position: absolute;
    left: var(--zero);
    top: 100%;
    transform: translateX(-50%);
    color: var(--pa-comparison-muted);
    font-size: 12px;
    line-height: 1;
}
</style>
