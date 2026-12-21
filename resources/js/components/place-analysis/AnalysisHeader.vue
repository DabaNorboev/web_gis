<script setup lang="ts">
import { computed } from 'vue'
import { normalizeAnalysisRadius } from '@/place-analysis'
import { ChevronDown, MapPin, Move } from '@lucide/vue'
import type { useAnalysisHeader } from '@/composables/useAnalysisHeader'
import type { AnalysisPoint } from '@/types/placeAnalysis'
import type { usePrimarySelection } from '@/composables/usePrimarySelection'
import type { useAnalysisSearch } from '@/composables/useAnalysisSearch'
import { useSiteTheme } from '@/composables/useSiteTheme'
import AnalysisPreferences from '@/components/place-analysis/AnalysisPreferences.vue'
import LocalAddressSearch from '@/components/place-analysis/LocalAddressSearch.vue'
import GeocodingSearch from '@/components/place-analysis/GeocodingSearch.vue'
import AddressSearchMode from '@/components/place-analysis/AddressSearchMode.vue'
import PointAddressReference from '@/components/place-analysis/PointAddressReference.vue'

const props = defineProps<{
    header: ReturnType<typeof useAnalysisHeader>
    searchInPanel: boolean
    selection: { label: string; selected: boolean; free: boolean; replacing: boolean }
    draft: { pickMode: boolean; moveMode: boolean; draftMode: boolean }
    primary: ReturnType<typeof usePrimarySelection>
    search: ReturnType<typeof useAnalysisSearch>
}>()
const { siteTheme } = useSiteTheme()
const { preferencesOpen } = props.header
const { searchMode, searchQuery, setSearchMode, previewGeocoding } = props.search
const { referencePoint, acceptLocalAddress, acceptGeocodingSelection, commitRadius, pointReference, showPointReference } = props.primary
const { radius, nextRadius, selectionError, retireGeocodingSelection, geocodingAuthorizationExpired } = props.primary.requests
const { candidates: pointCandidates, status: pointStatus, transitionPending, transitionError } = pointReference
const invalidRadius = computed(() => normalizeAnalysisRadius(Number(radius.value)) === null)
const emit = defineEmits<{
    activate: []
    pick: ['pick' | 'move']
    point: [AnalysisPoint]
}>()
const { placeMenuOpen, leavePlaceMenu, closePlaceMenu, closeRadius, radiusOpen } = props.header
</script>

<template>
    <header class="pa-header" :class="{ 'has-panel-search': searchInPanel }">
        <a class="pa-brand" href="/" aria-label="PlaceLens — главная">
            <svg class="pa-brand__mark" viewBox="0 0 32 32" aria-hidden="true">
                <path d="M16 30S5 19.8 5 13A11 11 0 0 1 27 13c0 6.8-11 17-11 17Z" fill="var(--pa-accent)" />
                <circle cx="16" cy="13" r="4" fill="var(--pa-on-accent)" />
            </svg>
            <span>Place<span>Lens</span></span>
        </a>
        <Teleport defer to="#pa-panel-search" :disabled="!searchInPanel">
            <div class="pa-search-fields">
                <LocalAddressSearch :ref="search.localSearchRef" v-model:query="searchQuery" :enabled="searchMode === 'local'"
                    @selected="acceptLocalAddress" @external-search="setSearchMode('geoapify', true)" />
                <GeocodingSearch :ref="search.geocodingRef" v-model:query="searchQuery" :enabled="searchMode === 'geoapify'"
                    :point="referencePoint" :selection-error="selectionError" @selected="acceptGeocodingSelection"
                    @retired="retireGeocodingSelection" @authorization-expired="geocodingAuthorizationExpired = $event"
                    @preview="previewGeocoding" @point="emit('point', $event)" />
                <AddressSearchMode :ref="search.modeMenu" :search-mode="searchMode" @select="setSearchMode" />
            </div>
        </Teleport>
        <div class="pa-place-controls">
            <div class="pa-place-menu-anchor">
                <button :ref="header.placeButton" class="pa-search-point pa-header-action" type="button"
                    :aria-pressed="!selection.selected || draft.pickMode || draft.moveMode ? draft.pickMode || draft.moveMode : undefined"
                    :aria-expanded="selection.selected && !selection.replacing ? placeMenuOpen : undefined"
                    :aria-controls="selection.selected ? 'pa-place-menu' : undefined"
                    :title="selection.selected ? selection.label : undefined" :disabled="draft.draftMode" @click="emit('activate')">
                    <MapPin :size="16" aria-hidden="true" />
                    <span>{{ selection.selected ? selection.label : 'Точка на карте' }}</span>
                    <ChevronDown v-if="selection.selected && !selection.replacing" :size="14" aria-hidden="true" />
                </button>
                <section v-if="selection.selected" v-show="placeMenuOpen" id="pa-place-menu" :ref="header.placeMenu"
                    class="pa-place-menu" aria-label="Анализируемое место" tabindex="-1"
                    @focusout="leavePlaceMenu" @keydown.esc.stop="closePlaceMenu">
                    <h2>{{ selection.label }}</h2>
                    <PointAddressReference v-if="showPointReference" :candidates="pointCandidates" :status="pointStatus"
                        :transition-pending="transitionPending" :transition-error="transitionError"
                        @analyze="pointReference.analyzeAddress" @retry="pointReference.retry" />
                    <button v-if="selection.free" class="pa-outline" type="button" @click="emit('pick', 'move')">
                        <Move :size="15" aria-hidden="true" /> Сдвинуть текущий маркер
                    </button>
                    <button class="pa-outline" type="button" @click="emit('pick', 'pick')">
                        <MapPin :size="15" aria-hidden="true" /> Выбрать новую точку
                    </button>
                </section>
            </div>
            <div v-if="selection.selected" class="pa-radius" @keydown.esc.stop="closeRadius">
                <button :ref="header.radiusToggle" class="pa-outline pa-radius__toggle pa-header-action" type="button" :aria-expanded="radiusOpen"
                    :disabled="draft.pickMode || draft.moveMode" aria-controls="pa-radius-options" @click="radiusOpen = !radiusOpen">
                    Радиус {{ nextRadius }} м <ChevronDown :size="14" aria-hidden="true" />
                </button>
                <div v-show="radiusOpen" id="pa-radius-options" class="pa-radius__options">
                    <label for="pa-radius-number">Радиус анализа:</label>
                    <input id="pa-radius-number" v-model.number="radius" class="pa-radius__number" type="number" min="200" max="1000" step="1"
                        :aria-invalid="invalidRadius" :aria-describedby="invalidRadius ? 'pa-radius-error' : undefined"
                        @change="!invalidRadius && commitRadius()" @keydown.enter.prevent="!invalidRadius && commitRadius()">
                    <span class="pa-radius__unit">м</span>
                    <span v-if="invalidRadius" id="pa-radius-error" role="alert">Введите целое число от 200 до 1000 м.</span>
                    <input v-model.number="radius" class="pa-radius__range" type="range" min="200" max="1000" step="50"
                        aria-label="Радиус анализа" @change="commitRadius()">
                </div>
            </div>

        </div>
        <AnalysisPreferences v-model:open="preferencesOpen" v-model:theme="siteTheme" />
    </header>
</template>
