import { defineConfig } from 'electron-vite';
import react from '@vitejs/plugin-react';
import path from 'path';

export default defineConfig({
  main: {
    build: {
      outDir: 'dist/main',
      rollupOptions: {
        input: { index: path.resolve('src/main/index.ts'), 'backup-worker': path.resolve('src/main/backup/worker.ts'), 'task-export-worker': path.resolve('src/main/data-export/worker.ts') },
        external: ['sql.js'],
      },
    },
  },
  preload: {
    build: {
      outDir: 'dist/preload',
      rollupOptions: { input: { index: path.resolve('src/preload/index.ts'), reminder: path.resolve('src/preload/reminder.ts'), agent: path.resolve('src/preload/agent.ts') } },
    },
  },
  renderer: {
    root: 'src/renderer',
    build: {
      outDir: 'dist/renderer',
      minify: 'esbuild',
      rollupOptions: { input: { index: path.resolve('src/renderer/index.html'), reminder: path.resolve('src/renderer/reminder.html'), agent: path.resolve('src/renderer/agent.html') } },
    },
    plugins: [react()],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, 'src/renderer'),
      },
    },
  },
});
