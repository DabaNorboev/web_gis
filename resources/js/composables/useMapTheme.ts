import { computed, onMounted, onBeforeUnmount, ref, type Ref } from 'vue'
import { mapThemes, mapThemeStorageKey, type MapTheme } from '@/utils/mapTheme'

const selectedTheme = ref<MapTheme | null>(null)
let initialized = false
export function useMapTheme(siteScheme?: Readonly<Ref<'light' | 'dark'>>) {
    const theme = computed(() => selectedTheme.value ?? siteScheme?.value ?? 'light')
    function restore() {
        try {
            const saved = window.localStorage.getItem(mapThemeStorageKey)
            selectedTheme.value = saved === 'streets' ? 'light' : mapThemes.find(({ key }) => key === saved)?.key ?? null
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
    return { theme, setTheme }
}
