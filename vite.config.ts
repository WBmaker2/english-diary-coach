import { defineConfig, type Plugin } from "vite";
import { VitePWA } from "vite-plugin-pwa";

const CSP =
  "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'self' https://generativelanguage.googleapis.com; base-uri 'none'; form-action 'none'";

/**
 * 개발 서버에서는 Vite가 CSS를 <style>로 주입하므로,
 * 빌드 결과물에만 엄격한 CSP 메타 태그를 넣는다.
 */
function cspMetaPlugin(): Plugin {
  return {
    name: "english-diary-coach-csp",
    apply: "build",
    transformIndexHtml(html) {
      return html.replace(
        "<!--CSP_META-->",
        `<meta http-equiv="Content-Security-Policy" content="${CSP}" />`,
      );
    },
  };
}

export default defineConfig({
  base: process.env.GITHUB_ACTIONS ? "/english-diary-coach/" : "/",
  plugins: [
    cspMetaPlugin(),
    VitePWA({
      // 새 버전이 준비되면 하단 배너에서 사용자가 새로고침 여부를 고른다.
      registerType: "prompt",
      injectRegister: null,
      manifest: false,
      includeAssets: [
        "icons/icon.svg",
        "icons/icon-192.png",
        "icons/icon-512.png",
        "manifest.webmanifest",
      ],
      workbox: {
        globPatterns: ["**/*.{js,css,html,svg,png,webmanifest}"],
        navigateFallback: "index.html",
        // Gemini API 요청은 서비스 워커가 가로채지 않는다(오프라인 캐시 없음).
        navigateFallbackDenylist: [/^\/v1beta\//],
        runtimeCaching: [],
        cleanupOutdatedCaches: true,
        // 새 서비스 워커는 대기 상태로 두고, 사용자가 배너에서 새로고침을 누를 때 활성화한다.
        clientsClaim: true,
        skipWaiting: false,
      },
      devOptions: {
        enabled: false,
      },
    }),
  ],
  build: {
    target: "es2022",
    sourcemap: false,
  },
});
