import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig(({ command, isPreview }) => ({
  // Only the generated shell is public. In particular, never copy the
  // original data CSV, JSON indexes or private sample PDFs to Pages.
  publicDir: 'work/static',
  server: { fs: { deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/.private/**', '**/*.chess',
    '**/public/data/**', '**/public/*.csv', '**/content/**', '**/data/sources/**'] } },
  base: command === 'build' || isPreview ? '/chess_dictionary/' : '/',
  build: {
    license: { fileName: 'licenses.txt' },
    // Keep the large, stable geometry library independent of edits to the lazy 3D scene.
    rolldownOptions: {
      output: { codeSplitting: { groups: [{ name: 'three-core', test: /three\.core\.js$/ }] } },
    },
  },
  plugins: [react()],
}))
