import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import svgr from 'vite-plugin-svgr';

export default defineConfig({
  plugins: [react(), tailwindcss(), svgr()],
  server: {
    proxy: {
      '/api': 'http://localhost:8000',
      '/uploads': 'http://localhost:8000',
      '/static': 'http://localhost:8000',
      // Song media (audio, stems, artwork) is served by the backend out of the
      // catalog folder, so dev needs it proxied like the rest.
      '/catalog': 'http://localhost:8000',
    },
  },
});
