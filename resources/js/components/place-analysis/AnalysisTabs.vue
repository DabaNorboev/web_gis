<script setup lang="ts">
import { computed, nextTick, type Component } from 'vue'
import { LayoutDashboard, Leaf, MapPin, Wind } from '@lucide/vue'
import type { AnalysisTab } from '@/place-analysis'
import type { AnalysisBlockState } from '@/composables/usePlaceAnalysis'
import type { AnalysisBlockKey } from '@/types/placeAnalysis'

const props = defineProps<{
    activeTab: AnalysisTab
    blocks: Record<AnalysisBlockKey, AnalysisBlockState>
    partialPoi: boolean
}>()
const emit = defineEmits<{ select: [tab: AnalysisTab] }>()

const tabOrder: AnalysisTab[] = ['overview', 'objects', 'satellite', 'air']
const tabLabels: Record<AnalysisTab, string> = {
    overview: 'Обзор', objects: 'Что рядом', satellite: 'Растительность', air: 'Воздух',
}
const tabIcons: Record<AnalysisTab, Component> = {
    overview: LayoutDashboard, objects: MapPin, satellite: Leaf, air: Wind,
}
const analysisTabProblems = computed<Partial<Record<AnalysisTab, string>>>(() => {
    const problem = (key: AnalysisBlockKey) => props.blocks[key].phase === 'error' ? 'Сбой'
        : props.blocks[key].phase === 'unavailable' ? 'Недоступно' : undefined
    const poiProblem = problem('poi')
    const partial = poiProblem ? !!props.blocks.poi.response?.blocks.poi?.dining?.data
        : props.blocks.poi.phase === 'ready' && props.partialPoi
    return {
        objects: partial ? 'Сбой части' : poiProblem,
        air: problem('air'),
        satellite: problem('satellite'),
    }
})

function tabKey(event: KeyboardEvent) {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
    event.preventDefault()
    const order = tabOrder
    const index = order.indexOf(props.activeTab)
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? order.length - 1
        : event.key === 'ArrowLeft' ? (index - 1 + order.length) % order.length
            : (index + 1) % order.length
    const tab = order[next]!
    emit('select', tab)
    void nextTick(() => document.getElementById(`pa-tab-${tab}`)?.focus())
}
</script>

<template>
    <nav class="pa-tabs" role="tablist" aria-label="Разделы анализа">
        <button
            v-for="tab in tabOrder"
            :id="`pa-tab-${tab}`"
            :key="tab"
            class="pa-tab"
            :class="{ 'is-active': activeTab === tab }"
            type="button"
            role="tab"
            :aria-describedby="analysisTabProblems[tab] ? `pa-tab-problem-${tab}` : undefined"
            :aria-selected="activeTab === tab"
            :aria-label="tab === 'satellite' ? 'Растительность (NDVI)' : tabLabels[tab]"
            :aria-controls="`pa-panel-${tab}`"
            :tabindex="activeTab === tab ? 0 : -1"
            @click="emit('select', tab)"
            @keydown="tabKey"
        >
            <component :is="tabIcons[tab]" :size="15" aria-hidden="true" />
            <span class="pa-tab-caption">
                <span :class="{ 'pa-tab-vegetation': tab === 'satellite' }">{{ tabLabels[tab] }}</span>
                <small v-if="analysisTabProblems[tab]" :id="`pa-tab-problem-${tab}`" class="pa-problem-tag">{{ analysisTabProblems[tab] }}</small>
            </span>
        </button>
    </nav>
</template>
