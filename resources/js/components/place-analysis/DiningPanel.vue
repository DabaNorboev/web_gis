<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import type { DiningData, DiningPlace } from '@/types/placeAnalysis'
import { diningSummary } from '@/utils/dining'

const props = defineProps<{ data: DiningData }>()
const emit = defineEmits<{ layer: [DiningPlace[] | null] }>()
const kind = ref('')
const cuisine = ref('')
const options = computed(() => diningSummary(props.data.places))
const prices = computed(() => [...new Set(props.data.places.map(p => p.price))].sort((a, b) => a - b))
const last = computed(() => prices.value.length - 1)
const low = ref(0)
const high = ref(last.value)
watch(prices, () => {
    low.value = 0
    high.value = last.value
})
const rubles = new Intl.NumberFormat('ru-RU', { style: 'currency', currency: 'RUB', minimumFractionDigits: 0 })
const minimum = computed(() => prices.value[low.value]!)
const maximum = computed(() => prices.value[high.value]!)
const filtered = computed(() => props.data.places.filter(p =>
    (!kind.value || p.kind === kind.value) && (!cuisine.value || p.cuisine === cuisine.value)
    && p.price >= minimum.value && p.price <= maximum.value))
const summary = computed(() => diningSummary(filtered.value))
watch(filtered, places => emit('layer', places))
onBeforeUnmount(() => emit('layer', null))
</script>

<template>
    <section class="pa-dining pa-dining--filters" aria-label="Фильтры общепита">
        <div class="pa-dining__stats" role="status">
            <strong v-if="!data.places.length">В источнике нет заведений для этого круга</strong>
            <strong v-else-if="!filtered.length">Нет совпадений</strong>
            <strong v-else-if="filtered.length === data.places.length">Заведений {{ filtered.length }}</strong>
            <strong v-else>Подходит {{ filtered.length }} из {{ data.places.length }}</strong>
            <span v-if="summary.median !== null">Медиана <b>{{ rubles.format(summary.median) }}</b></span>
        </div>
        <strong v-if="data.coverage !== 'COVERED'">Покрытие всего круга не подтверждено.</strong>
        <template v-if="data.places.length">
            <div class="pa-dining__fields">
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
            </div>
            <template v-if="last > 0">
                <div class="pa-dining__stats">
                    <span>Чек</span>
                    <b>{{ minimum === maximum ? rubles.format(minimum) : minimum.toLocaleString('ru-RU') + ' – ' + rubles.format(maximum) }}</b>
                </div>
                <div class="pa-dining__range" :style="{ '--low': low / last, '--high': high / last }">
                    <input v-model.number="low" type="range" min="0" :max="high"
                        aria-label="Минимальный чек" :aria-valuetext="rubles.format(minimum)">
                    <input v-model.number="high" type="range" :min="low" :max="last"
                        aria-label="Максимальный чек" :aria-valuetext="rubles.format(maximum)">
                </div>
            </template>
        </template>
    </section>
</template>
