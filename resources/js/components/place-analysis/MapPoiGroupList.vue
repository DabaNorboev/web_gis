<script setup lang="ts">
import { onBeforeUnmount, useTemplateRef } from 'vue'
import type { MapPoi } from '@/composables/useMapPoiGroups'
import { formatPoiDistance } from '@/place-analysis'
import { categoryIcons } from '@/components/place-analysis/categoryIcons'
import UiIconButton from '@/components/ui/UiIconButton.vue'
import { X } from '@lucide/vue'

defineProps<{ items: readonly MapPoi[]; selectedPoi: string | null; coveredBottom?: number }>()
const emit = defineEmits<{ close: []; select: [id: string]; highlight: [id: string | null, origin: 'pointer' | 'focus'] }>()
const list = useTemplateRef<HTMLElement>('list')
const heading = useTemplateRef<HTMLElement>('heading')

function select(id: string) {
    emit('close')
    emit('select', id)
}

onBeforeUnmount(() => {
    emit('highlight', null, 'pointer')
    emit('highlight', null, 'focus')
})

defineExpose({
    focusHeading: () => heading.value?.focus({ preventScroll: true }),
    containsFocus: () => list.value?.contains(document.activeElement),
})
</script>

<template>
    <section ref="list" class="pa-map-poi-list"
        :style="{ '--pa-covered-map-bottom': `${coveredBottom ?? 0}px` }"
        aria-label="Объекты в группе" @keydown.esc.stop.prevent="emit('close')">
        <header>
            <h2 ref="heading" tabindex="-1">Объекты в группе · {{ items.length }}</h2>
            <UiIconButton class="pa-outline" :icon="X" :size="18" label="Закрыть список объектов" @click="emit('close')" />
        </header>
        <ul>
            <li v-for="poi in items" :key="poi.id">
                <button class="pa-object" type="button" :aria-pressed="poi.id === selectedPoi"
                    @pointerenter="emit('highlight', poi.id, 'pointer')" @pointerleave="emit('highlight', null, 'pointer')"
                    @focus="emit('highlight', poi.id, 'focus')" @blur="emit('highlight', null, 'focus')"
                    @click="select(poi.id)">
                    <component :is="categoryIcons[poi.category]" aria-hidden="true" :size="16" />
                    <span class="pa-object__body">
                        <strong>{{ poi.name }}</strong>
                        <small v-if="poi.diningDetails">{{ poi.diningDetails }}</small>
                    <small v-if="poi.comparisonSides">{{ poi.comparisonSides.join(' и ') }}</small>
                        <small v-else>{{ formatPoiDistance(poi.distance_m) }}</small>
                    </span>
                </button>
            </li>
        </ul>
    </section>
</template>
