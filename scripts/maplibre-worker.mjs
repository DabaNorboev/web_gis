import { fileURLToPath } from 'node:url'
import { transformWithOxc } from 'vite'

// The published dist files are already bundled. Use the package's TypeScript
// entries for production so Rolldown can share code at module boundaries.
const source = new URL('./src/', import.meta.resolve('maplibre-gl/package.json'))

export function mapLibreWorker() {
    const worker = 'maplibre-gl/dist/maplibre-gl-worker.mjs'
    const id = '\0placelens:map-worker-url'
    return {
        name: 'placelens-map-worker',
        apply: 'build',
        enforce: 'pre',
        config() {
            const groups = [
                { name: 'maplibre-style', test: /\/@maplibre\/maplibre-gl-style-spec\//, priority: 4, includeDependenciesRecursively: false },
                { name: 'maplibre-shared', test: /\/maplibre-gl\/src\//, minShareCount: 2, priority: 3, includeDependenciesRecursively: true },
                { name: 'maplibre-shaders', test: /\/maplibre-gl\/src\/shaders\//, priority: 2, includeDependenciesRecursively: false },
                { name: 'maplibre', test: /\/maplibre-gl\/src\/index\.ts$/, includeDependenciesRecursively: true },
            ]
            return { build: { rolldownOptions: { output: { codeSplitting: { groups } } } } }
        },
        resolveId(request) {
            if (request === 'maplibre-gl') return fileURLToPath(new URL('index.ts', source))
            if (request === worker + '?worker&url') return id
        },
        transform(code, file) {
            if (!file.includes('/maplibre-gl/src/') || !file.endsWith('.ts')) return
            // StructArray initializes typed views in its base constructor.
            // Emitting empty subclass fields would overwrite them with undefined.
            return transformWithOxc(code, file, {
                typescript: { removeClassFieldsWithoutInitializer: true },
                assumptions: { setPublicClassFields: true },
            })
        },
        load(request) {
            if (request !== id) return
            const entry = fileURLToPath(new URL('source/worker.ts', source))
            const ref = this.emitFile({ type: 'chunk', id: entry, name: 'maplibre-gl-worker' })
            return 'export default import.meta.ROLLUP_FILE_URL_' + ref
        },
    }
}
