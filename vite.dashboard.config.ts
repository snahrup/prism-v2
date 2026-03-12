import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'path';

export default defineConfig({
  plugins: [
    react(),
  ],
  root: 'src/dashboard',
  resolve: {
    alias: {
      '@core': path.resolve(__dirname, 'src/core'),
      '@shared': path.resolve(__dirname, 'src/shared'),
      '@dashboard': path.resolve(__dirname, 'src/dashboard'),
    },
  },
  build: {
    outDir: path.resolve(__dirname, 'dist/dashboard'),
    emptyOutDir: true,
  },
  server: {
    port: 3790,
    open: true,
    headers: {
      'Content-Security-Policy': "frame-ancestors 'self' http://localhost:*",
    },
    hmr: {
      // Allow HMR when embedded in Mission Control iframe
      host: 'localhost',
    },
    proxy: {
      '/graphrag-api': {
        target: 'http://localhost:3000',
        changeOrigin: true,
        rewrite: (p) => p.replace(/^\/graphrag-api/, ''),
      },
      '/prism-api': {
        target: 'http://localhost:3788',
        changeOrigin: true,
        rewrite: (p) => p.replace(/^\/prism-api/, ''),
      },
    },
  },
});
