import { fetchBuildings } from '@/api/buildings'
import { ApiRequestError } from '@/api/errors'
import { onBeforeUnmount, ref, shallowRef } from 'vue'
import type { BuildingResponse, BuildingScope } from '@/utils/buildingMap'

export function useBuildingStatistics(timeoutMs = 15_000) {
    const buildingResult = shallowRef<BuildingResponse | null>(null)
    const buildingStatus = ref('')
    const buildingRetryable = ref(false)
    function retryBuildings(sync: () => void) {
        if (!buildingRetryable.value) return
        buildingScopeKey = ''
        sync()
    }
    let buildingRequest: AbortController | null = null
    let buildingDebounce: ReturnType<typeof setTimeout> | undefined
    let buildingScopeKey = ''

    function update(scope: BuildingScope | null, enabled: boolean) {
        const key = scope ? JSON.stringify(scope) : ''
        if (key === buildingScopeKey) {
            if (!key && enabled) buildingStatus.value = 'Ожидание области карты.'
            return
        }
        buildingRetryable.value = false
        buildingScopeKey = key
        clearTimeout(buildingDebounce)
        buildingRequest?.abort()
        buildingRequest = null
        buildingResult.value = null
        buildingStatus.value = scope ? 'Загрузка зданий…' : ''
        if (!scope) return

        buildingDebounce = setTimeout(async () => {
            const request = new AbortController()
            buildingRequest = request
            try {
                const body = await fetchBuildings(scope, request, timeoutMs)
                if (buildingRequest !== request || key !== buildingScopeKey) return
                buildingResult.value = body
                buildingStatus.value = ''
            } catch (error) {
                if (buildingRequest !== request || key !== buildingScopeKey) return
                const failure = error instanceof ApiRequestError ? error : null
                buildingRetryable.value = !failure?.status || failure.status >= 500 || failure.status === 429
                buildingStatus.value = failure?.code === 'BUILDINGS_VIEWPORT_TOO_WIDE' ? 'Приблизьте карту для подсчёта зданий.'
                    : failure?.code === 'BUILDINGS_SNAPSHOT_UNAVAILABLE' ? 'Набор зданий не подключён.'
                    : 'Не удалось получить данные о зданиях.'
            } finally {
                if (buildingRequest === request) buildingRequest = null
            }
        }, 220)
    }

    onBeforeUnmount(() => {
        clearTimeout(buildingDebounce)
        buildingRequest?.abort()
        buildingRequest = null
    })

    return { buildingResult, buildingStatus, buildingRetryable, retryBuildings, update }
}
