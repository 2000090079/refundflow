import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// The backend serves the build at /staff, so the API is on the same address.
export default defineConfig({ base: '/staff/', plugins: [react()], build: { assetsInlineLimit: 0 } });
