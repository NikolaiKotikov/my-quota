import { createServer } from 'vite';

// Load the real components without listening on a port or starting Tauri.
export async function loadApp() {
  const vite = await createServer({
    server: { middlewareMode: true, hmr: false, ws: false, watch: null },
    optimizeDeps: { noDiscovery: true },
  });
  try {
    return await vite.ssrLoadModule('/src/App.tsx');
  } finally {
    await vite.close();
  }
}
