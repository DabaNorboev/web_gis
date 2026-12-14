<script setup lang="ts">
import { ChevronDown, MapPin, Move } from '@lucide/vue'
import type { AnalysisAddress, AnalysisPoint } from '@/types/placeAnalysis'
import type { GeocodingSelection } from '@/types/geocoding'
import type { useAnalysisHeader } from '@/composables/useAnalysisHeader'
import type { useAnalysisSearch } from '@/composables/useAnalysisSearch'
import LocalAddressSearch from './LocalAddressSearch.vue'
import GeocodingSearch from './GeocodingSearch.vue'
import AddressSearchMode from './AddressSearchMode.vue'

const props = defineProps<{
    header: ReturnType<typeof useAnalysisHeader>
    search: ReturnType<typeof useAnalysisSearch>
    comparing: boolean
    referencePoint: AnalysisPoint | null
    selectionError: string | null
    selection: { label: string; selected: boolean; free: boolean; replacing: boolean }
    draft: { pickMode: boolean; moveMode: boolean; draftMode: boolean }
    nextRadius: number
}>()
const radius = defineModel<number | string>('radius', { required: true })
const emit = defineEmits<{
    local: [AnalysisAddress]
    geocoded: [GeocodingSelection]
    point: [AnalysisPoint]
    authorizationExpired: [boolean]
    retire: []
    activate: []
    pick: ['pick' | 'move']
    commit: []
}>()
const { searchMode, searchQuery, previewGeocoding, setSearchMode } = props.search
const { placeMenuOpen, leavePlaceMenu, closePlaceMenu, closeRadius, radiusOpen } = props.header
</script>

<template>
    <header class="pa-header">
        <a class="pa-brand" href="/" aria-label="PlaceLens — главная">
            <svg class="pa-brand__mark" viewBox="0 0 32 32" aria-hidden="true">
                <rect width="32" height="32" rx="9" fill="var(--pa-accent)" />
                <path d="M9 10h7a5.5 5.5 0 0 1 0 11h-2.5v4H9V10Z" fill="var(--pa-on-accent)" />
                <circle cx="20" cy="14" r="4.5" stroke="var(--pa-on-accent)" stroke-width="1.8" fill="none" />
                <path d="m23.5 17.5 3 3" stroke="var(--pa-on-accent)" stroke-width="1.8" stroke-linecap="round" />
            </svg>
            <span>Place<span>Lens</span></span>
        </a>
        <div class="pa-search-fields" :inert="comparing">
            <LocalAddressSearch :ref="search.localSearchRef" v-model:query="searchQuery" :enabled="searchMode === 'local'" @selected="emit('local', $event)"
                @external-search="setSearchMode('geoapify', true)" />
            <GeocodingSearch :ref="search.geocodingRef" v-model:query="searchQuery" :enabled="searchMode === 'geoapify'" :point="referencePoint" :selection-error="selectionError"
                @selected="emit('geocoded', $event)" @retired="emit('retire')" @authorization-expired="emit('authorizationExpired', $event)" @preview="previewGeocoding" @point="emit('point', $event)" />
            <AddressSearchMode :ref="search.modeMenu" :search-mode="searchMode" @select="setSearchMode" />
        </div>
        <div class="pa-place-controls" :inert="comparing">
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
                    <slot name="reference" />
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
                    Радиус{{ comparing ? ' А' : '' }} {{ nextRadius }} м <ChevronDown :size="14" aria-hidden="true" />
                </button>
                <div v-show="radiusOpen" id="pa-radius-options" class="pa-radius__options">
                    <label for="pa-radius-number">{{ comparing ? 'Радиус места А:' : 'Радиус анализа:' }}</label>
                    <input id="pa-radius-number" v-model.number="radius" class="pa-radius__number" type="number" min="200" max="1000" step="1" @change="emit('commit')" @keydown.enter.prevent="emit('commit')">
                    <span class="pa-radius__unit">м</span>
                    <input v-model.number="radius" class="pa-radius__range" type="range" min="200" max="1000" step="50"
                        :aria-label="comparing ? 'Радиус места А' : 'Радиус анализа'" @change="emit('commit')">
                </div>
            </div>

        </div>
        <slot />
    </header>
</template>
