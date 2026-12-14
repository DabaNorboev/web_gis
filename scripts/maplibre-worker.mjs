// Build the module worker in the same graph as the page so both import
// one hashed copy of MapLibre shared code. Keep Vite's native worker URL in dev.
export function mapLibreWorker() {
    const worker = 'maplibre-gl/dist/maplibre-gl-worker.mjs'
    const id = '\0placelens:map-worker-url'
    return {
        name: 'placelens-map-worker',
        apply: 'build',
        enforce: 'pre',
        config() {
            const groups = [
                { name: 'maplibre-shared', test: /\/maplibre-gl\/dist\/maplibre-gl-shared\.mjs$/, includeDependenciesRecursively: false },
                { name: 'maplibre', test: /\/maplibre-gl\/dist\/maplibre-gl\.mjs$/, includeDependenciesRecursively: false },
            ]
            return { build: { rolldownOptions: { output: { codeSplitting: { groups } } } } }
        },
        resolveId(source) {
            if (source === worker + '?worker&url') return id
        },
        async load(source) {
            if (source !== id) return
            const entry = await this.resolve(worker)
            if (!entry) this.error('MapLibre worker entry not found')
            const ref = this.emitFile({ type: 'chunk', id: entry.id, name: 'maplibre-gl-worker' })
            return 'export default import.meta.ROLLUP_FILE_URL_' + ref
        },
    }
}
