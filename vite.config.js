import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig(({ command, isPreview }) => ({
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
