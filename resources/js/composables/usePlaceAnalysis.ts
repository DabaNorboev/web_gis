import { onBeforeUnmount, reactive, shallowRef } from 'vue'
import { analysisBlockKeys, fetchPlaceAnalysis, normalizeAnalysisInput } from '@/api/placeAnalysis'
import { ApiRequestError } from '@/api/errors'
import type { AnalysisBlockKey, AnalysisRequest, PlaceAnalysisInput, PlaceAnalysisResponse } from '@/types/placeAnalysis'

export interface AnalysisBlockState {
    phase: 'idle' | 'loading' | 'ready' | 'unavailable' | 'error'
    response: PlaceAnalysisResponse | null
    error: ApiRequestError | null
}
const empty = (): AnalysisBlockState => ({ phase: 'idle', response: null, error: null })
function placeIdentity(input: AnalysisRequest): string {
    return JSON.stringify([input.analysis_version ?? 1, input.expected_place ?? input.place])
}

function dependencies(input: AnalysisRequest, key: AnalysisBlockKey): string {
    return JSON.stringify([placeIdentity(input), key === 'air' ? null : input.radius_m, key === 'satellite' ? input.date : null,
        key === 'air' ? [input.stations.radius_m, [...input.stations.selected_ids].sort()] : null])
}
export function usePlaceAnalysis(options: { timeoutMs?: number; satelliteEnabled?: boolean } = {}) {
    const input = shallowRef<AnalysisRequest | null>(null)
    const blocks = reactive<Record<AnalysisBlockKey, AnalysisBlockState>>({ poi: empty(), satellite: empty(), air: empty() })
    const map = shallowRef<PlaceAnalysisResponse | null>(null)
    const epochs = { poi: 0, satellite: 0, air: 0 }
    const controllers: Partial<Record<AnalysisBlockKey, AbortController>> = {}
    let resolvedPoint: string | null = null
    let disposed = false
    let satelliteEnabled = options.satelliteEnabled ?? true
    let awaitingPoiGeometry = false
    const timeoutMs = options.timeoutMs ?? 20_000

    function invalidate(key: AnalysisBlockKey, preserveResponse = false) {
        epochs[key]++
        controllers[key]?.abort()
        delete controllers[key]
        Object.assign(blocks[key], { phase: 'idle', error: null, response: preserveResponse ? blocks[key].response : null })
    }
    function setInput(value: PlaceAnalysisInput | null) {
        const next = value === null ? null : normalizeAnalysisInput(value)
        const previous = input.value
        const placeChanged = !previous || !next || placeIdentity(previous) !== placeIdentity(next)
        const radiusChanged = previous?.radius_m !== next?.radius_m
        const tokenChanged = previous?.analysis_version === 2 && next?.analysis_version === 2
            && JSON.stringify(previous.place) !== JSON.stringify(next.place)
        for (const key of analysisBlockKeys) {
            if (!previous || !next || dependencies(previous, key) !== dependencies(next, key) || tokenChanged && controllers[key]) {
                const keepSatellite = key === 'satellite' && !placeChanged && radiusChanged && previous?.date === next?.date
                    && blocks.satellite.response?.blocks.satellite?.status === 'READY'
                invalidate(key, keepSatellite)
                if (keepSatellite) blocks.satellite.phase = 'ready'
            }
        }
        if (placeChanged || radiusChanged) {
            map.value = null
            awaitingPoiGeometry = !placeChanged && radiusChanged
        }
        if (placeChanged) resolvedPoint = null
        input.value = next
    }
    async function load(key: AnalysisBlockKey, { preserveResponse = false } = {}) {
        if (disposed || !input.value || key === 'satellite' && !satelliteEnabled) return
        if (input.value.analysis_version === 2 && 'selection_token' in input.value.place && !input.value.place.selection_token) return
        invalidate(key, preserveResponse)
        const epoch = epochs[key]
        const snapshot = structuredClone(input.value)
        const expected = dependencies(snapshot, key)
        const current = () => !disposed && epochs[key] === epoch && input.value !== null && dependencies(input.value, key) === expected
        const controller = new AbortController()
        controllers[key] = controller
        blocks[key].phase = 'loading'
        let timer: ReturnType<typeof setTimeout> | undefined
        try {
            // Race also bounds a fetch/body reader that does not honour AbortSignal.
            const timeout = new Promise<never>((_, reject) => {
                timer = setTimeout(() => {
                    controller.abort(new DOMException('Request timed out.', 'TimeoutError'))
                    reject(new ApiRequestError('timeout', null, null, null, 'Время ожидания блока истекло.'))
                }, timeoutMs)
            })
            const response = await Promise.race([fetchPlaceAnalysis({ ...(snapshot.analysis_version === 2 ? { analysis_version: 2, expected_place: snapshot.expected_place } : {}), place: snapshot.place, radius_m: snapshot.radius_m,
                ...(snapshot.date === null ? {} : { date: snapshot.date }), stations: snapshot.stations, blocks: [key] }, controller.signal), timeout])
            if (!current()) return
            const origin = JSON.stringify([response.place.point.lon, response.place.point.lat])
            if (resolvedPoint !== null && resolvedPoint !== origin) {
                // A changed resolver point cannot share a circle/results with earlier replies.
                for (const other of analysisBlockKeys) invalidate(other)
                map.value = null
                resolvedPoint = null
                blocks[key].phase = 'error'
                blocks[key].error = new ApiRequestError('invalid_response', null, 'ADDRESS_POINT_CHANGED', null, 'Точка адреса изменилась. Запустите анализ заново.')
                return
            }
            resolvedPoint = origin
            if (snapshot.radius_m === input.value?.radius_m && (key === 'poi' || !awaitingPoiGeometry && !map.value)) {
                map.value = response
                if (key === 'poi') awaitingPoiGeometry = false
            }
            const block = response.blocks[key]!
            if (block.status === 'READY' || !preserveResponse || !blocks[key].response) blocks[key].response = response
            blocks[key].phase = block.status === 'READY' ? 'ready' : block.status === 'UNAVAILABLE' ? 'unavailable' : 'error'
        } catch (error) {
            if (!current()) return
            blocks[key].phase = 'error'
            blocks[key].error = error instanceof ApiRequestError ? error : new ApiRequestError('network')
        } finally {
            clearTimeout(timer)
            if (current()) delete controllers[key]
        }
    }
    function loadAll() { return Promise.all(analysisBlockKeys.map(key => load(key))) }
    function setSatelliteEnabled(enabled: boolean) {
        if (satelliteEnabled === enabled) return
        satelliteEnabled = enabled
        if (!enabled) invalidate('satellite')
    }

    function cancelLoading() {
        for (const key of analysisBlockKeys) {
            if (blocks[key].phase !== 'loading') continue
            const ready = blocks[key].response?.blocks[key]?.status === 'READY'
            invalidate(key, ready)
            if (ready) blocks[key].phase = 'ready'
        }
    }
    function retireSelection() {
        if (input.value?.analysis_version === 2) {
            input.value = { ...input.value, place: { kind: 'address', selection_token: '' } }
            for (const key of analysisBlockKeys) {
                epochs[key]++; controllers[key]?.abort(); delete controllers[key]
                if (blocks[key].phase === 'loading') {
                    blocks[key].phase = 'error'
                    blocks[key].error = new ApiRequestError('http', 410, 'SNAPSHOT_EXPIRED', null, 'Выберите место заново.')
                }
            }
        }
    }
    function dispose() {
        disposed = true
        for (const key of analysisBlockKeys) invalidate(key)
        map.value = null
    }
    onBeforeUnmount(dispose)
    return { input, blocks, map, setInput, load, loadAll, setSatelliteEnabled, cancelLoading, dispose, retireSelection }
}
