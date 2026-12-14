import { ref, watch } from 'vue'

function analysisPreference(key: string, fallback: boolean) {
    const value = ref(fallback)
    try {
        const stored = window.localStorage.getItem(key)
        if (stored === 'true' || stored === 'false') value.value = stored === 'true'
    } catch { /* Storage may be blocked. */ }
    watch(value, enabled => {
        try { window.localStorage.setItem(key, String(enabled)) } catch { /* Keep the preference for this page. */ }
    }, { flush: 'sync' })
    return value
}

export function useAnalysisPreferences() {
    const vegetationEnabled = analysisPreference('placelens:vegetation:v1', false)
    const placeComparisonEnabled = analysisPreference('placelens:place-comparison:v1', false)
    return { vegetationEnabled, placeComparisonEnabled }
}

export function useBuildingPreferences() {
    const categorizedBuildingsEnabled = analysisPreference('placelens:buildings:v1', false)
    const buildingShadowsEnabled = analysisPreference('placelens:building-shadows:v1', false)
    return { categorizedBuildingsEnabled, buildingShadowsEnabled }
}
