<script setup lang="ts">
import { computed } from 'vue'
import { categoryIcons } from './categoryIcons'
import { formatPoiDistance, poiName, poiSubtype, categoryMeta } from '@/place-analysis'
import type { AnalysisPoi } from '@/types/placeAnalysis'

export interface PoiListState {
    selectedPoi: string | null
    highlightedPoi: string | null
    items: readonly AnalysisPoi[]
    observations: readonly AnalysisPoi[]
    mappedPois: ReadonlyArray<{ id: string }>
    inViewPoiIds: readonly string[] | null
}

const props = defineProps<PoiListState & { empty: boolean; allCategories: boolean }>()
const emit = defineEmits<{ poi: [id: string]; 'highlight-poi': [id: string | null, origin: 'pointer' | 'focus'] }>()

const accessLabels: Record<string, string> = {
    private: 'Частный доступ', customers: 'Для клиентов', no: 'Доступ запрещён', permit: 'По разрешению',
    yes: 'Доступ разрешён по данным OSM', permissive: 'С разрешения владельца',
}
const purposes = computed(() => {
    const byId = new Map<string, AnalysisPoi[]>()
    for (const item of props.observations) {
        const entries = byId.get(item.id) ?? []
        entries.push(item)
        byId.set(item.id, entries)
    }
    return byId
})
const mappedIds = computed(() => new Set(props.mappedPois.map(item => item.id)))
const hiddenOnMap = computed(() => props.items.filter(item => !mappedIds.value.has(item.id)).length)
const offscreenOnMap = computed(() => {
    if (!props.inViewPoiIds) return 0
    const inView = new Set(props.inViewPoiIds)
    return props.items.filter(item => mappedIds.value.has(item.id) && !inView.has(item.id)).length
})
</script>

<template>
    <p v-if="hiddenOnMap" class="pa-note">Скрыто на карте в меню «Слои карты» · {{ hiddenOnMap }}</p>
    <p v-if="offscreenOnMap" class="pa-note">За пределами видимой карты · {{ offscreenOnMap }}. Нажмите строку, чтобы показать объект.</p>
    <p v-if="empty" class="pa-note">
        {{ allCategories ? 'Попробуйте изменить радиус или выбрать другое место.' : 'Проверьте другие категории в фильтре.' }}
    </p>
    <div v-if="items.length" class="pa-nearby-columns" aria-hidden="true"><span>Объект</span><span>По прямой ↓</span></div>
    <ul v-if="items.length" class="pa-objects">
        <li v-for="(item, index) in items" :key="item.id" :data-poi-id="item.id">
            <button class="pa-object" type="button" :aria-pressed="selectedPoi === item.id"
                :class="{ 'is-selected': selectedPoi === item.id, 'is-highlighted': highlightedPoi === item.id }"
                @pointerenter="emit('highlight-poi', item.id, 'pointer')" @pointerleave="emit('highlight-poi', null, 'pointer')"
                @focus="emit('highlight-poi', item.id, 'focus')" @blur="emit('highlight-poi', null, 'focus')" @click="emit('poi', item.id)">
                <span class="pa-object__number" aria-hidden="true">{{ index + 1 }}</span>
                <span class="pa-object__body">
                    <strong><component :is="categoryIcons[item.category]" :class="`pa-summary-icon--${item.category}`" :size="14" aria-hidden="true" />{{ poiName(item) }}</strong>
                    <small v-if="item.diningDetails">{{ item.diningDetails }}</small>
                    <small v-if="item.address">{{ item.address }}</small>
                    <template v-for="purpose in purposes.get(item.id)" :key="purpose.category">
                        <small v-if="(purposes.get(item.id)?.length ?? 0) > 1 || (poiSubtype(purpose.subtype) && purpose.name)">
                            {{ poiSubtype(purpose.subtype) ?? categoryMeta[purpose.category].label }}
                        </small>
                        <small v-if="purpose.category === 'playground' || purpose.access && purpose.subtype">
                            {{ purpose.access ? accessLabels[purpose.access] ?? ('Доступ по OSM · ' + purpose.access) : 'Доступ не указан' }}
                        </small>
                        <small v-if="purpose.container_id">Внутри другого объекта этой категории</small>
                        <small v-if="purpose.identity_note">{{ purpose.identity_note }}</small>
                    </template>
                    <small v-if="item.category === 'park' && item.geometry.type === 'Point'">Отметка: границы неизвестны</small>
                </span>
                <span class="pa-object__distance">{{ formatPoiDistance(item.distance_m, true) }}<span class="sr-only"> по прямой</span></span>
            </button>
        </li>
    </ul>
</template>
