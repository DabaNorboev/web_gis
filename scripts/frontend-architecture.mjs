import { readFileSync, readdirSync } from 'node:fs'
import { join, posix } from 'node:path'
import { pathToFileURL } from 'node:url'
import { gzipSync } from 'node:zlib'
import { parse } from '@vue/compiler-sfc'
import ts from 'typescript'
import { reviewComplexity, reviewFunctionBody, reviewTemplate } from './frontend-complexity.mjs'

function script(file, source, templates, warnings) {
    if (!file.endsWith('.vue')) return source
    const { descriptor, errors } = parse(source, { filename: file })
    if (errors.length) throw errors[0]
    reviewTemplate(file, descriptor.template, templates, warnings)
    const blocks = [descriptor.script, descriptor.scriptSetup].filter(Boolean)
    // Keep source line numbers for duplicate reports in single-file components.
    return blocks.sort((a, b) => a.loc.start.offset - b.loc.start.offset)
        .reduce((text, block) => text + '\n'.repeat(block.loc.start.line - text.split('\n').length) + block.content, '')
}

function localTarget(files, file, specifier) {
    if (!specifier.startsWith('@/') && !specifier.startsWith('.')) return
    const [path, query] = specifier.split('?')
    if (query && /(?:^|&)(?:raw|url)(?:&|$)/.test(query)) return
    const base = posix.normalize(path.startsWith('@/') ? path.slice(2) : posix.join(posix.dirname(file), path))
    const candidates = [base, base + '.ts', base + '.js', base + '.vue', base + '/index.ts', base + '/index.js']
    if (base.endsWith('.js')) candidates.push(base.slice(0, -3) + '.ts')
    return candidates.find(key => files.has(key))
}

// A re-export through a shared module must obey the same boundary as a direct import.
const uiPackages = /^(?:vue|@vue\/runtime-(?:dom|core)|maplibre-gl)(?:\/|$)/

const analysisPage = 'pages/PlaceAnalysisPage.vue'
const analysisMap = 'components/place-analysis/PlaceAnalysisMap.vue'
// These modules already have a lifecycle owner. Mounting them again on the page
// would create independent requests, markers or focus state.
const analysisInternals = new Set([
    'useAddressSearch', 'useGeocoding', 'useGeocodingSuggestions', 'usePlaceMenu',
    'usePointDraft', 'useSelectionCheck', 'useAnalysisPointAddress', 'useAnalysisRequests',
    'useMapCamera', 'useMapPlaceMarkers', 'useMapPois', 'useMapAir', 'useVectorBasemap',
].map(name => 'composables/' + name + '.ts'))

function checkLayers(graph, errors) {
    for (const target of graph.get(analysisPage) ?? []) {
        if (analysisInternals.has(target) || /^(api|maplibre-gl)(?:\/|$)/.test(target)) {
            errors.push('Analysis page bypasses owner: ' + target)
        }
    }
    for (const origin of graph.keys()) {
        const core = /^(api|utils|types|search)\//.test(origin)
        const ui = origin.startsWith('components/ui/')
        // Local UI helpers belong alongside the primitives. External UI
        // packages are allowed, but the renderer belongs to the map.
        const forbidden = ui ? /^maplibre-gl(?:\/|$)/
            : core ? /^(components|composables|pages)\//
            : /^(components|composables)\//.test(origin) ? /^pages\// : null
        if (!forbidden) continue
        const seen = new Set([origin])
        const paths = [[origin]]
        for (const path of paths) {
            for (const target of graph.get(path.at(-1))) {
                if (seen.has(target)) continue
                seen.add(target)
                const next = [...path, target]
                const outsideUi = ui && graph.has(target) && !target.startsWith('components/ui/')
                if (outsideUi || forbidden.test(target) || (core && uiPackages.test(target))) {
                    errors.push('Layer violation: ' + next.join(' → '))
                } else if (graph.has(target)) paths.push(next)
            }
        }
    }
}

function typesOnly(node) {
    if (ts.isExportDeclaration(node)) return node.isTypeOnly ||
        (node.exportClause && ts.isNamedExports(node.exportClause) && node.exportClause.elements.length > 0 && node.exportClause.elements.every(item => item.isTypeOnly))
    const clause = node.importClause
    const bindings = clause?.namedBindings
    return clause?.isTypeOnly || (!clause?.name && bindings && ts.isNamedImports(bindings)
        && bindings.elements.length > 0 && bindings.elements.every(item => item.isTypeOnly))
}

export function inspect(files) {
    const errors = [], warnings = []
    const tables = new Map(), bodies = new Map(), templates = new Map()
    const graph = new Map(), runtime = new Map(), referenced = new Set(['app.js'])
    for (const [file, source] of files) {
        const tree = ts.createSourceFile(file, script(file, source, templates, warnings), ts.ScriptTarget.Latest, false, ts.ScriptKind.TS)
        reviewComplexity(file, source, tree, warnings, tables)
        const edges = []
        graph.set(file, edges)
        runtime.set(file, new Set())
        let watchers = 0
        const watchNames = new Set(['watch', 'watchEffect', 'watchPostEffect', 'watchSyncEffect'])
        const vueNamespaces = new Set()
        for (const statement of tree.statements) {
            if (!ts.isImportDeclaration(statement) || statement.moduleSpecifier.text !== 'vue' || typesOnly(statement)) continue
            const bindings = statement.importClause?.namedBindings
            if (!bindings) continue
            if (ts.isNamespaceImport(bindings)) vueNamespaces.add(bindings.name.text)
            else for (const binding of bindings.elements) {
                if (!binding.isTypeOnly && watchNames.has(binding.propertyName?.text)) watchNames.add(binding.name.text)
            }
        }
        function link(specifier, lazy, type) {
            if (uiPackages.test(specifier) && !type && !/[?&](?:raw|url)(?:&|$)/.test(specifier)) {
                runtime.get(file).add(specifier)
                return
            }
            const target = localTarget(files, file, specifier)
            if (!target) return
            referenced.add(target)
            if (type) return
            runtime.get(file).add(target)
            if (!lazy) edges.push(target)
        }
        function visit(node) {
            reviewFunctionBody(node, tree, bodies, warnings)
            if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier) {
                link(node.moduleSpecifier.text, false, typesOnly(node))
            }
            if (ts.isCallExpression(node)) {
                const fn = node.expression
                if (fn.kind === ts.SyntaxKind.ImportKeyword && node.arguments.length && ts.isStringLiteralLike(node.arguments[0])) {
                    link(node.arguments[0].text, true, false)
                }
                const member = ts.isPropertyAccessExpression(fn) ? fn.name.text
                    : ts.isElementAccessExpression(fn) && ts.isStringLiteralLike(fn.argumentExpression) ? fn.argumentExpression.text : null
                if (file === analysisPage || file === analysisMap) {
                    const timer = ts.isIdentifier(fn) ? fn.text : member && ts.isIdentifier(fn.expression)
                        && ['window', 'globalThis'].includes(fn.expression.text) ? member : null
                    if (timer === 'setTimeout' || timer === 'setInterval') errors.push('Unowned timer: ' + file)
                }
                if (ts.isIdentifier(fn) ? watchNames.has(fn.text)
                    : member && watchNames.has(member) && ts.isIdentifier(fn.expression) && vueNamespaces.has(fn.expression.text)) watchers++
                if ((file.endsWith('.vue') || file.startsWith('composables/')) && (ts.isIdentifier(fn) && fn.text === 'fetch' || member === 'fetch')) {
                    errors.push('Direct fetch: ' + file)
                }
            }
            ts.forEachChild(node, visit)
        }
        visit(tree)
        if (file.endsWith('.vue') && watchers >= 8) warnings.push(file + ': review ownership of ' + watchers + ' watchers')
    }

    checkLayers(runtime, errors)
    const done = new Set(), path = []
    function visit(file) {
        if (done.has(file)) return
        const at = path.indexOf(file)
        if (at >= 0) {
            errors.push('Static cycle: ' + [...path.slice(at), file].join(' → '))
            return
        }
        path.push(file)
        graph.get(file).forEach(visit)
        path.pop()
        done.add(file)
    }
    for (const file of graph.keys()) {
        visit(file)
        if (!referenced.has(file)) warnings.push('No incoming imports in resources/js: ' + file)
    }
    return { errors, warnings }
}

function staticFiles(manifest, entry) {
    const files = new Set()
    function visit(key) {
        if (!manifest[key]) throw new Error('Missing build manifest entry: ' + key)
        const { file, imports = [] } = manifest[key]
        if (files.has(file)) return
        files.add(file)
        imports.forEach(visit)
    }
    visit(entry)
    return files
}

export function initialBytes(manifest, read) {
    const page = staticFiles(manifest, 'resources/js/app.js')
    const worker = staticFiles(manifest, 'node_modules/maplibre-gl/src/source/worker.ts')
    if (Object.values(manifest).some(chunk => ['maplibre', 'maplibre-shaders'].includes(chunk.name) && worker.has(chunk.file))) {
        throw new Error('MapLibre worker must not import the page renderer')
    }
    const shared = Object.values(manifest).some(chunk =>
        chunk.name === 'maplibre-shared' && page.has(chunk.file) && worker.has(chunk.file))
    if (!shared) throw new Error('Page and worker must share the same MapLibre chunk')

    let pageBytes = 0, workerExtra = 0
    for (const file of page) pageBytes += gzipSync(read(file)).length
    for (const file of worker) {
        if (!page.has(file)) workerExtra += gzipSync(read(file)).length
    }
    return { pageBytes, total: pageBytes + workerExtra }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    const root = 'resources/js'
    const files = readdirSync(root, { recursive: true }).filter(file => /\.(vue|js|ts)$/.test(file) && !file.endsWith('.d.ts'))
    const { errors, warnings } = inspect(new Map(files.map(file => [file, readFileSync(join(root, file), 'utf8')])))
    const dir = process.argv[2] ?? 'public/build'
    const { pageBytes, total } = initialBytes(JSON.parse(readFileSync(join(dir, 'manifest.json'))), file => readFileSync(join(dir, file)))
    const budget = 420 * 1024
    console.log('Initial JS (gzip): page %d, including worker %d / %d bytes', pageBytes, total, budget)
    if (total > budget) errors.push('Initial JS including worker exceeds 420 KiB gzip')
    for (const warning of warnings) console.warn('::warning::' + warning)
    for (const error of errors) console.error(error)
    if (errors.length) process.exitCode = 1
}
