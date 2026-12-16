import { computed, ref, watch } from 'vue'
import type { DateSwipeOverlay } from './useMapSatellite'
import type { SatelliteData } from '@/types/placeAnalysis'

export function useSatelliteDateSwipe(catalog: () => SatelliteData | null, valid: () => boolean) {
    const earlierChoice = ref('')
    const laterChoice = ref('')
    const enabled = ref(false)
    const position = ref(50)
    const days = computed(() => catalog()?.available_dates.map(item => item.date).sort() ?? [])
    const earlier = computed(() => days.value.includes(earlierChoice.value) ? earlierChoice.value : days.value[0] ?? '')
    const later = computed(() => days.value.includes(laterChoice.value) && laterChoice.value > earlier.value
        ? laterChoice.value : days.value.at(-1) ?? '')
    const pair = computed(() => catalog()?.date_comparisons?.find(item => item.earlier === earlier.value && item.later === later.value) ?? null)
    const left = computed(() => catalog()?.ndvi_rasters?.find(item => item.date === earlier.value)?.raster)
    const right = computed(() => catalog()?.ndvi_rasters?.find(item => item.date === later.value)?.raster)
    const available = computed(() => earlier.value < later.value && !!left.value && !!right.value)
    const overlay = computed<DateSwipeOverlay | null>(() => enabled.value && valid() && available.value && left.value && right.value
        ? { left: left.value, right: right.value, fraction: position.value / 100 }
        : null)

    function setDate(side: 'earlier' | 'later', date: string) {
        if (!days.value.includes(date)) return
        if (side === 'earlier' && date < later.value) earlierChoice.value = date
        if (side === 'later' && date > earlier.value) laterChoice.value = date
    }
    function reset() {
        enabled.value = false
        earlierChoice.value = laterChoice.value = ''
        position.value = 50
    }
    watch(valid, current => { if (!current) enabled.value = false })

    return { earlier, later, pair, available, overlay, enabled, position, setDate, reset }
}
