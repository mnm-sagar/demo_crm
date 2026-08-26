import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// CLIENT_URL on the backend is fixed to http://localhost:5173 (server/.env)
// so the dev server must run on port 5173 — see server CORS config
// (server/src/app.js). Do not change this without also updating the
// backend's CLIENT_URL.
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    strictPort: true,
  },
});
