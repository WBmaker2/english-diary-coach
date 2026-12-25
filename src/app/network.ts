type Listener = () => void;

const listeners = new Set<Listener>();

export function isOnline(): boolean {
  if (typeof navigator === "undefined") return true;
  return navigator.onLine !== false;
}

export function subscribeNetwork(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function emit(): void {
  for (const listener of [...listeners]) {
    try {
      listener();
    } catch {
      // 구독자 오류가 다른 구독자에게 번지지 않게 한다.
    }
  }
}

if (typeof window !== "undefined") {
  window.addEventListener("online", emit);
  window.addEventListener("offline", emit);
}
