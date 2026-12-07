import { defineConfig } from 'vite';
import basicSsl from '@vitejs/plugin-basic-ssl';

export default defineConfig({
  plugins: [basicSsl()],
  server: {
    host: true,
    port: 5173,
    https: {},
  },
  preview: {
    host: true,
    port: 4173,
    https: {},
  },
  build: {
    target: 'es2020',
    sourcemap: false,
    rollupOptions: {
      input: {
        main: 'index.html',
        'ar-redbull': 'ar-redbull.html',
      },
      output: {
        manualChunks: {
          three: ['three'],
        },
      },
    },
  },
});
