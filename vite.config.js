import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  build: {
    rollupOptions: {
      output: {
        // Le librerie di terze parti cambiano raramente rispetto al codice dell'app: separarle
        // in chunk propri permette al browser di tenerle in cache a lungo e scaricare solo il
        // piccolo chunk dell'app ai rilasci successivi, invece di ri-scaricare tutto ogni volta.
        manualChunks: {
          'vendor-react': ['react', 'react-dom'],
          'vendor-supabase': ['@supabase/supabase-js'],
          'vendor-charts': ['recharts'],
          'vendor-icons': ['lucide-react'],
          'vendor-dnd': ['@dnd-kit/core', '@dnd-kit/sortable', '@dnd-kit/utilities'],
          'vendor-zxing': ['@zxing/browser', '@zxing/library'],
        },
      },
    },
  },
});
