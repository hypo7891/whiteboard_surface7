import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

// base: './' 讓同一份建置可以放在 GitHub Pages 的子路徑（/repo-name/）底下。
export default defineConfig({
  base: './',
  // 建置時間：顯示在診斷面板（?debug），用來確認 iPad 上跑的是不是新版
  define: {
    __BUILD_TIME__: JSON.stringify(
      new Date().toLocaleString('zh-TW', { timeZone: 'Asia/Taipei', hour12: false }),
    ),
  },
  plugins: [
    VitePWA({
      registerType: 'autoUpdate',
      injectRegister: 'auto',
      includeAssets: ['icons/*.png', 'icons/*.svg'],
      manifest: {
        name: '教學白板',
        short_name: '白板',
        description: '為 Surface 觸控筆與觸控設計的教學白板',
        lang: 'zh-Hant-TW',
        display: 'fullscreen',
        display_override: ['fullscreen', 'standalone'],
        orientation: 'any',
        background_color: '#ffffff',
        theme_color: '#1e63d6',
        start_url: './',
        scope: './',
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        // pdf.js 的 worker 很大，要放寬預先快取的大小限制，離線時才能匯入 PDF。
        globPatterns: ['**/*.{js,mjs,css,html,png,svg,woff2}'],
        maximumFileSizeToCacheInBytes: 8 * 1024 * 1024,
      },
    }),
  ],
});
