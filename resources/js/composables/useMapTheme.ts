import { computed, onMounted, onBeforeUnmount, readonly, ref, type Ref } from 'vue'
import { mapThemes, mapThemeStorageKey, type MapTheme } from '@/utils/mapTheme'

const selectedTheme = ref<MapTheme | null>(null)
let initialized = false
export function useMapTheme(siteScheme?: Readonly<Ref<'light' | 'dark'>>) {
    const theme = computed(() => selectedTheme.value ?? siteScheme?.value ?? 'light')
    function restore() {
        try {
            const saved = window.localStorage.getItem(mapThemeStorageKey)
            selectedTheme.value = mapThemes.find(({ key }) => key === saved)?.key ?? null
        } catch { /* Private browser storage may be disabled. */ }
    }
    function setTheme(value: MapTheme | null) {
        selectedTheme.value = value
        try {
            if (value === null) window.localStorage.removeItem(mapThemeStorageKey)
            else window.localStorage.setItem(mapThemeStorageKey, value)
        } catch { /* The current session still works. */ }
    }
    function storage(event: StorageEvent) { if (event.key === mapThemeStorageKey || event.key === null) restore() }
    onMounted(() => { if (!initialized) { restore(); initialized = true }; window.addEventListener('storage', storage) })
    onBeforeUnmount(() => window.removeEventListener('storage', storage))
    return { theme, selectedTheme: readonly(selectedTheme), setTheme }
}
