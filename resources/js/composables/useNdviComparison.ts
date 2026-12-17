import { computed, reactive, ref, shallowRef, watch, type Ref } from 'vue'
import { createLatestRequest } from '@/api/latestRequest'
import { fetchPlaceAnalysis } from '@/api/placeAnalysis'
import { ApiRequestError } from '@/api/errors'
import type { AnalysisRequest, NdviPair, PlaceAnalysisResponse } from '@/types/placeAnalysis'

const legends = {
    changes: [
        { label: 'В пределах ±ε', color: '#b8b8ba' },
        { label: 'Рост выше +ε', color: '#007c68' },
        { label: 'Снижение ниже −ε', color: '#cf5720' },
    ],
    zones: [
        { label: 'Ни одна дата', color: '#b8b8ba' },
        { label: 'Только А', color: '#9354b4' },
        { label: 'Только Б', color: '#e28c17' },
        { label: 'Обе даты', color: '#007c68' },
    ],
}
type Mode = 'swipe' | keyof typeof legends

export function useNdviComparison(input: Ref<AnalysisRequest | null>, observation: () => PlaceAnalysisResponse | null | undefined,
    eligible: () => boolean, dateA: Ref<string>, dateB: Ref<string>) {
    const mode = ref<Mode>('swipe')
    const epsilon = ref(0.1)
    const threshold = ref(0.4)
    const hidden = ref<number[]>([])
    const attempt = ref(0)
    const pending = ref(false)
    const error = ref('')
    const data = shallowRef<NdviPair | null>(null)
    const request = createLatestRequest(20_000)
    const active = computed(() => !!dateB.value && mode.value !== 'swipe')
    watch(dateB, value => { if (!value) mode.value = 'swipe' })
    watch(mode, () => { hidden.value = [] })
    // Air station selection does not change the satellite circle.
    const radius = computed(() => input.value?.radius_m)
    const selectionToken = computed(() => {
        const place = input.value?.place
        return place && 'selection_token' in place ? place.selection_token : null
    })
    const source = computed(() => {
        if (!active.value || !eligible()) return null
        const base = observation()
        const catalog = base?.blocks.satellite?.data
        if (!base || !catalog || base.radius_m !== radius.value || catalog.selected.date !== dateA.value) return null
        const [earlier, later] = [dateA.value, dateB.value].sort()
        const pair = catalog.date_comparisons?.find(item => item.earlier === earlier && item.later === later)
        if (!pair?.common_pixels) return null
        return { origin: base.place.point, pair, date: dateA.value, options: {
            date_b: dateB.value, catalog_sha256: catalog.catalog_sha256, epsilon: epsilon.value, threshold: threshold.value,
        } }
    })
    watch([source, attempt, selectionToken], ([next], _, cleanup) => {
        data.value = null
        error.value = ''
        const current = input.value
        pending.value = !!next && !!current
        if (!next || !current) return
        cleanup(request.cancel)
        const { origin, pair, date, options } = next
        void request.run(signal => fetchPlaceAnalysis({
            place: current.place, analysis_version: current.analysis_version, expected_place: current.expected_place,
            radius_m: current.radius_m, date, ndvi_pair: options, blocks: ['satellite'],
        }, signal), response => {
            const result = response.blocks.satellite?.data?.ndvi_pair
            if (response.place.point.lon !== origin.lon || response.place.point.lat !== origin.lat
                || !result || result.common_pixels !== pair.common_pixels) {
                error.value = 'Сравнение недоступно. Обновите данные снимков.'
            } else data.value = result
        }, reason => {
            error.value = reason instanceof ApiRequestError && ['SELECTION_EXPIRED', 'SNAPSHOT_EXPIRED'].includes(reason.code ?? '')
                ? 'Срок выбора истёк. Выберите место заново.' : 'Не удалось загрузить сравнение.'
        }, () => { pending.value = false })
    })
    const groups = computed(() => {
        const key = mode.value
        if (!data.value || key === 'swipe') return []
        const layer = data.value[key]
        return legends[key].map((item, index) => ({ ...item, ...layer.groups[index]!, visible: !hidden.value.includes(index) }))
    })
    const raster = computed(() => {
        const key = mode.value
        const value = data.value
        if (!value || key === 'swipe' || !source.value) return null
        return { width: value.width, height: value.height, coordinates: value.coordinates, cells: value[key].cells,
            colors: groups.value.map(group => group.visible ? group.color : '') }
    })
    function toggle(index: number) {
        hidden.value = hidden.value.includes(index) ? hidden.value.filter(i => i !== index) : [...hidden.value, index]
    }
    return reactive({ mode, active, epsilon, threshold, groups, raster, pending, error, toggle, retry: () => attempt.value++ })
}
