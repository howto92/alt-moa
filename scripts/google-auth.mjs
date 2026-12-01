/**
 * 구글 드라이브 연결 (한 번만 실행)
 *   node scripts/google-auth.mjs
 * .env.local 의 GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET 으로 구글 로그인 창을 띄우고,
 * 허용하면 받은 GOOGLE_REFRESH_TOKEN 을 .env.local 에 적는다 (화면에는 찍지 않는다).
 * 권한은 drive.file — 이 앱이 만든 파일만 볼 수 있다.
 */
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { randomBytes } from "node:crypto";

const ENV = ".env.local";
const PORT = 53682;
const REDIRECT = `http://127.0.0.1:${PORT}`;

const text = readFileSync(ENV, "utf8");
const env = Object.fromEntries(
  text
    .split(/\r?\n/)
    .map((l) => l.match(/^\s*([A-Z_]+)\s*=\s*(.*)$/))
    .filter(Boolean)
    .map((m) => [m[1], m[2].trim().replace(/^["']|["']$/g, "")]),
);
const { GOOGLE_CLIENT_ID: id, GOOGLE_CLIENT_SECRET: secret } = env;
if (!id || !secret) {
  console.error(".env.local 에 GOOGLE_CLIENT_ID 와 GOOGLE_CLIENT_SECRET 을 먼저 넣어 주세요.");
  process.exit(1);
}

const state = randomBytes(16).toString("hex");
const authUrl =
  "https://accounts.google.com/o/oauth2/v2/auth?" +
  new URLSearchParams({
    client_id: id,
    redirect_uri: REDIRECT,
    response_type: "code",
    scope: "https://www.googleapis.com/auth/drive.file",
    access_type: "offline",
    prompt: "consent",
    state,
  });

const server = createServer(async (req, res) => {
  const url = new URL(req.url, REDIRECT);
  const done = (message, ok) => {
    res.writeHead(200, { "content-type": "text/plain; charset=utf-8" });
    res.end(message);
    console.log(message);
    server.close();
    process.exit(ok ? 0 : 1);
  };
  if (!url.searchParams.has("code") && !url.searchParams.has("error")) {
    res.writeHead(404).end();
    return;
  }
  if (url.searchParams.get("state") !== state) return done("요청이 일치하지 않습니다. 다시 실행해 주세요.", false);
  if (url.searchParams.has("error")) return done(`구글이 거절했습니다: ${url.searchParams.get("error")}`, false);

  const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    body: new URLSearchParams({
      code: url.searchParams.get("code"),
      client_id: id,
      client_secret: secret,
      redirect_uri: REDIRECT,
      grant_type: "authorization_code",
    }),
  });
  const json = await tokenRes.json();
  if (!tokenRes.ok || !json.refresh_token) {
    return done(`토큰을 받지 못했습니다: ${json.error ?? tokenRes.status} ${json.error_description ?? ""}`, false);
  }
  // 이전 값이 있으면 지우고 새로 적는다
  const kept = readFileSync(ENV, "utf8")
    .split(/\r?\n/)
    .filter((l) => !/^\s*GOOGLE_REFRESH_TOKEN\s*=/.test(l))
    .join("\n")
    .replace(/\n*$/, "\n");
  writeFileSync(ENV, kept);
  appendFileSync(ENV, `GOOGLE_REFRESH_TOKEN=${json.refresh_token}\n`);
  done("연결됐습니다. 이 창은 닫아도 됩니다. (.env.local 에 GOOGLE_REFRESH_TOKEN 을 적었습니다)", true);
});

server.listen(PORT, "127.0.0.1", () => {
  console.log("아래 주소를 브라우저에서 열고 구글 계정으로 허용해 주세요:\n");
  console.log(authUrl + "\n");
});
