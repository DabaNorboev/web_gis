<script setup lang="ts">
import { mapThemes, type MapTheme } from '@/utils/mapTheme'

defineProps<{ ready: boolean; imagery: boolean; terrain: boolean }>()
const theme = defineModel<MapTheme>('theme', { required: true })
const buildings = defineModel<boolean>('buildings', { required: true })
const emit = defineEmits<{ basemap: [boolean]; terrainMode: [boolean] }>()
</script>

<template>
    <aside id="pa-map-view" class="pa-map-popover pa-map-view" aria-label="Вид карты">
        <div class="pa-basemap-control" role="group" aria-label="Подложка карты">
            <button type="button" :aria-pressed="!imagery" @click="emit('basemap', false)">Карта</button>
            <button type="button" :disabled="!ready" :aria-pressed="imagery" @click="emit('basemap', true)">Спутниковый фон</button>
        </div>
        <div class="pa-map-view-control" role="group" aria-label="Режим карты">
            <button type="button" :aria-pressed="!terrain" @click="emit('terrainMode', false)">2D</button>
            <button type="button" :disabled="!ready" :aria-pressed="terrain" @click="emit('terrainMode', true)">3D</button>
        </div>
        <label class="pa-map-theme">
            <span>Тема</span>
            <select v-model="theme" aria-label="Тема подложки карты">
                <option v-for="item in mapThemes" :key="item.key" :value="item.key">{{ item.label }}</option>
            </select>
        </label>
        <label class="pa-layer-row">
            <input v-model="buildings" type="checkbox">
            <span>Категории и статистика зданий</span>
        </label>
        <slot />
    </aside>
</template>
