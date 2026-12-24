<script setup lang="ts">
import MapMenuButton from '@/components/place-analysis/MapMenuButton.vue'
import UiIconButton from '@/components/ui/UiIconButton.vue'
import { Layers, Map as MapIcon, Minus, Plus } from '@lucide/vue'
import { useMapMenus } from '@/composables/useMapControls'

const props = defineProps<{ hasAirKey: boolean; basemapMode: 'map' | 'loading' | 'satellite'; canZoomIn: boolean; canZoomOut: boolean }>()
const emit = defineEmits<{ zoom: [direction: -1 | 1] }>()
const { mapMenu, layersMounted, toggleMapMenu, closeMapControls } = useMapMenus(() => props.hasAirKey)
defineExpose({ closeMenus: () => { mapMenu.value = null } })
</script>

<template>
    <div class="pa-map-toolbar" role="group" aria-label="Управление картой" @keydown.esc="closeMapControls">
        <small v-if="basemapMode === 'loading'" class="pa-map-basemap-status" role="status">Загрузка подложки…</small>
        <small v-else-if="basemapMode === 'satellite'" class="pa-map-basemap-status">
            Дата съёмки не указана
        </small>
        <MapMenuButton ref="mapViewToggle" label="Вид карты" :icon="MapIcon" controls="pa-map-view"
            :expanded="mapMenu === 'view'" @click="toggleMapMenu('view')" />
        <slot name="view" :open="mapMenu === 'view'" />
        <MapMenuButton ref="layersToggle" label="Слои карты" :icon="Layers" controls="pa-layers-body"
            :expanded="mapMenu === 'layers'" @click="toggleMapMenu('layers')" />
        <div v-show="!mapMenu" id="pa-pinned-legend" style="display: contents"></div>
        <aside v-show="mapMenu === 'layers'" id="pa-layers-body" class="pa-map-popover pa-layers" aria-label="Слои карты">
            <slot v-if="layersMounted" name="layers" :open="mapMenu === 'layers'" />
        </aside>
        <div class="pa-map-zoom" role="group" aria-label="Масштаб карты">
            <slot name="return-area" />
            <UiIconButton label="Приблизить карту" :icon="Plus" :size="17" :disabled="!canZoomIn" @click="emit('zoom', 1)" />
            <UiIconButton label="Отдалить карту" :icon="Minus" :size="17" :disabled="!canZoomOut" @click="emit('zoom', -1)" />
        </div>
    </div>
</template>
