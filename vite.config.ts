import { fileURLToPath } from 'node:url'
import adapter from '@sveltejs/adapter-auto'
import { sveltekit } from '@sveltejs/kit/vite'
import { vitePreprocess } from '@sveltejs/vite-plugin-svelte'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [sveltekit({
    adapter: adapter(),
    preprocess: vitePreprocess(),
    // Preserve form uploads behind the existing reverse proxy.
    csrf: { trustedOrigins: ['*'] }
  })],
  resolve: {
    alias: {
      '$lib': fileURLToPath(new URL('./src/lib', import.meta.url)),
      // monaco-vim still imports the pre-0.57 ESM paths.
      'monaco-editor/esm/vs': 'monaco-editor',
      // Monaco also vendors a copy. Use the same maintained version in the bundle.
      './dompurify/dompurify.js': 'dompurify'
    }
  },
  // Include all dynamic editor entry points in the initial dev dependency scan.
  optimizeDeps: { entries: ['src/routes/**/*.{svelte,ts}', 'src/lib/editor/monaco.ts'] },
  worker: { format: 'es' },
  server: { allowedHosts: true },
  preview: { allowedHosts: true }
})
