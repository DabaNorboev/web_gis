<script setup lang="ts">
import { ref } from 'vue'
import { ChevronDown, CircleDashed, RadioTower, Wind } from '@lucide/vue'
import type { AnalysisLayer, PoiCategory } from '@/place-analysis'
import type { AnalysisBlockKey, SatelliteLegend } from '@/types/placeAnalysis'
import MapLayerList from './MapLayerList.vue'
import PoiCategoryCheckbox from './PoiCategoryCheckbox.vue'
import PlaceNdviLegend from './PlaceNdviLegend.vue'

defineProps<{
    order: readonly AnalysisLayer[]
    checked: Record<AnalysisLayer, boolean>
    manual: Partial<Record<AnalysisLayer, boolean>>
    comparing: boolean
    radius: number
    categories: { available: readonly PoiCategory[]; hidden: readonly PoiCategory[]; partial: boolean }
    satellite: { label: string; needsRadius: boolean; hasRasters: boolean; legendVisible: boolean; legend: SatelliteLegend | null }
    air: { active: boolean; mapped: boolean; hasStations: boolean; arrow: boolean; line: boolean; area: boolean }
}>()
const comparisonLayer = defineModel<AnalysisBlockKey | null>('comparisonLayer', { required: true })
const opacity = defineModel<number>('opacity', { required: true })
const showWind = defineModel<boolean>('showWind', { required: true })
const showServiceBoundary = defineModel<boolean>('showServiceBoundary', { required: true })
const emit = defineEmits<{ toggle: [AnalysisLayer, boolean | null]; move: [number, -1 | 1]; category: [PoiCategory] }>()
const ndviLegendOpen = ref(true)
</script>

<template>
    <MapLayerList :order="order" :checked="checked" :manual="manual" :partial-objects="categories.partial"
        :satellite-label="satellite.label" :radius="radius"
        :comparing="comparing" v-model:comparison-layer="comparisonLayer" @toggle="(key, value) => emit('toggle', key, value)" @move="(index, direction) => emit('move', index, direction)">
        <template #categories>
            <PoiCategoryCheckbox v-for="category in categories.available" :key="category"
                :category="category" :checked="!categories.hidden.includes(category)"
                :label="category === 'grocery' ? 'Магазины' : undefined" @toggle="emit('category', $event)" />
        </template>
        <template #satellite>
            <label v-if="comparing ? comparisonLayer === 'satellite' : checked.satellite && !satellite.needsRadius" class="pa-opacity">
                <span>Непрозрачность:</span>
                <input v-model.number="opacity" type="range" min="0" max="1" step="0.05" aria-label="Непрозрачность спутникового слоя" title="0% — слой невидим, 100% — полностью непрозрачен">
                <output>{{ Math.round(opacity * 100) }}%</output>
            </label>
        </template>
        <label v-if="air.active" class="pa-layer-row">
            <input v-model="showWind" type="checkbox">
            <Wind :size="15" aria-hidden="true" />
            <span>Ветер</span>
        </label>
        <label class="pa-layer-row">
            <input v-model="showServiceBoundary" type="checkbox">
            <span class="pa-service-boundary-swatch" aria-hidden="true" />
            <span>Граница территории анализа</span>
        </label>
    </MapLayerList>

    <section v-if="(comparing ? satellite.hasRasters && opacity > 0 : satellite.legendVisible) && satellite.legend" class="pa-legend" aria-label="Легенда NDVI">
        <h3 class="pa-legend__heading">
            <button class="pa-legend__toggle" type="button" :aria-expanded="ndviLegendOpen"
                aria-controls="pa-ndvi-legend-body" @click="ndviLegendOpen = !ndviLegendOpen">
                <span>Легенда NDVI</span>
                <ChevronDown :size="14" :class="{ 'is-open': ndviLegendOpen }" aria-hidden="true" />
            </button>
        </h3>
        <PlaceNdviLegend v-show="ndviLegendOpen" id="pa-ndvi-legend-body" :legend="satellite.legend" />
    </section>
    <div v-if="(!comparing && checked.stations && air.mapped) || (air.active && (air.arrow || air.line || (checked.radius && air.area)))" class="pa-legend">
        <strong class="pa-legend__title">Условные обозначения</strong>
        <div v-if="checked.stations && air.mapped" class="pa-legend__row"><RadioTower class="pa-legend__icon" :size="14" aria-hidden="true" /> <span>Станция мониторинга. Число — концентрация мелких частиц PM2,5 в мкг/м³ (микрограммах на кубометр). От зелёного к бордовому концентрация растёт. Серый — без оценки. Общий час указан во вкладке «Воздух».</span></div>
        <div v-if="air.arrow" class="pa-legend__row"><Wind class="pa-legend__icon" :size="14" aria-hidden="true" /> Стрелка показывает, куда дует ветер</div>
        <div v-if="air.line" class="pa-legend__row"><span class="pa-wind-line-key" aria-hidden="true" /> Выбранное место и станция</div>
        <div v-if="checked.radius && air.area" class="pa-legend__row"><CircleDashed class="pa-legend__icon" :size="14" aria-hidden="true" /> Радиус анализа ({{ radius }} м)</div>
    </div>
    <p v-if="air.active && air.hasStations && !air.mapped" class="pa-legend__note">В выпуске нет станций с координатами для карты. Список станций доступен во вкладке «Воздух».</p>
</template>
