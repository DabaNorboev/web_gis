import { mapLibreWorker } from './scripts/maplibre-worker.mjs';
import { defineConfig } from 'vite';
import laravel from 'laravel-vite-plugin';
import { bunny } from 'laravel-vite-plugin/fonts';
import tailwindcss from '@tailwindcss/vite';
import vue from '@vitejs/plugin-vue';
import { fileURLToPath, URL } from 'node:url';

export default defineConfig({
    resolve: {
        alias: {
            '@': fileURLToPath(new URL('./resources/js', import.meta.url)),
        },
    },
    plugins: [
        laravel({
            input: ['resources/css/app.css', 'resources/js/app.js'],
            refresh: true,
            fonts: [
                bunny('Instrument Sans', {
                    optimizedFallbacks: false,
                    weights: [400, 500, 600],
                }),
            ],
        }),
        tailwindcss(),
        mapLibreWorker(),
        vue(),
    ],
    server: {
        host: '0.0.0.0',
        hmr: { host: 'localhost' },
        watch: {
            ignored: ['data', 'storage', 'vendor'].map(directory => fileURLToPath(new URL(`./${directory}/`, import.meta.url)) + '**'),
        },
    },
});
