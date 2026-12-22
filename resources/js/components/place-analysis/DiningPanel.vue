<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import type { DiningData, DiningPlace } from '@/types/placeAnalysis'
import { diningSummary } from '@/utils/dining'
import { comparisonDistanceLabel } from '@/utils/placeComparisonSummary'

const props = defineProps<{ data: DiningData }>()
const emit = defineEmits<{ layer: [DiningPlace[] | null]; focus: [DiningPlace] }>()
const kind = ref('')
const cuisine = ref('')
const budget = ref<number | ''>('')
const visible = ref(false)
const filtered = computed(() => props.data.places.filter(p =>
    (!kind.value || p.kind === kind.value) && (!cuisine.value || p.cuisine === cuisine.value)
    && (budget.value === '' || p.price <= budget.value)))
const options = computed(() => diningSummary(props.data.places))
const summary = computed(() => diningSummary(filtered.value))
watch([visible, filtered], () => emit('layer', visible.value ? filtered.value : null))
onBeforeUnmount(() => emit('layer', null))
function focus(place: DiningPlace) {
    visible.value = true
    emit('focus', place)
}
</script>

<template>
    <details class="pa-dining">
        <summary>Общепит и цены · найдено {{ data.places.length }}</summary>
        <div class="pa-dining__body">
            <small>ИАР М. Золотухиной · © OpenStreetMap contributors · дополнено по 2ГИС.
                Полнота и дата цен неизвестны. Чеки могли измениться.</small>
            <strong v-if="data.coverage !== 'COVERED'">Покрытие всего круга не подтверждено.</strong>
            <template v-if="data.places.length">
                <label>Тип
                    <select v-model="kind" class="pa-outline">
                        <option value="">Все типы</option>
                        <option v-for="[name, n] in options.kinds" :key="name" :value="name">{{ name }} · {{ n }}</option>
                    </select>
                </label>
                <label>Кухня
                    <select v-model="cuisine" class="pa-outline">
                        <option value="">Все кухни</option>
                        <option v-for="[name, n] in options.cuisines" :key="name" :value="name">{{ name }} · {{ n }}</option>
                    </select>
                </label>
                <label>Чек до, ₽ <input v-model.number="budget" class="pa-outline" type="number" min="0" placeholder="Без лимита"></label>
                <label><input v-model="visible" type="checkbox"> Показать общепит на карте</label>
                <div role="status">
                    <template v-if="summary.median !== null">
                        <strong>Медиана чека {{ summary.median }} ₽</strong>
                        <div v-if="summary.min !== summary.max">От {{ summary.min }} до {{ summary.max }} ₽</div>
                        <div v-if="filtered.length < data.places.length">По фильтрам {{ filtered.length }} из {{ data.places.length }}</div>
                    </template>
                    <span v-else>По фильтрам нет совпадений. Измените тип, кухню или лимит чека.</span>
                </div>
                <details v-if="filtered.length">
                    <summary>Заведения по расстоянию по прямой</summary>
                    <button v-for="p in filtered" :key="p.id" type="button" class="pa-dining__item" @click="focus(p)">
                        <strong>{{ p.name }} · {{ p.price }} ₽</strong>
                        <span>{{ p.kind }} · {{ p.cuisine }} кухня · {{ comparisonDistanceLabel(p.distance_m) }}</span>
                    </button>
                </details>
            </template>
        </div>
    </details>
</template>
