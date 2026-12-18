<script setup lang="ts">
import { useTemplateRef } from 'vue'
import { MapPin, Pencil, Search } from '@lucide/vue'
import type { ComparisonColumn } from './comparisonColumn'

defineProps<{
    column: Pick<ComparisonColumn, 'side' | 'index' | 'letter' | 'name' | 'label' | 'coordinates' | 'radius'>
    paired: boolean
    choosing: boolean
    sharedZone: boolean
}>()
const emit = defineEmits<{
    rename: [string]
    choose: ['address' | 'point']
    'show-place': []
}>()
const editor = useTemplateRef<HTMLDetailsElement>('editor')
const renameForm = useTemplateRef<HTMLFormElement>('renameForm')

function renamePlace(event: SubmitEvent) {
    const input = new FormData(event.currentTarget as HTMLFormElement).get('name')
    if (typeof input === 'string') emit('rename', input.trim())
    if (editor.value) {
        editor.value.open = false
        editor.value.querySelector('summary')?.focus()
    }
}

function choose(mode: 'address' | 'point') {
    if (editor.value) editor.value.open = false
    emit('choose', mode)
}
</script>

<template>
    <div class="pa-comparison__place-card">
        <div v-if="column.label" class="pa-comparison__place pa-comparison__place-selected"
            role="group" :aria-label="`Место ${column.letter}: ${column.name || column.label}${column.coordinates ? ' · ' + column.coordinates : ''}`">
            <div class="pa-comparison__place-identity">
                <div class="pa-comparison__place-title">
                    <span class="pa-comparison-badge" :class="{ 'is-b': column.index === 1 }" aria-hidden="true">{{ column.letter }}</span>
                    <strong>{{ column.name || column.label }}</strong>
                </div>
                <small v-if="column.name && column.name !== column.label">{{ column.label }}</small>
                <small v-if="column.coordinates">{{ column.coordinates }}</small>
            </div>
            <small v-if="!sharedZone && column.radius !== null">Радиус {{ column.letter }} · {{ column.radius }} м</small>
            <div class="pa-comparison__place-meta">
                <button type="button" class="pa-outline pa-comparison__place-map"
                    :aria-label="`Показать место ${column.letter} на карте`" :disabled="choosing" @click="emit('show-place')">
                    <MapPin :size="14" aria-hidden="true" /> На карте
                </button>
                <details ref="editor" name="pa-comparison-controls" class="pa-comparison__menu pa-comparison__place-editor"
                    @toggle="!editor?.open && renameForm?.reset()"
                    :class="{ 'pa-comparison__menu--end': !paired || column.index === 1 }">
                    <summary class="pa-outline" :aria-label="`Редактировать место ${column.letter}`" title="Редактировать место">
                        <Pencil :size="16" aria-hidden="true" />
                    </summary>
                    <div class="pa-comparison__options pa-comparison__place-options">
                        <button type="button" class="pa-outline" @click="choose('address')">
                            <Search :size="16" aria-hidden="true" />Заменить адресом
                        </button>
                        <button type="button" class="pa-outline" @click="choose('point')">
                            <MapPin :size="16" aria-hidden="true" />Заменить точкой на карте
                        </button>
                        <form ref="renameForm" class="pa-comparison__rename" @submit.prevent="renamePlace">
                            <label :for="`pa-compare-name-${column.side}`">Название места {{ column.letter }}</label>
                            <input :id="`pa-compare-name-${column.side}`" name="name" type="text" maxlength="80"
                                :defaultValue="column.name" :placeholder="column.label">
                            <button type="submit" class="pa-outline">Сохранить</button>
                        </form>
                    </div>
                </details>
            </div>
        </div>
        <div v-else class="pa-comparison__place pa-comparison__place-empty" role="group" :aria-label="`Место ${column.letter}`">
            <div class="pa-comparison__place-title">
                <span class="pa-comparison-badge" :class="{ 'is-b': column.index === 1 }" aria-hidden="true">{{ column.letter }}</span>
                <strong>Выберите место {{ column.letter }}</strong>
            </div>
            <div v-if="!choosing" class="pa-comparison__place-actions">
                <button type="button" class="pa-outline pa-comparison__choose-address" @click="choose('address')">
                    <Search :size="16" aria-hidden="true" />Указать адрес
                </button>
                <button type="button" class="pa-outline" aria-label="Выбрать на карте" @click="choose('point')">
                    <MapPin :size="16" aria-hidden="true" />На карте
                </button>
            </div>
        </div>
    </div>
</template>
