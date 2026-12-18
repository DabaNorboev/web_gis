import { computed, ref, shallowRef, type Ref } from 'vue'
import type { AnalysisBlockKey } from '@/types/placeAnalysis'
import type { PoiCategory } from '@/place-analysis'
import type { ComparisonSide, usePlaceComparison } from '@/composables/usePlaceComparison'

export function usePlaceComparisonView(comparison: ReturnType<typeof usePlaceComparison>, vegetationEnabled: Ref<boolean>) {
    const { open: comparing, active: comparisonSide, second: secondPlace } = comparison
    const comparisonSwapped = ref(false)
    const comparisonNames = ref<Record<ComparisonSide, string>>({ a: '', b: '' })
    const sharedComparisonZone = ref(true)
    const comparisonBoth = ref(false)
    const openComparisonBlocks = shallowRef<ReadonlySet<AnalysisBlockKey>>(new Set())
    const comparisonMapLayer = shallowRef<AnalysisBlockKey | null>(null)
    const comparisonPoiLayer = computed(() => comparisonMapLayer.value === 'poi')
    const comparisonAirLayer = computed(() => comparisonMapLayer.value === 'air')
    const comparisonNdviLayer = computed(() => comparisonMapLayer.value === 'satellite')
    const comparisonAirOpen = computed(() => openComparisonBlocks.value.has('air'))
    const comparisonCategory = shallowRef<PoiCategory | null>(null)
    const comparisonStation = shallowRef<string | null>(null)
    const secondPoi = ref<string | null>(null)
    const secondHighlight = ref<string | null>(null)
    const sides = computed<readonly ComparisonSide[]>(() => comparisonSwapped.value ? ['b', 'a'] : ['a', 'b'])
    const comparisonLetter = (side: ComparisonSide) => sides.value[0] === side ? 'А' : 'Б'
    const comparisonLabels = {
        get order() { return sides.value },
        letter: comparisonLetter,
        name: (side: ComparisonSide) => comparisonNames.value[side],
        rename(side: ComparisonSide, name: string) { comparisonNames.value[side] = name },
        swap() { comparisonSwapped.value = !comparisonSwapped.value },
    }
    const showingSecond = computed(() => comparing.value && !comparisonBoth.value && comparisonSide.value === 'b' && !!secondPlace.value)

    type Selection = { side: ComparisonSide; mode: 'address' }
        | { side: ComparisonSide; mode: 'point'; previous: ComparisonSide | 'both' }
    const selection = shallowRef<Selection | null>(null)
    const searchingSecond = computed(() => selection.value?.mode === 'address')
    const pickingSecond = computed(() => selection.value?.mode === 'point')
    const comparisonTarget = computed(() => selection.value?.side ?? 'b')
    const comparingFirstSelection = computed(() => comparing.value && selection.value?.side === 'a')

    function showSide(side: ComparisonSide | 'both') {
        comparisonBoth.value = side === 'both'
        if (side !== 'both') comparisonSide.value = side
    }

    function startSelection(side: ComparisonSide, mode: Selection['mode']) {
        if (mode === 'address') {
            selection.value = { side, mode }
            return
        }
        selection.value = { side, mode, previous: comparisonBoth.value ? 'both' : comparisonSide.value }
        showSide(side)
    }

    function endSelection() {
        if (selection.value?.mode === 'point') showSide(selection.value.previous)
        selection.value = null
    }

    function toggleComparisonBlock(block: AnalysisBlockKey) {
        const next = new Set(openComparisonBlocks.value)
        if (!next.delete(block)) next.add(block)
        openComparisonBlocks.value = next
    }

    function openComparisonBlocksByDefault() {
        const keys: AnalysisBlockKey[] = vegetationEnabled.value ? ['poi', 'air', 'satellite'] : ['poi', 'air']
        for (const key of keys) {
            if (!openComparisonBlocks.value.has(key)) toggleComparisonBlock(key)
        }
    }

    function openComparisonView() {
        comparing.value = true
        comparisonSide.value = 'a'
        comparisonBoth.value = !!secondPlace.value
        openComparisonBlocksByDefault()
    }

    function showNewPair(hadSecond: boolean) {
        comparisonNames.value.b = ''
        secondPoi.value = secondHighlight.value = null
        if (!hadSecond || !comparing.value) openComparisonBlocksByDefault()
        comparing.value = true
        showSide('both')
    }

    function clearComparisonView() {
        selection.value = null
        comparing.value = false
        openComparisonBlocks.value = new Set()
        comparisonMapLayer.value = null
        comparisonCategory.value = null
        comparisonStation.value = null
        comparisonBoth.value = false
        comparisonSide.value = 'a'
    }

    function resetComparison() {
        clearComparisonView()
        secondPoi.value = secondHighlight.value = null
        comparison.reset()
        comparisonNames.value = { a: '', b: '' }
        comparisonSwapped.value = false
        sharedComparisonZone.value = true
    }

    return {
        searchingSecond, pickingSecond, comparisonTarget, comparingFirstSelection,
        startSelection, endSelection, showSide, openComparisonView, resetComparison,
        secondPoi, secondHighlight, showNewPair,
        comparisonLabels, sharedComparisonZone, comparisonBoth, openComparisonBlocks, comparisonMapLayer,
        comparisonPoiLayer, comparisonAirLayer, comparisonNdviLayer, comparisonAirOpen, comparisonCategory, comparisonStation,
        comparisonLetter, showingSecond, toggleComparisonBlock, openComparisonBlocksByDefault, clearComparisonView,
    }
}
