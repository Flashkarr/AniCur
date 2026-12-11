import { defineConfig } from 'vite';

export default defineConfig({
  server: {
    port: 5175,
    strictPort: true,
    proxy: {
      '/api': {
        target: 'http://localhost:5080',
        changeOrigin: true,
      },
      // відео, завантажені на сервер
      '/media': {
        target: 'http://localhost:5080',
        changeOrigin: true,
      },
    },
  },
});
