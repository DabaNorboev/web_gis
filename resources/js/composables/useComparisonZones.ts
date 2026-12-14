import { shallowRef, watch, type Ref } from 'vue'
import { createLatestRequest } from '@/api/latestRequest'
import { fetchComparisonZones, type ComparisonZone, type ComparisonZones } from '@/api/placeAnalysis'

export function useComparisonZones(pair: Ref<{ a: ComparisonZone; b: ComparisonZone } | null>) {
    const result = shallowRef<ComparisonZones | null>(null)
    const phase = shallowRef<'idle' | 'loading' | 'ready' | 'error'>('idle')
    const attempt = shallowRef(0)
    const request = createLatestRequest(8_000)
    watch([pair, attempt], ([value], _, cleanup) => {
        result.value = null
        phase.value = value ? 'loading' : 'idle'
        if (!value) return
        cleanup(request.cancel)
        void request.run(
            signal => fetchComparisonZones(value, signal),
            response => { result.value = response; phase.value = 'ready' },
            () => { phase.value = 'error' },
        )
    }, { immediate: true, flush: 'sync' })
    return { result, phase, retry: () => { attempt.value++ } }
}
