<script setup lang="ts">
import type { Component } from 'vue'

defineProps<{ label: string; icon: Component; size?: number }>()
</script>

<template>
    <button type="button" :aria-label="label">
        <component :is="icon" :size="size ?? 16" aria-hidden="true" />
    </button>
</template>
