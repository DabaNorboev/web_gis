import { computed, nextTick, ref, useTemplateRef, watch } from 'vue'
import type { useGeocoding } from '@/composables/useGeocoding'

export function useGeocodingSuggestions(geo: ReturnType<typeof useGeocoding>) {
    const { phase, query } = geo
    const opened = ref(false)
    const active = ref(-1)
    const confirmButton = useTemplateRef<HTMLButtonElement>('confirmButton')
    const pointButton = useTemplateRef<HTMLButtonElement>('pointButton')
    const queryInput = useTemplateRef<HTMLInputElement>('queryInput')
    const candidates = computed(() => geo.lookup.value?.candidates ?? [])
    const hasActiveCandidate = computed(() => opened.value && !!candidates.value[active.value])
    watch(geo.lookup, () => { active.value = -1 }, { flush: 'sync' })
    watch(phase, value => {
        if (value !== 'selected') return
        void nextTick(() => {
            queryInput.value?.focus()
            opened.value = false
        })
    })
    watch(query, () => { opened.value = true; active.value = -1 })
    function choose(index: number) {
        const c = candidates.value[index]
        if (!c) return
        geo.choose(c)
        opened.value = false
        void nextTick(() => (confirmButton.value ?? pointButton.value ?? queryInput.value)?.focus())
    }
    function searchAddress() {
        opened.value = true
        geo.search()
    }
    function onQueryKey(event: KeyboardEvent) {
        if (['ArrowDown', 'ArrowUp'].includes(event.key)) {
            event.preventDefault(); opened.value = true
            const count = candidates.value.length
            if (!count) return
            active.value = event.key === 'ArrowDown' ? (active.value + 1) % count
                : active.value <= 0 ? count - 1 : active.value - 1
            void nextTick(() => document.getElementById(`pa-geocoding-${active.value}`)?.scrollIntoView({ block: 'nearest' }))
        }
        if (event.key === 'Enter') {
            event.preventDefault()
            if (hasActiveCandidate.value) choose(active.value)
            else searchAddress()
        }
    }
    function cancelPreview() {
        geo.resetDraft()
        active.value = -1
        queryInput.value?.focus()
        opened.value = false
    }

    return { opened, active, candidates, hasActiveCandidate, queryInput, choose, searchAddress, onQueryKey, cancelPreview }
}
