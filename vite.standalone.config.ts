import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { viteSingleFile } from 'vite-plugin-singlefile';

// Builds the whole app into ONE self-contained HTML file (for double-click use)
export default defineConfig({
  plugins: [react(), viteSingleFile()],
  build: { outDir: 'dist-standalone', chunkSizeWarningLimit: 5000 },
});
