import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react()],
  // Keep in sync with `hostUrls.vite` in ../env.ts.
  preview: { port: 5173, strictPort: true },
});
