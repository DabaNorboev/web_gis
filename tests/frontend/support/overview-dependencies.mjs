import { loadModule } from './vue-component.mjs'

const file = path => new URL('../../../resources/js/' + path + '.ts', import.meta.url)
export const topics = loadModule(file('composables/useOverviewTopics'))
const display = loadModule(file('utils/metricDisplay'))
const presentation = loadModule(file('utils/profilePresentation'))
const comparison = loadModule(file('utils/comparisonPresentation'), { './profilePresentation': presentation })
export const facts = loadModule(file('utils/comparisonFacts'), {
    './comparisonPresentation': comparison,
    './metricDisplay': display,
})
