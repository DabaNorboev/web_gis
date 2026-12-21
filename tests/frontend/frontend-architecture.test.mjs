import test from 'node:test'
import assert from 'node:assert/strict'
import { gzipSync } from 'node:zlib'
import { inspect, initialBytes } from '../../scripts/frontend-architecture.mjs'

test('runtime cycles and layer violations are errors, lazy and type references are distinct', () => {
    const files = new Map([
        ['app.js', "import './components/Screen.vue'"],
        ['components/Screen.vue', "<script setup>import { read } from '@/api/data'; import('../components/Panel.vue')</script>"],
        ['api/data.ts', "import { type Model } from '../components/Screen.vue'"],
        ['components/Panel.vue', "<script>import '../app.js'</script>"],
    ])
    assert.deepEqual(inspect(files), { errors: [], warnings: [] })
    files.set('api/data.ts', "export * from '@/components/Screen.vue'")
    const { errors } = inspect(files)
    assert.ok(errors.some(message => message.startsWith('Layer violation')))
    assert.ok(errors.some(message => message.startsWith('Static cycle')))
})

test('direct fetch fails, isolated files and watch counts are advisory', () => {
    const { errors, warnings } = inspect(new Map([
        ['app.js', ''],
        ['pages/Old.vue', '<script setup>' + 'watch(a, b);'.repeat(8) + "window.fetch('/')</script>"],
    ]))
    assert.deepEqual(errors, ['Direct fetch: pages/Old.vue'])
    assert.equal(warnings.length, 2)
})

test('initial JS counts shared chunks once and omits dynamic imports', () => {
    const manifest = {
        'resources/js/app.js': { file: 'app.js', imports: ['shared', 'view'], dynamicImports: ['lazy'] },
        shared: { file: 'shared.js', name: 'maplibre-shared' },
        'node_modules/maplibre-gl/src/source/worker.ts': {
            file: 'worker.js', imports: ['shared'], dynamicImports: ['lazy-worker'],
        },
        view: { file: 'view.js', imports: ['shared'] },
    }
    const chunks = ['app.js', 'shared.js', 'view.js']
    const pageBytes = chunks.reduce((n, file) => n + gzipSync(file).length, 0)
    assert.deepEqual(initialBytes(manifest, name => name), {
        pageBytes, total: pageBytes + gzipSync('worker.js').length,
    })
    manifest.shared.name = 'preload-helper'
    assert.throws(() => initialBytes(manifest, name => name), /same MapLibre chunk/)
    manifest.shared.name = 'maplibre-shared'
    manifest.view.name = 'maplibre'
    manifest['node_modules/maplibre-gl/src/source/worker.ts'].imports.push('view')
    assert.throws(() => initialBytes(manifest, name => name), /page renderer/)
    delete manifest['node_modules/maplibre-gl/src/source/worker.ts']
    assert.throws(() => initialBytes(manifest, name => name), /Missing build manifest entry/)
})

test('layer checks trace indirect re-exports, lazy imports and directory indexes', () => {
    const files = new Map([
        ['app.js', "import './api/data'"],
        ['api/data.ts', "import('@/shared/../shared')"],
        ['shared/index.ts', "export * from '../bridge.js'"],
        ['bridge.ts', "export { load } from '@/composables/useData'"],
        ['composables/useData.ts', 'export function load() {}'],
    ])
    assert.deepEqual(inspect(files).errors, [
        'Layer violation: api/data.ts → shared/index.ts → bridge.ts → composables/useData.ts',
    ])
    files.set('bridge.ts', "export { type Model } from '@/composables/useData'")
    assert.deepEqual(inspect(files), { errors: [], warnings: [] })
})

test('search core stays independent of UI even via a lazy template import', () => {
    const files = new Map([
        ['app.js', "import './search/task'"],
        ['search/task.ts', 'import(`./../pages/Home.vue`)'],
        ['pages/Home.vue', '<template><div/></template>'],
    ])
    assert.deepEqual(inspect(files).errors, ['Layer violation: search/task.ts → pages/Home.vue'])
})

test('an empty export list still executes its source module', () => {
    const files = new Map([
        ['app.js', "export {} from './entry'"],
        ['entry.ts', "import './app.js'"],
    ])
    assert.deepEqual(inspect(files).errors, ['Static cycle: app.js → entry.ts → app.js'])
})

test('components cannot reach pages via the entry point, raw and URL imports only load assets', () => {
    const files = new Map([
        ['app.js', "import './pages/Home.vue'"],
        ['pages/Home.vue', '<template><div/></template>'],
        ['components/Panel.vue', "<script>import '../app.js'</script>"],
    ])
    assert.deepEqual(inspect(files).errors, ['Layer violation: components/Panel.vue → app.js → pages/Home.vue'])
    files.set('components/Panel.vue', "<script>import '../app.js?raw'; import('../app.js?url')</script>")
    assert.deepEqual(inspect(files).errors, [])
})

test('core cannot load renderers through neutral helpers, including lazy Vue imports', () => {
    const files = new Map([
        ['app.js', "import './api/data'; import 'vue'"],
        ['api/data.ts', "import '../helper'"],
        ['helper.ts', "import('vue'); export { Marker } from 'maplibre-gl'"],
    ])
    assert.deepEqual(inspect(files).errors, [
        'Layer violation: api/data.ts → helper.ts → vue',
        'Layer violation: api/data.ts → helper.ts → maplibre-gl',
    ])
    files.set('helper.ts', "import type { Ref } from 'vue'; export { type Marker } from 'maplibre-gl'")
    assert.deepEqual(inspect(files).errors, [])
})

test('Vue aliases and namespaces count as watchers, bracket access does not bypass fetch checks', () => {
    const files = new Map([
        ['app.js', "import './pages/Screen.vue'"],
        ['pages/Screen.vue', `<script setup>
            import * as Vue from 'vue'
            import { watch as observe } from 'vue'
            ${'observe(a,b); Vue.watchPostEffect(c);'.repeat(4)}
            other.watch(a,b)
            globalThis['fetch']('/')
        </script>`],
    ])
    assert.deepEqual(inspect(files), {
        errors: ['Direct fetch: pages/Screen.vue'],
        warnings: ['pages/Screen.vue: review ownership of 8 watchers'],
    })
})

test('composables delegate transport to API modules', () => {
    const { errors } = inspect(new Map([
        ['app.js', "import './composables/useMap'"],
        ['composables/useMap.ts', "import '@/api/map'; globalThis.fetch('/')"],
        ['api/map.ts', "fetch('/')"],
    ]))
    assert.deepEqual(errors, ['Direct fetch: composables/useMap.ts'])
})

test('UI primitives cannot reach domain components or MapLibre through a re-export', () => {
    const { errors } = inspect(new Map([
        ['components/ui/Button.vue', "<script setup>import 'vue'; import './icons'; import type { X } from '@/api/data'</script>"],
        ['components/ui/icons.ts', "export * from '@/components/place-analysis/Card.vue'; import('maplibre-gl')"],
        ['components/place-analysis/Card.vue', '<template><div /></template>'],
        ['api/data.ts', 'export interface X {}'],
    ]))
    assert.ok(errors.includes('Layer violation: components/ui/Button.vue → components/ui/icons.ts → components/place-analysis/Card.vue'))
    assert.ok(errors.includes('Layer violation: components/ui/Button.vue → components/ui/icons.ts → maplibre-gl'))
    assert.equal(errors.length, 4)
})

test('large inline contracts and repeated lookup tables prompt review without blocking CI', () => {
    const members = Array.from({ length: 11 }, (_, i) => 'value' + i + ': string').join('; ')
    const { errors, warnings } = inspect(new Map([
        ['app.js', "import './View.vue'; const icons = { a:A, b:B, c:C, d:D, e:E }"],
        ['View.vue', `<script setup lang="ts">
            const props = withDefaults(defineProps<{${members}}>(), {})
            const emit = defineEmits<{${members}}>()
            const copy = { e: E, d: D, a: A, c: C, b: B } as const
        </script>`],
    ]))
    assert.deepEqual(errors, [])
    assert.equal(warnings.length, 3)
    assert.match(warnings.join(' '), /defineProps.*defineEmits.*repeated lookup table/)
})

test('UI cannot hide domain helpers in utils and size warnings leave short modules alone', () => {
    const { errors, warnings } = inspect(new Map([
        ['app.js', "import './components/ui/Icon.vue'; import './composables/useSmall'"],
        ['components/ui/Icon.vue', "<script setup>import '@/utils/categories'</script>\n" + '<template>\n' + '\n'.repeat(250) + '</template>'],
        ['utils/categories.ts', 'export const name = "example"'],
        ['composables/useSmall.ts', '// comment\n'.repeat(200)],
    ]))
    assert.deepEqual(errors, ['Layer violation: components/ui/Icon.vue → utils/categories.ts'])
    assert.equal(warnings.length, 1)
    assert.match(warnings[0], /Icon.vue: review responsibilities/)
})

test('copied TS and Vue bodies retain literal differences and report Vue source lines', () => {
    const body = `if (!value) return { count: null, status: 'missing' }
        const total = value.items.reduce((sum, item) => sum + item.count, 0)
        return { count: total, status: 'ok', source: value.source, time: value.time }`
    const { warnings } = inspect(new Map([
        ['app.js', `import './Card.vue'; function original(value) { ${body} }`],
        ['Card.vue', `<template><div /></template>\n<script setup lang="ts">\nconst copied = (value) => { /* note */ ${body} }
            function other(value) { ${body.replace('missing', 'failed')} }
            function small() { return 1 }
            function tiny() { return 1 }
        </script>`],
    ]))
    assert.deepEqual(warnings, ['Card.vue:3: repeated function body from app.js:1'])
})

test('analysis page delegates low-level selection, search and renderer state to their owners', () => {
    const page = 'pages/PlaceAnalysisPage.vue'
    const files = new Map([
        [page, `<script setup lang="ts">
            import type { usePointDraft } from '@/composables/usePointDraft'
            import { usePrimarySelection } from '@/composables/usePrimarySelection'
        </script>`],
        ['composables/usePrimarySelection.ts', "import './usePointDraft'"],
        ['composables/usePointDraft.ts', ''],
        ['composables/useGeocoding.ts', ''],
        ['api/placeAnalysis.ts', ''],
    ])
    assert.deepEqual(inspect(files).errors, [])
    files.set(page, `<script setup>
        import '../composables/usePointDraft'
        import('@/composables/useGeocoding')
        import '@/api/placeAnalysis'
        import 'maplibre-gl'
    </script>`)
    assert.deepEqual(inspect(files).errors, [
        'composables/usePointDraft.ts', 'composables/useGeocoding.ts', 'api/placeAnalysis.ts', 'maplibre-gl',
    ].map(target => 'Analysis page bypasses owner: ' + target))
})

test('analysis view timers belong to composables with their own cleanup', () => {
    const page = 'pages/PlaceAnalysisPage.vue', map = 'components/place-analysis/PlaceAnalysisMap.vue'
    const files = new Map([
        [page, '<script setup>window.setInterval(refresh, 1000)</script>'],
        [map, '<script setup>setTimeout(retry, 750)</script>'],
        ['composables/useVectorBasemap.ts', 'setTimeout(retry, 750)'],
    ])
    assert.deepEqual(inspect(files).errors, ['Unowned timer: ' + page, 'Unowned timer: ' + map])
})

test('template review reports the outer duplicate, retaining handlers, labels and conditions', () => {
    const panel = '<section><div v-if="ready"><h3>Map</h3><button @click="toggle"><Icon /></button></div></section>'
    const files = new Map([
        ['app.js', "import './A.vue'; import './B.vue'"],
        ['A.vue', '<template>\n' + panel + '</template>'],
        ['B.vue', '<template>\n\n' + panel.replace('<h3>', '\n    <h3>') + '</template>'],
    ])
    assert.deepEqual(inspect(files).warnings, ['B.vue:3: repeated template fragment from A.vue:2'])
    for (const change of [['toggle', 'close'], ['Map', 'Layers'], ['ready', 'pending']]) {
        files.set('B.vue', '<template>' + panel.replace(...change) + '</template>')
        assert.deepEqual(inspect(files).warnings, [])
    }
    files.set('B.vue', '<template><button><Icon /></button><button><Icon /></button></template>')
    assert.deepEqual(inspect(files).warnings, [])
})

test('template review also catches separate copies in a single component', () => {
    const row = '<div><span>{{ name }}</span><button><Icon /></button></div>'
    const files = new Map([['app.js', "import './A.vue'"], ['A.vue', '<template>\n' + row + '\n' + row + '</template>']])
    assert.deepEqual(inspect(files).warnings, ['A.vue:3: repeated template fragment from A.vue:2'])
})

test('named and default Vue models each contribute a prop and an update event only once', () => {
    const fields = n => Array.from({ length: n }, (_, i) => 'field' + i + ': string').join('; ')
    const review = script => inspect(new Map([
        ['app.js', "import './Panel.vue'"],
        ['Panel.vue', '<script setup lang="ts">' + script + '</script>'],
    ])).warnings
    const script = `
        interface Inputs { ${fields(9)} }
        type Events = { ${fields(7)}; 'update:open': [boolean] }
        defineProps<Inputs>()
        defineEmits<Events>()
        const open = defineModel<boolean>('open')
        function unrelated() { defineModel('ignored') }
    `
    assert.deepEqual(review(script), [])
    assert.deepEqual(review(script + 'const [value, modifiers] = defineModel({ required: true })'), [
        'Panel.vue: review defineProps (11 members, including 2 defineModel)',
        'Panel.vue: review defineEmits (9 members, including 2 defineModel)',
    ])
    const models = Array.from({ length: 11 }, (_, i) => "defineModel('v" + i + "')").join('\n')
    assert.equal(review(models).length, 2)
})

test('Vue runtime declarations and unassigned props also participate in contract review', () => {
    const names = Array.from({ length: 10 }, (_, i) => 'p' + i)
    const source = `<script setup>
        defineProps({ ${names.map(name => name + ': String').join(', ')} })
        const emit = defineEmits(${JSON.stringify(names.slice(0, 8))})
        const model = defineModel()
    </script>`
    const { warnings } = inspect(new Map([['app.js', "import './Card.vue'"], ['Card.vue', source]]))
    assert.equal(warnings.length, 2)
    assert.match(warnings[0], /defineProps \(11 members/)
    assert.match(warnings[1], /defineEmits \(9 members/)
})

test('exposed map controls are reviewed independently of props and models', () => {
    const review = n => inspect(new Map([
        ['app.js', "import './Map.vue'"],
        ['Map.vue', `<script setup>
            const value = defineModel()
            defineExpose({ ${Array.from({ length: n }, (_, i) => 'action' + i).join(', ')} })
        </script>`],
    ])).warnings
    assert.deepEqual(review(10), [])
    assert.deepEqual(review(11), ['Map.vue: review defineExpose (11 members)'])
})

function contractWarnings(script) {
    return inspect(new Map([
        ['app.js', "import './Panel.vue'"],
        ['Panel.vue', '<script setup lang="ts">' + script + '</script>'],
    ])).warnings
}

test('local inherited and intersected Vue inputs count each public key once', () => {
    const base = `
        interface Base { a: string; b: number; c: boolean; data: { nested: string } }
        interface Part extends Base { d: string; e: string; f: string }
        type Extra = { g: string; h: number; i: number }
        type Inputs = Part & (Base & Extra)
        type Alias = Inputs
        defineProps<Alias>()
    `
    assert.deepEqual(contractWarnings(base), [])
    assert.deepEqual(contractWarnings(base + "defineModel('open')"), [
        'Panel.vue: review defineProps (11 members, including 1 defineModel)',
    ])
})

test('Vue event overloads count literal alternatives but not payload names', () => {
    const script = `
        interface Events {
            (name: 'a' | 'b' | 'c' | 'd', data: 'ignored'): void
            (name: 'e' | 'f' | 'g' | 'h' | 'a'): void
        }
        defineEmits<Events>()
    `
    assert.deepEqual(contractWarnings(script), [])
    assert.deepEqual(contractWarnings(script + 'defineModel()'), [
        'Panel.vue: review defineEmits (9 members, including 1 defineModel)',
    ])
})

test('static exposed object spreads retain aliases and ignore nested data and unknown spreads', () => {
    const base = `
        const shared = { a, b, c, d, e } as const
        const options = { ...shared, f, g, h, i, data: { k, l }, ...dynamic() }
    `
    assert.deepEqual(contractWarnings(base + 'defineExpose({ ...options, ...shared, a })'), [])
    assert.deepEqual(contractWarnings(base + 'const api = { ...options, close }; defineExpose(api)'), [
        'Panel.vue: review defineExpose (11 members)',
    ])
})

test('cyclic and unavailable helpers terminate and preserve visible declarations', () => {
    assert.deepEqual(contractWarnings(`
        type A = B & { one: string }
        type B = A & External
        defineProps<B>()
        const api = { ...api, close }
        defineExpose(api)
    `), [])
})
