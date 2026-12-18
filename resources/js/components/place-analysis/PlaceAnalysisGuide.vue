<script setup lang="ts">
import { computed } from 'vue'
import { coverageReasons } from '@/utils/satellite'
import type { SatelliteCoverage } from '@/types/placeAnalysis'
import AnalysisHelp from './AnalysisHelp.vue'

const props = defineProps<{ topic: 'objects' | 'air' | 'satellite'; coverage?: SatelliteCoverage | null }>()
const reasons = computed(() => coverageReasons(props.coverage ?? null))
</script>

<template>
    <AnalysisHelp class="pa-guide" caption>
        <div class="pa-guide__body">
            <template v-if="topic === 'objects'">
                <h3>Как читать список объектов</h3>
                <p>Выберите строку или метку на карте. Число на общей метке показывает, сколько объектов в группе.</p>
                <p>Расстояние измерено по прямой. Для парка оно может вести к границе территории. Вход и пеший маршрут нужно уточнять отдельно.</p>
            </template>
            <template v-else-if="topic === 'air'">
                <h3>Как читать график воздуха</h3>
                <p>Выберите станцию на карте или в списке. График показывает её почасовые измерения. Для точных значений откройте «Таблицу значений».</p>
                <p>Карта и список показывают PM₂.₅ за один и тот же час в обозначении источника. Часовой пояс измерений неизвестен.</p>
                <figure>
                    <div class="pa-guide__example" aria-hidden="true">
                        <div class="pa-guide__example-cell"><span class="pa-guide__dot"></span></div>
                        <div class="pa-guide__example-cell"><span class="pa-guide__dot is-zero"></span></div>
                        <div class="pa-guide__example-cell"><span class="pa-guide__missing"></span></div>
                        <span>Значение</span><span>Ноль</span><span>Пропуск</span>
                    </div>
                    <figcaption>Условный график. Точка у основания означает измеренный ноль. Линия прерывается в часы без значения. Причины пропусков указаны в таблице.</figcaption>
                </figure>
                <p><strong>PM2,5</strong> — частицы до 2,5 мкм. <strong>PM₁₀</strong> — частицы до 10 мкм, включая более мелкие. Оба показателя измеряются в мкг/м³ — это масса частиц в кубометре воздуха.</p>
                <p>На вертикальном графике последний час сверху. На тепловой карте строки обозначают даты, столбцы — часы источника. Нажмите на дату для просмотра дня или на ячейку для выбора часа. Штриховка означает пропуск.</p>
                <p><strong>Вместе</strong> показывает оба ряда за одни и те же часы на общей шкале.</p>
                <p><strong>Почему станция может быть только в списке?</strong> Для станции без известных координат график доступен из списка.</p>
            </template>
            <template v-else>
                <h3>Как читать снимок и NDVI</h3>
                <p>Выберите дату. «Снимок» покажет спутниковое изображение, а «NDVI» раскрасит его по индексу растительности. Расшифровка цветов выбранного слоя — в легенде карты.</p>
                <figure>
                    <div class="pa-guide__example" aria-hidden="true">
                        <div class="pa-guide__example-cell"><span class="pa-guide__pixel"></span></div>
                        <div class="pa-guide__example-cell"><span class="pa-guide__pixel is-high"></span></div>
                        <div class="pa-guide__example-cell"><span class="pa-guide__missing"></span></div>
                        <span>Ниже</span><span>Выше</span><span>Нет данных</span>
                    </div>
                    <figcaption>Условные пиксели. NDVI изменяется от −1 до 1. По одному значению нельзя определить тип поверхности. Пропуски показаны отдельно от низких значений.</figcaption>
                </figure>
                <p><strong>Средний NDVI</strong> рассчитывается по пригодным пикселям круга и выражается числом от −1 до 1. Процент рядом показывает долю пригодных данных в круге. NDVI сам по себе не показывает долю растительности.</p>
                <p>Маркер показывает среднее за дату А. Доли диапазонов относятся к пригодной площади этой даты. Ширина сегмента не обозначает долю. Граничное значение входит в следующий диапазон, единица — в последний. Выделение фильтрует цвета обеих дат на карте, среднее остаётся прежним.</p>
                <p>Для сравнения двух дат используются только общие пригодные пиксели. Разница Б − А рассчитывается до округления средних и сама по себе не доказывает изменение растительности.</p>
                <p>В режиме изменений порог ε задаёт чувствительность к разнице, а в режиме зон порог T выделяет значения NDVI ≥ T.</p>
                <p>Прозрачные пиксели означают пропуск или исключение, например из-за облаков. При увеличении пиксели становятся крупнее, детализация снимка остаётся прежней.</p>
                <p>В одном пикселе могут смешиваться разные поверхности. Точность маски облаков и теней отдельно не проверялась.</p>
                <template v-if="coverage">
                    <h3>Покрытие круга и причины исключений</h3>
                    <p>В круге {{ coverage.circle_pixels }} пикселей. Подготовлено {{ coverage.prepared_pixels }}, пригодно {{ coverage.usable_pixels }}.</p>
                    <ul v-if="reasons.length" class="pa-sat-reasons">
                        <li v-for="reason in reasons" :key="reason.key"><span>{{ reason.label }}</span><span>{{ reason.count }}</span></li>
                    </ul>
                    <p v-else>Все подготовленные пиксели круга пригодны.</p>
                </template>
            </template>
        </div>
    </AnalysisHelp>
</template>

<style scoped>
.pa-guide { margin-bottom: 6px; color: var(--pa-ink); font-size: 13px; line-height: 1.5; }
.pa-guide :deep(summary) {
    display: inline-flex; align-items: center; gap: 6px; min-height: 44px;
    cursor: pointer; color: var(--pa-accent); font-weight: 650;
}
.pa-guide[open] :deep(summary) { text-decoration: underline; }
.pa-guide__body { padding: 0 12px 12px; }
.pa-guide__body :is(h3, p, figure) { margin: 0 0 8px; }
.pa-guide__body :last-child { margin-bottom: 0; }
.pa-guide figure { padding: 8px; border-radius: 6px; background: var(--pa-surface); }
.pa-guide figcaption { color: var(--pa-muted); font-size: 12px; }
.pa-guide__example {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 2px 4px;
    margin-bottom: 8px;
    text-align: center;
}
.pa-guide__example-cell {
    display: grid;
    height: 26px;
    align-items: end;
    justify-items: center;
    border-bottom: 1px solid var(--pa-border);
}
.pa-guide__dot { width: 7px; height: 7px; border-radius: 50%; margin-bottom: 14px; background: var(--pa-accent); }
.pa-guide__dot.is-zero { margin-bottom: -3px; }
.pa-guide__pixel, .pa-guide__missing { width: 48%; height: 20px; align-self: center; border-radius: 3px; }
.pa-guide__pixel { background: #c8d3d6; }
.pa-guide__pixel.is-high { background: #34734e; }
.pa-guide__missing { border: 1px dashed var(--pa-muted); }
</style>
