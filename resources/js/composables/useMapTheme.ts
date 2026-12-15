import { readonly, onMounted, onBeforeUnmount, ref } from 'vue'
import { defaultMapTheme, mapThemeStorageKey, parseMapTheme, type MapTheme } from '@/utils/mapTheme'

const selectedTheme = ref<MapTheme>(defaultMapTheme)
let initialized = false
export function useMapTheme() {
    function restore() {
        try {
            const saved = window.localStorage.getItem(mapThemeStorageKey)
            selectedTheme.value = parseMapTheme(saved)
        } catch { /* Private browser storage may be disabled. */ }
    }
    function setTheme(value: MapTheme) {
        selectedTheme.value = value
        try {
            window.localStorage.setItem(mapThemeStorageKey, value)
        } catch { /* The current session still works. */ }
    }
    function storage(event: StorageEvent) { if (event.key === mapThemeStorageKey || event.key === null) restore() }
    onMounted(() => { if (!initialized) { restore(); initialized = true }; window.addEventListener('storage', storage) })
    onBeforeUnmount(() => window.removeEventListener('storage', storage))
    return { theme: readonly(selectedTheme), setTheme }
}
