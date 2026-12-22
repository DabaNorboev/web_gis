<script setup lang="ts">
import { nextTick, useTemplateRef } from 'vue'
import { Settings } from '@lucide/vue'
import type { SiteTheme } from '@/composables/useSiteTheme'

const open = defineModel<boolean>('open', { required: true })
const siteTheme = defineModel<SiteTheme>('theme', { required: true })
const groupPois = defineModel<boolean>('groupPois', { required: true })
const placeComparisonEnabled = defineModel<boolean>('comparison', { required: true })
defineProps<{ vegetationEnabled: boolean }>()
const emit = defineEmits<{ vegetation: [enabled: boolean] }>()
const settingsButton = useTemplateRef<HTMLButtonElement>('preferencesButton')
const vegetationToggle = useTemplateRef<HTMLInputElement>('vegetationToggle')

function openVegetationSettings() {
    open.value = true
    void nextTick(() => vegetationToggle.value?.focus())
}

function close(event: KeyboardEvent) {
    if (!open.value) return
    open.value = false
    settingsButton.value?.focus()
    event.stopPropagation()
}

defineExpose({ openVegetationSettings })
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
            <h2>Обзор места</h2>
            <label class="pa-layer-row">
                <input v-model="placeComparisonEnabled" type="checkbox">
                <span>Сравнение мест</span>
            </label>
            <label class="pa-layer-row">
                <input v-model="groupPois" type="checkbox">
                <span>Группировать объекты на карте</span>
            </label>
            <h2>Дополнительные данные</h2>
            <label class="pa-layer-row">
                <input ref="vegetationToggle" type="checkbox" :checked="vegetationEnabled" aria-describedby="pa-vegetation-hint"
                    @change="emit('vegetation', ($event.target as HTMLInputElement).checked)">
                <span>Показывать растительность (NDVI)</span>
            </label>
            <p id="pa-vegetation-hint">NDVI показывает, где на снимках Sentinel-2 заметнее растительность. Снег и облака могут искажать значения.</p>
        </section>
    </div>
</template>
