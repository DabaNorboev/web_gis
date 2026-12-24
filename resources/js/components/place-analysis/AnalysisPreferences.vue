<script setup lang="ts">
import { useTemplateRef } from 'vue'
import { defaultRadiusOptions, standardRadius } from '@/composables/useAnalysisPreferences'
import { Settings } from '@lucide/vue'
import type { SiteTheme } from '@/composables/useSiteTheme'

const open = defineModel<boolean>('open', { required: true })
const siteTheme = defineModel<SiteTheme>('theme', { required: true })
const groupPois = defineModel<boolean>('groupPois', { required: true })
const placeComparisonEnabled = defineModel<boolean>('comparison', { required: true })
const defaultRadius = defineModel<number>('defaultRadius', { required: true })
defineProps<{ comparing: boolean }>()
const settingsButton = useTemplateRef<HTMLButtonElement>('preferencesButton')

function restoreDefaults() {
    siteTheme.value = 'system'
    defaultRadius.value = standardRadius
    groupPois.value = true
    placeComparisonEnabled.value = false
}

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
            <h2>Анализ территории</h2>
            <label class="pa-preference-theme">
                <span>Радиус по умолчанию</span>
                <select v-model="defaultRadius" aria-describedby="pa-radius-hint">
                    <option v-for="value in defaultRadiusOptions" :key="value" :value="value">{{ value }} м</option>
                </select>
            </label>
            <p id="pa-radius-hint">Применяется при выборе нового места.</p>
            <h2>Карта</h2>
            <label class="pa-layer-row">
                <input v-model="groupPois" type="checkbox">
                <span>Группировать объекты на карте</span>
            </label>
            <h2>Дополнительно</h2>
            <label class="pa-layer-row">
                <input v-model="placeComparisonEnabled" type="checkbox">
                <span>Сравнение мест</span>
            </label>
            <button type="button" class="pa-outline pa-reset-preferences" :disabled="comparing" @click="restoreDefaults">
                Восстановить настройки
            </button>
            <p v-if="comparing">Для сброса завершите сравнение.</p>
        </section>
    </div>
</template>
