import { buildingKeys, defaultBuildings, type BuildingCategory } from '@/utils/buildingMap'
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

export const defaultRadiusOptions = [200, 300, 400, 500, 600, 700, 800, 900, 1000]
export const standardRadius = 500

export function useAnalysisPreferences() {
    const radiusKey = 'placelens:default-radius:v1'
    const defaultRadius = ref(standardRadius)
    try {
        const saved = Number(window.localStorage.getItem(radiusKey))
        if (defaultRadiusOptions.includes(saved)) defaultRadius.value = saved
    } catch { /* Storage may be blocked. */ }
    watch(defaultRadius, value => {
        try { window.localStorage.setItem(radiusKey, String(value)) } catch { /* Keep selection in memory. */ }
    })
    const placeComparisonEnabled = analysisPreference('placelens:place-comparison:v1', false)
    const groupPois = analysisPreference('placelens:group-pois:v1', true)
    return { defaultRadius, placeComparisonEnabled, groupPois }
}

export function useBuildingPreferences() {
    const categorizedBuildingsEnabled = analysisPreference('placelens:buildings:v1', false)
    const buildingShadowsEnabled = analysisPreference('placelens:building-shadows:v1', false)
    const key = 'placelens:building-categories:v1'
    const selectedBuildings = ref<BuildingCategory[]>([...defaultBuildings])
    try {
        const saved = JSON.parse(window.localStorage.getItem(key) ?? 'null')
        if (Array.isArray(saved) && saved.every(item => buildingKeys.includes(item))) {
            selectedBuildings.value = buildingKeys.filter(item => saved.includes(item))
        }
    } catch { /* Storage may be blocked or malformed. */ }
    watch(selectedBuildings, selected => {
        try { window.localStorage.setItem(key, JSON.stringify(selected)) } catch { /* Keep selection in memory. */ }
    })
    return { categorizedBuildingsEnabled, buildingShadowsEnabled, selectedBuildings }
}
