import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig(({ command, isPreview }) => ({
  base: command === 'build' || isPreview ? '/chess_dictionary/' : '/',
  build: { license: { fileName: 'licenses.txt' } },
  plugins: [react()],
}))
