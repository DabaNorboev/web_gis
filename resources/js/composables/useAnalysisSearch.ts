import { nextTick, ref, shallowRef, watch } from 'vue'
import type { AnalysisPoint } from '@/place-analysis'
import type AddressSearchMode from '@/components/place-analysis/AddressSearchMode.vue'
import type GeocodingSearch from '@/components/place-analysis/GeocodingSearch.vue'
import type LocalAddressSearch from '@/components/place-analysis/LocalAddressSearch.vue'
import type { usePointDraft } from './usePointDraft'

export function useAnalysisSearch(draft: ReturnType<typeof usePointDraft>, restorePendingPoint: () => void) {
    const { cancelSelectionCheck, moveMode, clearPointDraft, pendingPoint } = draft
    const searchMode = ref<'local' | 'geoapify'>('local')
    const searchQuery = ref('')
    const modeMenu = shallowRef<InstanceType<typeof AddressSearchMode> | null>(null)
    const localSearchRef = shallowRef<InstanceType<typeof LocalAddressSearch> | null>(null)
    const geocodingRef = shallowRef<InstanceType<typeof GeocodingSearch> | null>(null)
    const geocodingPreview = shallowRef<AnalysisPoint | null>(null)
    const geocodingStreetPreview = ref(false)

    function previewGeocoding(point: AnalysisPoint | null, street: boolean) {
        geocodingPreview.value = point
        geocodingStreetPreview.value = street
    }

    watch([searchMode, searchQuery], () => {
        cancelSelectionCheck()
        if (moveMode.value) clearPointDraft()
        else if (pendingPoint.value) restorePendingPoint()
    }, { flush: 'sync' })

    async function setSearchMode(mode: typeof searchMode.value, submit = false) {
        modeMenu.value?.dismiss()
        if (mode === searchMode.value) return
        searchMode.value = mode
        await nextTick()
        focusAddressSearch()
        if (mode === 'geoapify' && submit) geocodingRef.value?.searchAddress()
    }

    function focusAddressSearch() {
        if (searchMode.value === 'local') localSearchRef.value?.focusInput()
        else geocodingRef.value?.focusInput()
    }

    function clearAddress() {
        localSearchRef.value?.clearDraft()
        geocodingRef.value?.clearSelection()
    }

    function clearSearchDraft() {
        localSearchRef.value?.clearDraft()
        geocodingRef.value?.clearDraft()
    }

    return {
        searchMode, searchQuery, localSearchRef, geocodingRef, modeMenu, geocodingPreview, geocodingStreetPreview,
        previewGeocoding, setSearchMode, focusAddressSearch, clearAddress, clearSearchDraft,
        dismissModeMenu: () => modeMenu.value?.dismiss(),
    }
}
