import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import electron from 'vite-plugin-electron';
import renderer from 'vite-plugin-electron-renderer';
import path from 'path';

export default defineConfig({
  plugins: [
    react(),
    electron([
      {
        entry: 'src/main/index.ts',
        onstart(args) {
          // Strip ELECTRON_RUN_AS_NODE so Electron runs in app mode
          // (VSCode/Claude Code sets this env var, which makes Electron run as plain Node.js)
          const env = { ...process.env };
          delete env.ELECTRON_RUN_AS_NODE;
          args.startup(['.', '--no-sandbox', '--remote-debugging-port=9222'], { env });
        },
        vite: {
          build: {
            outDir: 'dist-electron/main',
            rollupOptions: {
              external: [
                'better-sqlite3',
                'electron',
                '@anthropic-ai/sdk',
                '@anthropic-ai/claude-agent-sdk',
                '@modelcontextprotocol/sdk',
                '@modelcontextprotocol/sdk/server/index.js',
                '@modelcontextprotocol/sdk/server/stdio.js',
                '@modelcontextprotocol/sdk/server/sse.js',
                '@notionhq/client',
                'notion-to-md',
                'bufferutil',
                'utf-8-validate',
                'ws',
                'hono',
              ],
            },
          },
          resolve: {
            alias: {
              '@core': path.resolve(__dirname, 'src/core'),
              '@shared': path.resolve(__dirname, 'src/shared'),
            },
          },
        },
      },
      {
        entry: 'src/preload/index.ts',
        vite: {
          build: {
            outDir: 'dist-electron/preload',
          },
        },
      },
    ]),
    renderer(),
  ],
  resolve: {
    alias: {
      '@core': path.resolve(__dirname, 'src/core'),
      '@shared': path.resolve(__dirname, 'src/shared'),
      '@renderer': path.resolve(__dirname, 'src/renderer'),
    },
  },
});
