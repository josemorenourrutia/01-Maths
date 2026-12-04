import { defineConfig } from 'vite';

export default defineConfig({
  base: '/01-Maths/',
  build: {
    chunkSizeWarningLimit: 2400,
    rolldownOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/three')) {
            return 'three';
          }
        },
      },
    },
  },
});