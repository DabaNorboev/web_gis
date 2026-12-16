import { geocodingModule } from './geocoding.mjs'
import { loadModule } from './vue-component.mjs'

const errorsUrl = new URL('../../../resources/js/api/errors.ts', import.meta.url)
const apiUrl = new URL('../../../resources/js/api/placeAnalysis.ts', import.meta.url)
export function analysisApi(fetch) {
    const errors = loadModule(errorsUrl, {}, { fetch })
    return { ...errors, ...loadModule(apiUrl, { './errors': errors, './geocoding': geocodingModule(errors) }) }
}
