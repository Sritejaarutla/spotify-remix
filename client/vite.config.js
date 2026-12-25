import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const api = 'http://localhost:4200';
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5175,
    proxy: { '/api': api, '/media': api, '/socket.io': { target: api, ws: true } },
  },
});
