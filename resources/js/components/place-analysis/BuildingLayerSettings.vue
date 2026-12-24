<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { Building2, ChevronDown } from '@lucide/vue'
import { buildingCategories, buildingKeys, defaultBuildings, type BuildingCategory, type BuildingResponse } from '@/utils/buildingMap'
import PlaceBuildingStats from './PlaceBuildingStats.vue'

const props = defineProps<{
    expanded: boolean
    hasSelection: boolean
    radius: number
    terrain: boolean
    result: BuildingResponse | null
    retryable: boolean
    status: string
}>()
const emit = defineEmits<{ retry: []; toggle: [] }>()
const categorizedBuildingsEnabled = defineModel<boolean>('enabled', { required: true })
const selectedBuildings = defineModel<BuildingCategory[]>('selected', { required: true })
const canExpandBuildingStats = computed(() => categorizedBuildingsEnabled.value && props.hasSelection)
const buildingStatsOpen = ref(false)
watch(canExpandBuildingStats, available => {
    if (!available) buildingStatsOpen.value = false
})
</script>

<template>
    <section class="pa-building-layer" aria-label="Застройка">
        <div class="pa-layer-item">
            <button v-if="categorizedBuildingsEnabled" type="button" class="pa-layer-row pa-map-categories-toggle"
                :aria-expanded="expanded" aria-controls="pa-building-categories" aria-label="Категории зданий на карте"
                @click="emit('toggle')">
                <Building2 class="pa-building-icon" :size="18" aria-hidden="true" />
                <span>Здания</span>
                <small class="pa-layer-count">{{ selectedBuildings.length }}/{{ buildingKeys.length }}</small>
                <ChevronDown :size="16" aria-hidden="true" />
            </button>
            <label class="pa-layer-row">
                <input v-model="categorizedBuildingsEnabled" type="checkbox" aria-label="Категории и статистика зданий">
                <template v-if="!categorizedBuildingsEnabled">
                    <Building2 class="pa-building-icon" :size="18" aria-hidden="true" />
                    <span>Здания</span>
                </template>
            </label>
        </div>
        <div v-if="categorizedBuildingsEnabled && expanded">
            <button v-if="canExpandBuildingStats" class="pa-layer-order-toggle" type="button"
                :aria-expanded="buildingStatsOpen" aria-controls="pa-building-details"
                @click="buildingStatsOpen = !buildingStatsOpen">Статистика зданий в радиусе</button>
            <div v-if="canExpandBuildingStats" v-show="buildingStatsOpen" id="pa-building-details">
                <PlaceBuildingStats v-if="buildingStatsOpen" :selected="selectedBuildings" :radius="radius" :retryable="retryable" @retry="emit('retry')"
                    :result="result?.scope === 'circle' ? result : null" :status="status" />
                <small v-if="terrain && result?.scope === 'circle' && result.geometry.features.length" class="pa-layer-sub">
                    Объём показан для зданий с высотой или этажностью в OpenStreetMap.
                </small>
            </div>
            <p v-else class="pa-layer-sub pa-building-preview">Статистика в панели «Анализ территории».</p>
        </div>
        <div v-if="categorizedBuildingsEnabled" v-show="expanded" id="pa-building-categories"
            class="pa-map-categories pa-building-filter" role="group" aria-label="Типы зданий">
            <div>
                <button type="button" class="pa-outline" @click="selectedBuildings = [...buildingKeys]">Все</button>
                <button type="button" class="pa-outline" @click="selectedBuildings = []">Снять все</button>
                <button type="button" class="pa-outline" @click="selectedBuildings = [...defaultBuildings]">По умолчанию</button>
            </div>
            <label v-for="key in buildingKeys" :key="key" class="pa-layer-row">
                <input v-model="selectedBuildings" type="checkbox" :value="key">
                <i :style="{ backgroundColor: buildingCategories[key].color }"></i>
                <span>{{ buildingCategories[key].label }}</span>
            </label>
        </div>
    </section>
</template>
