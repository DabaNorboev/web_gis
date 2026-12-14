<script setup lang="ts">
import { computed } from 'vue'
import { categoryIcons } from './categoryIcons'
import { poiName } from '@/place-analysis'
import type { AnalysisPoi } from '@/types/placeAnalysis'

export interface PoiListState {
    selectedPoi: string | null
    highlightedPoi: string | null
    items: readonly AnalysisPoi[]
    mappedPois: ReadonlyArray<{ id: string }>
    inViewPoiIds: readonly string[] | null
}

const props = defineProps<PoiListState & { empty: boolean; allCategories: boolean }>()
const emit = defineEmits<{ poi: [id: string]; 'highlight-poi': [id: string | null, origin: 'pointer' | 'focus'] }>()

const mappedIds = computed(() => new Set(props.mappedPois.map(item => item.id)))
const hiddenOnMap = computed(() => props.items.filter(item => !mappedIds.value.has(item.id)).length)
const offscreenOnMap = computed(() => {
    if (!props.inViewPoiIds) return 0
    const inView = new Set(props.inViewPoiIds)
    return props.items.filter(item => mappedIds.value.has(item.id) && !inView.has(item.id)).length
})
const distanceFormat = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 0 })
</script>

<template>
    <p v-if="hiddenOnMap" class="pa-note">Скрыто на карте в меню «Слои карты» · {{ hiddenOnMap }}</p>
    <p v-if="offscreenOnMap" class="pa-note">За пределами видимой карты · {{ offscreenOnMap }}. Нажмите строку, чтобы показать объект.</p>
    <p v-if="empty" class="pa-note">
        {{ allCategories ? 'Попробуйте изменить радиус или выбрать другое место.' : 'Выберите «Все», чтобы проверить другие категории.' }}
    </p>
    <ul v-if="items.length" class="pa-objects">
        <li v-for="(item, index) in items" :key="item.id" :data-poi-id="item.id">
            <button class="pa-object" type="button" :aria-pressed="selectedPoi === item.id"
                :class="{ 'is-selected': selectedPoi === item.id, 'is-highlighted': highlightedPoi === item.id }"
                @pointerenter="emit('highlight-poi', item.id, 'pointer')" @pointerleave="emit('highlight-poi', null, 'pointer')"
                @focus="emit('highlight-poi', item.id, 'focus')" @blur="emit('highlight-poi', null, 'focus')" @click="emit('poi', item.id)">
                <span class="pa-object__number" aria-hidden="true">{{ index + 1 }}</span>
                <span class="pa-object__body">
                    <strong><component :is="categoryIcons[item.category]" :class="`pa-summary-icon--${item.category}`" :size="14" aria-hidden="true" />{{ poiName(item) }}</strong>
                    <small>{{ distanceFormat.format(item.distance_m) }} м по прямой<span v-if="item.address"> · {{ item.address }}</span></small>
                    <small v-if="item.identity_note">{{ item.identity_note }}</small>
                    <small v-if="item.category === 'park' && item.geometry.type === 'Point'">Отметка: границы неизвестны</small>
                </span>
            </button>
        </li>
    </ul>
</template>
