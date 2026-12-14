import { computed, ref, useTemplateRef } from 'vue'
import type { AnalysisLayer } from '@/place-analysis'

export function useMapControls(availability: () => Record<AnalysisLayer, boolean>) {
    const showRadius = ref(true)
    const showServiceBoundary = ref(true)
    const layerOrder = ref<AnalysisLayer[]>(['objects', 'stations', 'radius', 'satellite'])
    const availableLayerOrder = computed(() => {
        const available = availability()
        return layerOrder.value.filter(key => available[key])
    })
    function moveLayer(index: number, direction: -1 | 1) {
        const order = availableLayerOrder.value
        const target = index + direction
        if (index < 0 || index >= order.length || target < 0 || target >= order.length) return
        const item = order[index]!, neighbor = order[target]!
        layerOrder.value = layerOrder.value.map(key => key === item ? neighbor : key === neighbor ? item : key)
    }

    return {
        showRadius, showServiceBoundary, layerOrder, availableLayerOrder, moveLayer,
    }
}

export function useMapMenus() {
    const mapMenu = ref<'layers' | 'view' | null>(null)
    const layersToggle = useTemplateRef<{ focus(): void }>('layersToggle')
    const mapViewToggle = useTemplateRef<{ focus(): void }>('mapViewToggle')
    const layersOpened = ref(false)
    function toggleMapMenu(menu: 'layers' | 'view') {
        if (menu === 'layers') layersOpened.value = true
        mapMenu.value = mapMenu.value === menu ? null : menu
    }

    function closeMapControls(event: KeyboardEvent) {
        if (!mapMenu.value) return
        const toggle = mapMenu.value === 'layers' ? layersToggle.value : mapViewToggle.value
        mapMenu.value = null
        toggle?.focus()
        event.stopPropagation()
    }

    return { mapMenu, layersOpened, toggleMapMenu, closeMapControls }
}
