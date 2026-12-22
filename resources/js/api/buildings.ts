import { buildingCategories, type BuildingResponse, type BuildingScope } from '@/utils/buildingMap'
import { ApiRequestError, requestJson, requestWithinBudget } from './errors'

export function fetchBuildings(scope: BuildingScope, controller: AbortController, timeoutMs: number) {
    return requestWithinBudget(controller, timeoutMs, async signal => {
        const body = await requestJson('/api/v1/place-analysis/buildings', {
            method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
            body: JSON.stringify(scope), signal, cache: 'no-store', referrerPolicy: 'no-referrer',
        }) as BuildingResponse
        if (body?.geometry?.type !== 'FeatureCollection' || !Array.isArray(body.geometry.features)
            || body.scope !== scope.scope || !Number.isSafeInteger(body.found) || body.found < 0 || !body.counts
            || !Number.isSafeInteger(body.snapshot_id) || body.snapshot_id <= 0 || typeof body.map_limited !== 'boolean'
            || typeof body.counts !== 'object' || Array.isArray(body.counts)
            || Object.keys(body.counts).some(key => !Object.hasOwn(buildingCategories, key))
            || body.geometry.features.some(feature => !Object.hasOwn(body.counts, feature?.properties?.category))
            || Object.values(body.counts).some(count => !Number.isSafeInteger(count) || count < 0)
            || Object.values(body.counts).reduce((sum, count) => sum + count, 0) !== body.found
            || !['COVERED', 'PARTIAL', 'OUTSIDE', 'UNKNOWN'].includes(body.coverage)
            || body.total !== (body.coverage === 'COVERED' ? body.found : null)) {
            throw new ApiRequestError('invalid_response')
        }
        return body
    })
}
