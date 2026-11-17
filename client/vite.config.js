import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// In development the API runs on :5000; Vite proxies /api and the websocket to it.
const API = process.env.VITE_API_URL || 'http://localhost:5000';
export default defineConfig({
  plugins: [react()],
  server: { proxy: { '/api': API, '/socket.io': { target: API, ws: true } } },
  build: { chunkSizeWarningLimit: 900 },
});
