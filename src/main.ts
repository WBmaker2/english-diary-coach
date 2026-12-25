import "./styles/main.css";
import "./styles/print.css";
import { startRouter } from "./app/router";
import { store } from "./app/store";

type UpdateSW = (reloadPage?: boolean) => Promise<void>;

async function bootstrap(): Promise<void> {
  await store.init();

  const skipLink = document.getElementById("skip-link");
  skipLink?.addEventListener("click", (event) => {
    event.preventDefault();
    const main = document.getElementById("main");
    main?.focus();
  });

  startRouter();

  if (import.meta.env.PROD) {
    try {
      const [{ registerSW }, { showPwaUpdateBanner }] = await Promise.all([
        import("virtual:pwa-register"),
        import("./ui/pwa-update"),
      ]);
      let updateSW: UpdateSW | null = null;
      updateSW = registerSW({
        immediate: true,
        onNeedRefresh() {
          if (!updateSW) return;
          showPwaUpdateBanner(() => updateSW!(true));
        },
      });
    } catch {
      // 서비스 워커를 지원하지 않아도 앱의 나머지 기능은 그대로 동작한다.
    }
  }
}

void bootstrap();
