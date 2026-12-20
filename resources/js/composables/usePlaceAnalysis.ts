import { computed, onBeforeUnmount, reactive, readonly, shallowRef } from 'vue'
import { analysisBlockKeys, fetchPlaceAnalysis, normalizeAnalysisInput } from '@/api/placeAnalysis'
import { ApiRequestError, requestWithinBudget } from '@/api/errors'
import type { AnalysisBlockKey, AnalysisRequest, PlaceAnalysisInput, PlaceAnalysisResponse } from '@/types/placeAnalysis'

interface BlockRequest {
    id: string
    kind: AnalysisBlockKey
    revision: number
    radiusM: number
    date: string | null
    startedAt: number
}

function hasTimedOut(request: BlockRequest, timeoutMs: number) {
    return Date.now() - request.startedAt >= timeoutMs
}

export interface AnalysisBlockState {
    request?: BlockRequest | null
    phase: 'idle' | 'stale' | 'loading' | 'ready' | 'unavailable' | 'error'
    response: PlaceAnalysisResponse | null
    retryable?: boolean
    retryBlocked?: boolean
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
export function usePlaceAnalysis(options: { timeoutMs?: number; satelliteEnabled?: boolean; comparison?: boolean } = {}) {
    const input = shallowRef<AnalysisRequest | null>(null)
    const blocks = reactive<Record<AnalysisBlockKey, AnalysisBlockState>>({ poi: empty(), satellite: empty(), air: empty() })
    const map = shallowRef<PlaceAnalysisResponse | null>(null)
    // Comparison can use a current satellite contour while the single-place map waits for POI.
    const comparisonMap = computed(() => {
        const satellite = blocks.satellite.response
        return map.value ?? (satellite?.radius_m === input.value?.radius_m ? satellite : null)
    })
    const cancelledBlocks = shallowRef<readonly AnalysisBlockKey[]>([])
    const revision = shallowRef(0)
    let attempt = 0
    const controllers: Partial<Record<AnalysisBlockKey, AbortController>> = {}
    let resolvedPoint: string | null = null
    let needsRecovery = false
    let disposed = false
    let satelliteEnabled = options.satelliteEnabled ?? true
    let awaitingPoiGeometry = false
    const timeoutMs = options.timeoutMs ?? 20_000

    const waits: Partial<Record<AnalysisBlockKey, ReturnType<typeof setTimeout>>> = {}
    function waitForRetry(key: AnalysisBlockKey, header: string) {
        const deadline = /^\d+$/.test(header) ? Date.now() + Number(header) * 1000 : Date.parse(header)
        function update() {
            const remaining = deadline - Date.now()
            blocks[key].retryBlocked = Number.isFinite(remaining) && remaining > 0
            if (blocks[key].retryBlocked) waits[key] = setTimeout(update, Math.min(remaining, 2_147_483_647))
            else delete waits[key]
        }
        update()
    }

    function invalidate(key: AnalysisBlockKey, preserveResponse = false) {
        clearTimeout(waits[key])
        delete waits[key]
        blocks[key].retryBlocked = false
        blocks[key].retryable = undefined
        blocks[key].request = null
        controllers[key]?.abort()
        delete controllers[key]
        if (cancelledBlocks.value.includes(key)) cancelledBlocks.value = cancelledBlocks.value.filter(block => block !== key)
        Object.assign(blocks[key], { phase: 'idle', error: null, response: preserveResponse ? blocks[key].response : null })
    }
    function setInput(value: PlaceAnalysisInput | null) {
        const next = value === null ? null : normalizeAnalysisInput(value)
        const previous = input.value
        const placeChanged = !previous || !next || placeIdentity(previous) !== placeIdentity(next)
        const radiusChanged = previous?.radius_m !== next?.radius_m
        const contextChanged = placeChanged || radiusChanged
        if (contextChanged && (previous || next)) revision.value++
        const tokenChanged = previous?.analysis_version === 2 && next?.analysis_version === 2
            && JSON.stringify(previous.place) !== JSON.stringify(next.place)
        for (const key of analysisBlockKeys) {
            if (!previous || !next || (radiusChanged && !options.comparison)
                || dependencies(previous, key) !== dependencies(next, key) || tokenChanged && (controllers[key] || blocks[key].error?.code === 'SELECTION_EXPIRED')) {
                const stale = previous && next && contextChanged && !options.comparison && blocks[key].phase !== 'idle'
                const keepSatellite = options.comparison && key === 'satellite' && !placeChanged && radiusChanged && previous?.date === next?.date
                    && blocks.satellite.response?.blocks.satellite?.status === 'READY'
                invalidate(key, keepSatellite)
                if (stale) blocks[key].phase = 'stale'
                if (keepSatellite) blocks.satellite.phase = 'ready'
            }
        }
        if (placeChanged || radiusChanged) {
            map.value = null
            awaitingPoiGeometry = !placeChanged && radiusChanged
        }
        if (placeChanged) { resolvedPoint = null; needsRecovery = false }
        input.value = next
    }
    async function loadOne(key: AnalysisBlockKey, { preserveResponse = false } = {}) {
        if (disposed || blocks[key].retryBlocked || !input.value || key === 'satellite' && !satelliteEnabled) return
        if (input.value.analysis_version === 2 && 'selection_token' in input.value.place && !input.value.place.selection_token) return
        const poi = blocks.poi.response?.blocks.poi
        if (key === 'poi' && poi?.status === 'READY'
            && Object.values(poi.availability_by_category ?? {}).some(item => item?.status === 'ERROR')) preserveResponse = true
        invalidate(key, preserveResponse)
        const snapshot = structuredClone(input.value)
        const request: BlockRequest = {
            id: String(++attempt), kind: key, revision: revision.value, radiusM: snapshot.radius_m,
            date: key === 'satellite' ? snapshot.date : null, startedAt: Date.now(),
        }
        blocks[key].request = request
        const expected = dependencies(snapshot, key)
        const current = () => !disposed && blocks[key].request?.id === request.id
            && (revision.value === request.revision || options.comparison && key === 'air')
            && input.value !== null && dependencies(input.value, key) === expected
        const controller = new AbortController()
        controllers[key] = controller
        blocks[key].phase = 'loading'
        try {
            const response = await requestWithinBudget(controller, timeoutMs, signal => fetchPlaceAnalysis({
                ...(snapshot.analysis_version === 2 ? { analysis_version: 2, expected_place: snapshot.expected_place } : {}),
                place: snapshot.place, radius_m: snapshot.radius_m,
                ...(snapshot.date === null ? {} : { date: snapshot.date }), stations: snapshot.stations, blocks: [key],
            }, signal))
            if (!current()) return
            // A suspended tab can receive a response before its expired timer runs.
            if (hasTimedOut(request, timeoutMs)) throw new ApiRequestError('timeout')
            const origin = JSON.stringify([response.place.point.lon, response.place.point.lat])
            if (resolvedPoint !== null && resolvedPoint !== origin) {
                // A changed resolver point cannot share a circle/results with earlier replies.
                for (const other of analysisBlockKeys) invalidate(other)
                map.value = null
                resolvedPoint = null
                needsRecovery = true
                awaitingPoiGeometry = false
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
            if (block.status !== 'READY') blocks[key].retryable = block.status === 'ERROR'
            blocks[key].phase = block.status === 'READY' ? 'ready' : block.status === 'UNAVAILABLE' ? 'unavailable' : 'error'
        } catch (error) {
            if (!current()) return
            blocks[key].phase = 'error'
            blocks[key].error = error instanceof ApiRequestError ? error : new ApiRequestError('network')
            const status = blocks[key].error.status
            blocks[key].retryable = status === null || status === 408 || status === 429 || status >= 500
            if (error instanceof ApiRequestError && error.status === 429 && error.retryAfter) {
                waitForRetry(key, error.retryAfter.trim())
            }
        } finally {
            if (current()) delete controllers[key]
        }
    }
    function loadAll() {
        needsRecovery = false
        return Promise.all(analysisBlockKeys.map(key => loadOne(key)))
    }
    function load(key: AnalysisBlockKey, options?: { preserveResponse?: boolean }) {
        if (blocks[key].retryable === false && !needsRecovery) return Promise.resolve()
        return needsRecovery ? loadAll() : loadOne(key, options)
    }
    function loadRadiusBlocks() {
        return needsRecovery ? loadAll() : Promise.all([loadOne('poi'), loadOne('satellite')])
    }
    function setSatelliteEnabled(enabled: boolean) {
        if (satelliteEnabled === enabled) return
        satelliteEnabled = enabled
        if (!enabled) invalidate('satellite')
    }

    function cancelLoading() {
        const loading = analysisBlockKeys.filter(key => blocks[key].phase === 'loading')
        if (!loading.length) return
        for (const key of loading) {
            const ready = blocks[key].response?.blocks[key]?.status === 'READY'
            invalidate(key, ready)
            if (ready) blocks[key].phase = 'ready'
        }
        cancelledBlocks.value = [...cancelledBlocks.value, ...loading]
    }
    function retireSelection() {
        if (input.value?.analysis_version === 2) {
            input.value = { ...input.value, place: { kind: 'address', selection_token: '' } }
            for (const key of analysisBlockKeys) {
                if (blocks[key].phase === 'loading') {
                    invalidate(key, true)
                    blocks[key].phase = 'error'
                    blocks[key].retryable = false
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
    return { input, revision: readonly(revision), blocks, map, comparisonMap, cancelledBlocks: readonly(cancelledBlocks), setInput, load, loadAll, loadRadiusBlocks,
        setSatelliteEnabled, cancelLoading, dispose, retireSelection }
}
