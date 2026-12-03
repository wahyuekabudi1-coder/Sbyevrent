import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import {defineConfig} from 'vite';
import {VitePWA} from 'vite-plugin-pwa';

export default defineConfig(() => {
  return {
    plugins: [
      react(),
      tailwindcss(),
      VitePWA({
        strategies: 'injectManifest',
        srcDir: 'src',
        filename: 'sw.ts',
        registerType: 'prompt',
        injectRegister: false,
        includeAssets: [
          'apple-touch-icon.png',
          'offline.html',
          'assets/logo-official.png',
          'icons/icon-72x72.png',
          'icons/icon-96x96.png',
          'icons/icon-128x128.png',
          'icons/icon-144x144.png',
          'icons/icon-152x152.png',
          'icons/icon-192x192.png',
          'icons/icon-384x384.png',
          'icons/icon-512x512.png',
          'icons/icon-maskable-192x192.png',
          'icons/icon-maskable-512x512.png',
        ],
        manifest: {
          id: '/',
          name: 'Surabaya EV Rent',
          short_name: 'EV Rent',
          description:
            'Platform resmi rental mobil listrik VinFast dan layanan Travel Surabaya, Sidoarjo, Jawa Timur & Jawa Tengah.',
          theme_color: '#017A83',
          background_color: '#F0FAF7',
          display: 'standalone',
          display_override: ['standalone', 'minimal-ui'],
          orientation: 'portrait-primary',
          start_url: '/',
          scope: '/',
          lang: 'id',
          dir: 'ltr',
          categories: ['travel', 'transportation', 'lifestyle'],
          icons: [
            {
              src: '/icons/icon-72x72.png',
              sizes: '72x72',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/icons/icon-96x96.png',
              sizes: '96x96',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/icons/icon-128x128.png',
              sizes: '128x128',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/icons/icon-144x144.png',
              sizes: '144x144',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/icons/icon-152x152.png',
              sizes: '152x152',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/icons/icon-192x192.png',
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/icons/icon-384x384.png',
              sizes: '384x384',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/icons/icon-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/icons/icon-maskable-192x192.png',
              sizes: '192x192',
              type: 'image/png',
              purpose: 'maskable',
            },
            {
              src: '/icons/icon-maskable-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
          shortcuts: [
            {
              name: 'Pesan Rental Mobil',
              short_name: 'Rental',
              description: 'Booking rental mobil listrik VinFast Surabaya & Sidoarjo',
              url: '/pesan-rental',
              icons: [{src: '/icons/icon-96x96.png', sizes: '96x96', type: 'image/png'}],
            },
            {
              name: 'Pesan Travel',
              short_name: 'Travel',
              description: 'Booking layanan Travel Surabaya ke Jatim & Jateng',
              url: '/travel',
              icons: [{src: '/icons/icon-96x96.png', sizes: '96x96', type: 'image/png'}],
            },
            {
              name: 'Cek Status Booking',
              short_name: 'Cek Order',
              description: 'Lacak pesanan dan invoice Surabaya EV Rent',
              url: '/?action=tracker',
              icons: [{src: '/icons/icon-96x96.png', sizes: '96x96', type: 'image/png'}],
            },
          ],
        },
        injectManifest: {
          globPatterns: ['**/*.{js,css,html,ico,png,svg,woff,woff2}'],
          globIgnores: ['**/qris-official.*', '**/apple-splash-*.png'],
          maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
        },
        devOptions: {
          enabled: true,
          type: 'module',
        },
      }),
    ],
    resolve: {
      alias: {
        '@': path.resolve(import.meta.dirname || process.cwd(), '.'),
      },
    },
    server: {
      host: '0.0.0.0',
      port: 3000,
      allowedHosts: true as const,
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
