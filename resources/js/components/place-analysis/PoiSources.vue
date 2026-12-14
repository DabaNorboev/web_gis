<script setup lang="ts">
import { computed } from 'vue'
import { ChevronRight } from '@lucide/vue'
import { categoryMeta, categoryOrder, type PoiCategory } from '@/place-analysis'
import type { AnalysisPoi } from '@/types/placeAnalysis'
import { formatObservationDate } from '@/utils/satellite'

const props = defineProps<{ items: readonly AnalysisPoi[] }>()
function sourceDate(item: AnalysisPoi) {
    for (const value of [item.source_version, item.source_updated_at]) {
        const iso = value?.match(/^\d{4}-\d{2}-\d{2}(?=$|[T ])/)
        const compact = value?.match(/^(\d{4})(\d{2})(\d{2})(?=$|T)/)
        const date = iso?.[0] ?? (compact && `${compact[1]}-${compact[2]}-${compact[3]}`)
        if (date && Number.isFinite(Date.parse(date))) return formatObservationDate(date)
    }
    return null
}
const sources = computed(() => {
    const groups = new Map<string, Map<string, { item: AnalysisPoi; categories: Set<PoiCategory> }>>()
    for (const item of props.items) {
        const snapshots = groups.get(item.source) ?? new Map()
        const key = JSON.stringify([item.dataset_import_id, item.source_version, item.source_updated_at, item.source_url])
        const snapshot = snapshots.get(key) ?? { item, categories: new Set<PoiCategory>() }
        snapshot.categories.add(item.category)
        snapshots.set(key, snapshot)
        groups.set(item.source, snapshots)
    }
    const categoryNames = (categories: Set<PoiCategory>) => categoryOrder.filter(key => categories.has(key))
        .map(key => categoryMeta[key].label).join(', ')
    return [...groups].map(([source, snapshots]) => {
        const categories = new Set([...snapshots.values()].flatMap(snapshot => [...snapshot.categories]))
        const datasets = [...snapshots].map(([key, { item, categories }]) => ({
            key, categories: categoryNames(categories), date: sourceDate(item), id: item.dataset_import_id,
            version: item.source_version ?? item.source_updated_at, url: item.source_url,
        }))
        const dates = new Set(datasets.map(dataset => dataset.date))
        const commonDate = dates.size === 1 ? datasets[0]?.date : null
        return { source, datasets, categories: categoryNames(categories),
            dateLabel: commonDate ? `Версия от ${commonDate}` : dates.size > 1 ? 'Даты по наборам' : 'Дата версии неизвестна',
            showDatasetDates: dates.size > 1 }
    })
})
</script>

<template>
    <details v-if="sources.length" class="pa-sources">
        <summary>Источники данных</summary>
        <details v-for="source in sources" :key="source.source" class="pa-source-group">
            <summary>
                <ChevronRight :size="14" aria-hidden="true" />
                <span>
                    <span class="pa-source-group__heading">
                        <strong>{{ source.source === 'official-stops' ? 'Официальные остановки' : source.source }}</strong>
                        <span>{{ source.dateLabel }}</span>
                    </span>
                    <span>{{ source.source === 'official-stops' ? '24bpd' : source.categories }}</span>
                </span>
            </summary>
            <ul class="pa-source-datasets">
                <li v-for="dataset in source.datasets" :key="dataset.key">
                    <strong>{{ dataset.categories }}</strong> · {{ dataset.id === null ? 'снимок неизвестен' : `снимок №${dataset.id}` }}
                    <div v-if="source.showDatasetDates">{{ dataset.date ? `Версия от ${dataset.date}` : 'Дата версии неизвестна' }}</div>
                    <div v-if="dataset.version">Версия: {{ dataset.version }}</div>
                    <a v-if="dataset.url" :href="dataset.url" target="_blank" rel="noopener noreferrer">Паспорт набора</a>
                </li>
            </ul>
        </details>
    </details>
</template>
