<script setup lang="ts">
import { computed, ref } from 'vue'
import { ChevronDown, Pin, PinOff, Wind } from '@lucide/vue'
import type { AnalysisLayer, PoiCategory } from '@/place-analysis'
import type { AnalysisBlockKey, SatelliteLegend } from '@/types/placeAnalysis'
import AirScale from './AirScale.vue'
import UiIconButton from '@/components/ui/UiIconButton.vue'
import MapLayerList from './MapLayerList.vue'
import PoiCategoryCheckbox from './PoiCategoryCheckbox.vue'
import PlaceNdviLegend from './PlaceNdviLegend.vue'

const props = defineProps<{
    order: readonly AnalysisLayer[]
    checked: Record<AnalysisLayer, boolean>
    open: boolean
    comparing: boolean
    radius: number
    categories: { available: readonly PoiCategory[]; hidden: readonly PoiCategory[]; partial: boolean }
    satellite: { label: string; ndvi: boolean; needsRadius: boolean; hasRasters: boolean; legendVisible: boolean; legend: SatelliteLegend | null }
    air: { active: boolean; mapped: boolean; hasStations: boolean; arrow: boolean; line: boolean }
}>()
const comparisonLayer = defineModel<AnalysisBlockKey | null>('comparisonLayer', { required: true })
const opacity = defineModel<number>('opacity', { required: true })
const showWind = defineModel<boolean>('showWind', { required: true })
const showServiceBoundary = defineModel<boolean>('showServiceBoundary', { required: true })
const emit = defineEmits<{ toggle: [AnalysisLayer, boolean]; move: [number, -1 | 1]; category: [PoiCategory] }>()
const legendOpen = ref(false)
const hasAirKey = computed(() => !props.comparing && props.checked.stations && props.air.mapped)
const hasNdviKey = computed(() => (props.comparing ? props.satellite.hasRasters && opacity.value > 0 : props.satellite.legendVisible) && props.satellite.legend)
const hasWindKey = computed(() => props.air.active && (props.air.arrow || props.air.line))
const objectCount = computed(() => props.categories.available.filter(key => !props.categories.hidden.includes(key)).length)
const airPinned = ref(true)
</script>

<template>
    <MapLayerList :order="order" :checked="checked" :partial-objects="categories.partial"
        :object-count="`${objectCount}/${categories.available.length}`" :satellite-label="satellite.label" :ndvi="satellite.ndvi" :radius="radius"
        :comparing="comparing" v-model:comparison-layer="comparisonLayer" @toggle="(key, value) => emit('toggle', key, value)" @move="(index, direction) => emit('move', index, direction)">
        <template #buildings="settings"><slot name="buildings" v-bind="settings" /></template>
        <template #categories>
            <PoiCategoryCheckbox v-for="category in categories.available" :key="category"
                :category="category" :checked="!categories.hidden.includes(category)"
                :label="category === 'grocery' ? 'Магазины' : undefined" @toggle="emit('category', $event)" />
        </template>
        <template #satellite>
            <label v-if="comparing ? comparisonLayer === 'satellite' : checked.satellite && !satellite.needsRadius" class="pa-opacity">
                <span>Непрозрачность</span>
                <input v-model.number="opacity" type="range" min="0" max="1" step="0.05" aria-label="Непрозрачность спутникового слоя" title="0% — слой невидим, 100% — полностью непрозрачен">
                <output>{{ Math.round(opacity * 100) }}%</output>
            </label>
        </template>
        <template #boundary>
            <label class="pa-layer-row">
                <input v-model="showServiceBoundary" type="checkbox" aria-label="Граница территории анализа">
                <span class="pa-service-boundary-swatch" aria-hidden="true" />
                <span>Граница анализа</span>
            </label>
        </template>
        <template v-if="air.active" #wind>
            <label class="pa-layer-row">
                <input v-model="showWind" type="checkbox">
                <Wind class="pa-wind-icon" :size="18" aria-hidden="true" />
                <span>Ветер</span>
            </label>
        </template>
    </MapLayerList>

    <button v-if="hasAirKey || hasNdviKey || hasWindKey" type="button" class="pa-layer-legend-toggle"
        :aria-expanded="legendOpen" aria-controls="pa-layer-keys" @click="legendOpen = !legendOpen">
        Условные обозначения <ChevronDown :size="16" aria-hidden="true" />
    </button>
    <div id="pa-layer-keys" v-show="legendOpen">
        <section v-if="hasNdviKey && satellite.legend" class="pa-legend" aria-label="Легенда NDVI">
            <h3 class="pa-legend__heading">Легенда NDVI</h3>
            <PlaceNdviLegend id="pa-ndvi-legend-body" :legend="satellite.legend" />
        </section>
        <Teleport v-if="hasAirKey" to="#pa-pinned-legend" :disabled="open || !airPinned">
            <section class="pa-air-key" aria-label="Легенда станций воздуха" :class="{ 'pa-map-popover': !open && airPinned }">
                <div class="pa-air-key__heading">
                    <strong>PM2,5 · мкг/м³</strong>
                    <UiIconButton class="pa-air-key__pin" :icon="airPinned ? PinOff : Pin" :size="15" :aria-pressed="airPinned"
                        :title="airPinned ? 'Открепить легенду' : 'Оставить легенду на карте'"
                        :label="airPinned ? 'Открепить легенду станций' : 'Закрепить легенду станций'"
                        @click="airPinned = !airPinned" />
                </div>
                <AirScale />
                <div class="pa-legend__row"><i aria-hidden="true"></i>Нет данных</div>
            </section>
        </Teleport>
        <div v-if="hasWindKey" class="pa-legend">
            <div v-if="air.arrow" class="pa-legend__row"><Wind class="pa-legend__icon" :size="14" aria-hidden="true" /> Куда дует ветер</div>
            <div v-if="air.line" class="pa-legend__row"><span class="pa-wind-line-key" aria-hidden="true" /> Место и станция</div>
        </div>
    </div>
    <p v-if="air.active && air.hasStations && !air.mapped" class="pa-legend__note">Станции без координат доступны в списке.</p>
</template>
