import { defineConfig } from 'vite';

export default defineConfig({
  base: '/avalon_new/',
  server: {
    port: 3000,
    open: false
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks: {
          'vendor-firebase': ['firebase/app', 'firebase/database', 'firebase/auth'],
          'vendor-markdown': ['marked', 'dompurify']
        }
      }
    }
  }
});
