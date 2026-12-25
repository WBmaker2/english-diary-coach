/**
 * Gemini API 키 보관.
 * - 기본: sessionStorage (탭을 닫으면 사라짐)
 * - "이 기기에 키 저장"을 켰을 때만 localStorage
 * 키는 이 모듈 밖(로그·DOM 속성·내보내기)으로 복사되지 않는다.
 */
export const API_KEY_STORAGE_KEY = "english-diary-coach:v1:apiKey";

export type ApiKeyLocation = "local" | "session" | null;

function readStorage(kind: "local" | "session"): string {
  try {
    const storage = kind === "local" ? window.localStorage : window.sessionStorage;
    return storage.getItem(API_KEY_STORAGE_KEY) ?? "";
  } catch {
    return "";
  }
}

function writeStorage(kind: "local" | "session", value: string | null): void {
  try {
    const storage = kind === "local" ? window.localStorage : window.sessionStorage;
    if (value === null) storage.removeItem(API_KEY_STORAGE_KEY);
    else storage.setItem(API_KEY_STORAGE_KEY, value);
  } catch {
    // 저장소가 막힌 브라우저(사생활 보호 모드 등)에서는 조용히 무시한다.
  }
}

export function getStoredApiKey(): string {
  const persisted = readStorage("local").trim();
  if (persisted) return persisted;
  return readStorage("session").trim();
}

export function getApiKeyLocation(): ApiKeyLocation {
  if (readStorage("local").trim()) return "local";
  if (readStorage("session").trim()) return "session";
  return null;
}

/** 키 저장. persist=false면 sessionStorage에만, true면 localStorage에만 둔다. */
export function saveApiKey(apiKey: string, persist: boolean): boolean {
  const trimmed = apiKey.trim();
  if (!trimmed) return false;
  if (persist) {
    writeStorage("local", trimmed);
    writeStorage("session", null);
  } else {
    writeStorage("session", trimmed);
    writeStorage("local", null);
  }
  return true;
}

/** 두 저장소에서 모두 삭제 */
export function clearApiKey(): void {
  writeStorage("local", null);
  writeStorage("session", null);
}

/** 저장된 키가 있으면 보관 위치만 바꾼다 ("이 기기에 저장" 체크 변경 시) */
export function moveApiKeyPersistence(persist: boolean): boolean {
  const key = getStoredApiKey();
  if (!key) return false;
  return saveApiKey(key, persist);
}

/** 화면 표시용 마스킹. 키 전체나 앞부분은 보여 주지 않는다. */
export function maskApiKey(apiKey: string): string {
  const trimmed = apiKey.trim();
  if (trimmed.length >= 12) return `••••••••${trimmed.slice(-4)}`;
  return "••••••••";
}

export function apiKeyHint(apiKey: string): string {
  return apiKey.trim().length >= 12 ? `끝 4자리 ${apiKey.trim().slice(-4)}` : "저장됨";
}
