// ===== ani-front/vite.config.js — налаштування Vite для сайту (запуск: npm run dev, порт 5173) =====
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
})
