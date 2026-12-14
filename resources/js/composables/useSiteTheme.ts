import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'

export type SiteTheme = 'system' | 'light' | 'dark'

const storageKey = 'placelens:site-theme:v1'

function readTheme(): SiteTheme {
    try {
        const saved = localStorage.getItem(storageKey)
        if (saved === 'light' || saved === 'dark') return saved
    } catch {
        // Theme selection still works for the current page.
    }
    return 'system'
}

export function useSiteTheme() {
    const media = window.matchMedia('(prefers-color-scheme: dark)')
    const systemDark = ref(media.matches)
    const siteTheme = ref(readTheme())
    const colorScheme = computed(() => siteTheme.value === 'system'
        ? (systemDark.value ? 'dark' : 'light')
        : siteTheme.value)

    watch(colorScheme, (scheme) => {
        document.documentElement.dataset.siteTheme = scheme
        document.documentElement.classList.toggle('dark', scheme === 'dark')
        document.querySelector('meta[name="theme-color"]')
            ?.setAttribute('content', scheme === 'dark' ? '#17231e' : '#2d6450')
    }, { immediate: true })

    watch(siteTheme, (mode) => {
        try {
            localStorage.setItem(storageKey, mode)
        } catch {
            // Theme selection still works for the current page.
        }
    })

    function updateSystemTheme(event: MediaQueryListEvent) {
        systemDark.value = event.matches
    }

    onMounted(() => media.addEventListener('change', updateSystemTheme))
    onBeforeUnmount(() => media.removeEventListener('change', updateSystemTheme))

    return { siteTheme, colorScheme }
}
