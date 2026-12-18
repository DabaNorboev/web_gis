import { computed, ref, watch, type Ref } from 'vue'
import type { DateSwipeOverlay } from './useMapSatellite'
import type { useAnalysisMapData } from './useAnalysisMapData'

// A is the ordinary observation. B is a view of the same validated circle catalog.
export function useSatelliteDateSwipe(
    { satelliteData, comparisonSatelliteCatalog }: Pick<ReturnType<typeof useAnalysisMapData>, 'satelliteData' | 'comparisonSatelliteCatalog'>,
    valid: () => boolean,
    dateA: Ref<string>, chooseDate: (date: string) => void) {
    const dateB = ref('')
    const position = ref(50)
    // During a date change the selectors retain the catalog for this circle.
    // Results and raster layers still require the current response.
    const days = computed(() => comparisonSatelliteCatalog.value?.available_dates.map(item => item.date) ?? [])
    const pair = computed(() => {
        const [earlier, later] = [dateA.value, dateB.value].sort()
        const result = satelliteData.value?.date_comparisons?.find(item => item.earlier === earlier && item.later === later)
        if (!result) return null
        const direct = dateA.value === earlier
        return { common_pixels: result.common_pixels, common_fraction: result.common_fraction,
            meanA: direct ? result.earlier_mean_ndvi : result.later_mean_ndvi,
            meanB: direct ? result.later_mean_ndvi : result.earlier_mean_ndvi,
            delta_ndvi: direct || result.delta_ndvi === null ? result.delta_ndvi : -result.delta_ndvi }
    })
    const left = computed(() => satelliteData.value?.ndvi_rasters?.find(item => item.date === dateA.value)?.raster)
    const right = computed(() => satelliteData.value?.ndvi_rasters?.find(item => item.date === dateB.value)?.raster)
    const available = computed(() => !!left.value && !!right.value && dateA.value !== dateB.value)
    const overlay = computed<DateSwipeOverlay | null>(() => valid() && available.value && left.value && right.value
        ? { left: left.value, right: right.value, fraction: position.value / 100 } : null)

    function setDateB(date: string) {
        if (date && (!days.value.includes(date) || !days.value.includes(dateA.value) || date === dateA.value)) return
        const startChronologically = !dateB.value && date !== '' && date < dateA.value
        dateB.value = date
        if (startChronologically) swap()
        position.value = 50
    }
    function swap() {
        if (!days.value.includes(dateB.value) || !days.value.includes(dateA.value)) return
        const previous = dateA.value
        const next = dateB.value
        chooseDate(next)
        if (dateA.value === next) dateB.value = previous
    }
    watch([satelliteData, dateA], ([data, date]) => {
        if (data && (!date || dateB.value === date || !days.value.includes(dateB.value))) dateB.value = ''
    })
    return { dateB, pair, available, overlay, position, setDateB, swap }
}
