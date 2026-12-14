import { loadModule } from './vue-component.mjs'

const utility = path => loadModule(new URL('../../../resources/js/' + path, import.meta.url))
export const themeUtils = utility('utils/mapTheme.ts')
export const labelUtils = utility('utils/mapLabels.ts')
