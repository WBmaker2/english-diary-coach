#!/usr/bin/env node
/**
 * 빌드 예산 점검 (백엔드 없음·정적 앱 품질 확인)
 * - 첫 화면 로드에 필요한 HTML + CSS + JS의 gzip 합계가 150KB 이하인지 확인
 * - 빌드된 index.html에 CSP 메타와 매니페스트 링크가 있는지 확인
 * - 외부 폰트·CDN·분석 도구 흔적이 없는지 확인
 */
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";

const dist = path.resolve("dist");
const BUDGET_BYTES = 150 * 1024;
const failures = [];

function fail(message) {
  failures.push(message);
  console.error(`✗ ${message}`);
}

function resolveDistPath(url) {
  let clean = url.replace(/^https?:\/\/[^/]+/, "").split(/[?#]/)[0];
  clean = clean.replace(/^\.?\//, "");
  if (clean.startsWith("english-diary-coach/")) clean = clean.slice("english-diary-coach/".length);
  return path.join(dist, clean);
}

if (!fs.existsSync(dist)) {
  console.error("dist/가 없어요. 먼저 `npm run build`를 실행해 주세요.");
  process.exit(1);
}

const indexPath = path.join(dist, "index.html");
if (!fs.existsSync(indexPath)) fail("dist/index.html이 없어요.");
const html = fs.readFileSync(indexPath, "utf8");

const initialFiles = [{ label: "index.html", file: indexPath }];
for (const match of html.matchAll(/<script[^>]+src="([^"]+)"/g)) {
  if (match[1]) initialFiles.push({ label: match[1], file: resolveDistPath(match[1]) });
}
for (const match of html.matchAll(/<link[^>]+rel="stylesheet"[^>]+href="([^"]+)"/g)) {
  if (match[1]) initialFiles.push({ label: match[1], file: resolveDistPath(match[1]) });
}
for (const match of html.matchAll(/<link[^>]+href="([^"]+)"[^>]+rel="stylesheet"/g)) {
  if (match[1]) initialFiles.push({ label: match[1], file: resolveDistPath(match[1]) });
}

let totalGzip = 0;
console.log("첫 화면 로드 파일 (gzip):");
for (const { label, file } of initialFiles) {
  if (!fs.existsSync(file)) {
    fail(`첫 화면 파일을 찾을 수 없어요: ${label} → ${file}`);
    continue;
  }
  const gzip = zlib.gzipSync(fs.readFileSync(file), { level: 9 }).length;
  totalGzip += gzip;
  console.log(`  ${path.basename(file).padEnd(32)} ${(gzip / 1024).toFixed(1)} KB`);
}
console.log(`  합계${" ".repeat(34)} ${(totalGzip / 1024).toFixed(1)} KB / 150 KB`);
if (totalGzip > BUDGET_BYTES) {
  fail(`첫 화면 gzip 합계가 예산을 넘었어요: ${(totalGzip / 1024).toFixed(1)} KB > 150 KB`);
}

// CSP·매니페스트·서비스 워커
const csp = /http-equiv="Content-Security-Policy"\s+content="([^"]+)"/.exec(html)?.[1] ?? "";
if (!csp.includes("default-src 'self'")) fail("index.html에 default-src 'self' CSP가 없어요.");
if (!csp.includes("connect-src 'self' https://generativelanguage.googleapis.com")) {
  fail("CSP connect-src가 Gemini API로만 제한되어 있지 않아요.");
}
if (!csp.includes("script-src 'self'")) fail("CSP script-src 'self'가 없어요.");
if (!/rel="manifest"/.test(html)) fail("index.html에 manifest 링크가 없어요.");
for (const required of ["manifest.webmanifest", "sw.js", "icons/icon-192.png", "icons/icon-512.png"]) {
  if (!fs.existsSync(path.join(dist, required))) fail(`dist/${required}가 없어요.`);
}

// 외부 폰트·CDN·분석 도구 흔적
const bannedPatterns = [
  /fonts\.googleapis\.com/i,
  /fonts\.gstatic\.com/i,
  /cdn\.jsdelivr\.net/i,
  /unpkg\.com/i,
  /cdnjs\.cloudflare\.com/i,
  /google-analytics\.com/i,
  /googletagmanager\.com/i,
  /https:\/\/ajax\.googleapis\.com/i,
];
const initialContents = initialFiles
  .filter(({ file }) => fs.existsSync(file))
  .map(({ file }) => fs.readFileSync(file, "utf8"))
  .join("\n");
for (const pattern of bannedPatterns) {
  if (pattern.test(initialContents)) fail(`외부 폰트·CDN·분석 도구 흔적이 있어요: ${pattern}`);
}

// 첫 화면 번들에 허용되지 않은 외부 도메인이 있는지 (Gemini API, SVG 네임스페이스 제외)
const urls = new Set(
  [...initialContents.matchAll(/https?:\/\/[A-Za-z0-9._-]+(?::\d+)?/g)].map((m) => m[0]),
);
const allowedHosts = new Set([
  "https://generativelanguage.googleapis.com",
  "http://www.w3.org",
  "https://www.w3.org",
]);
for (const url of urls) {
  if (!allowedHosts.has(url)) fail(`허용되지 않은 외부 주소가 첫 화면 번들에 있어요: ${url}`);
}

if (failures.length > 0) {
  console.error(`\n예산 점검 실패 ${failures.length}건`);
  process.exit(1);
}
console.log("\n✓ 빌드 예산 점검 통과 (gzip 150KB 이하, CSP·매니페스트·외부 도구 없음)");
