<script setup lang="ts">
import { ref, useTemplateRef } from 'vue'
import { SlidersHorizontal } from '@lucide/vue'

type Mode = 'local' | 'geoapify'
const props = defineProps<{ searchMode: Mode }>()
const emit = defineEmits<{ select: [Mode] }>()
const searchModeOpen = ref(false)
const searchModeToggle = useTemplateRef<HTMLButtonElement>('searchModeToggle')

function dismiss() {
    searchModeOpen.value = false
}
function closeSearchMode() {
    dismiss()
    searchModeToggle.value?.focus()
}
function leaveSearchMode(event: FocusEvent) {
    if (!(event.relatedTarget instanceof Node) || !(event.currentTarget as HTMLElement).contains(event.relatedTarget)) dismiss()
}
function select(mode: Mode) {
    if (mode === props.searchMode) return closeSearchMode()
    dismiss()
    emit('select', mode)
}
defineExpose({ dismiss })
</script>

<template>
    <div class="pa-search-mode" @focusout="leaveSearchMode"
        @keydown.esc.stop="closeSearchMode">
        <button ref="searchModeToggle" class="pa-search-mode__toggle" type="button" aria-label="Режим поиска"
            :title="searchMode === 'local' ? 'Режим поиска · локальный' : 'Режим поиска · Geoapify'"
            :class="{ 'is-external': searchMode === 'geoapify' }" :aria-expanded="searchModeOpen"
            aria-controls="pa-search-mode-options" @click="searchModeOpen = !searchModeOpen">
            <SlidersHorizontal :size="17" aria-hidden="true" />
        </button>
        <div v-show="searchModeOpen" id="pa-search-mode-options" class="pa-search-mode__options" role="group" aria-label="Поиск адреса">
            <button class="pa-outline" type="button" :aria-pressed="searchMode === 'local'" @click="select('local')">Локальный поиск</button>
            <button class="pa-outline" type="button" :aria-pressed="searchMode === 'geoapify'" @click="select('geoapify')">Через интернет (Geoapify)</button>
        </div>
    </div>
</template>
