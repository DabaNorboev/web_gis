<script setup lang="ts">
import { useTemplateRef } from 'vue'
import { Settings } from '@lucide/vue'
import type { SiteTheme } from '@/composables/useSiteTheme'

const open = defineModel<boolean>('open', { required: true })
const siteTheme = defineModel<SiteTheme>('theme', { required: true })
const settingsButton = useTemplateRef<HTMLButtonElement>('preferencesButton')

function close(event: KeyboardEvent) {
    if (!open.value) return
    open.value = false
    settingsButton.value?.focus()
    event.stopPropagation()
}
</script>

<template>
    <div class="pa-preferences-control" @keydown.esc="close">
        <button ref="preferencesButton" class="pa-outline pa-preferences-button pa-header-action" type="button" aria-label="Настройки" title="Настройки"
            :aria-expanded="open" aria-controls="pa-preferences" @click="open = !open">
            <Settings :size="18" aria-hidden="true" /><span>Настройки</span>
        </button>
        <section v-show="open" id="pa-preferences" class="pa-preferences" aria-label="Настройки PlaceLens">
            <h2>Внешний вид</h2>
            <label class="pa-preference-theme">
                <span>Тема сайта</span>
                <select v-model="siteTheme">
                    <option value="system">Системная</option>
                    <option value="light">Светлая</option>
                    <option value="dark">Тёмная</option>
                </select>
            </label>
        </section>
    </div>
</template>
