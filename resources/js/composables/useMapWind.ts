import { computed, ref, shallowRef, watch, type Ref } from 'vue'
import { ApiRequestError, requestWithinBudget } from '@/api/errors'
import { fetchCurrentWeather, fetchStationSide, fetchWindRose, type StationLink } from '@/api/weather'

const WIND_REQUEST_TIMEOUT_MS = 8_000

export type WindResource<T> =
    | { phase: 'idle' | 'loading' | 'disabled' | 'error' }
    | { phase: 'ready'; data: T }

function useWindResource<Key, Data>(key: Readonly<Ref<Key | null>>, load: (key: Key, signal: AbortSignal) => Promise<Data>) {
    const state = shallowRef<WindResource<Data>>({ phase: 'idle' })
    const attempt = ref(0)
    watch([key, attempt], async ([value], _previous, cleanup) => {
        if (value === null) {
            state.value = { phase: 'idle' }
            return
        }
        const request = new AbortController()
        let stale = false
        cleanup(() => {
            stale = true
            request.abort()
        })
        state.value = { phase: 'loading' }
        try {
            const data = await requestWithinBudget(request, WIND_REQUEST_TIMEOUT_MS, signal => load(value, signal))
            if (!stale) state.value = { phase: 'ready', data }
        } catch (error) {
            if (!stale) {
                state.value = { phase: error instanceof ApiRequestError && error.code === 'WEATHER_DISABLED' ? 'disabled' : 'error' }
            }
        }
    }, { flush: 'sync', immediate: true })
    return { state, retry: () => { attempt.value++ } }
}

export function useMapWind(enabled: Readonly<Ref<boolean>>, link: Readonly<Ref<StationLink | null>>, currentEnabled = enabled) {
    const roseOpen = ref(false)
    watch(enabled, value => { if (!value) roseOpen.value = false }, { flush: 'sync' })
    const current = useWindResource(computed(() => currentEnabled.value ? true : null), (_, signal) => fetchCurrentWeather(signal))
    const rose = useWindResource(computed(() => enabled.value && roseOpen.value ? true : null), (_, signal) => fetchWindRose(signal))
    const direction = computed(() => current.state.value.phase === 'ready' ? current.state.value.data.wind_direction_deg : null)
    const station = useWindResource(computed(() => {
        if (!enabled.value || !link.value || direction.value === null) return null
        return { link: link.value, direction: direction.value }
    }), ({ link, direction }, signal) => fetchStationSide(link, direction, signal))
    return { roseOpen, current, rose, stationSide: computed(() => station.state.value.phase === 'ready' ? station.state.value.data : null) }
}
