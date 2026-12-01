/**
 * 구글 드라이브 저장소. 매매 기록(JSON 파일 하나)과 사진을 "alt-moa 매매기록" 폴더에 둔다.
 * 권한은 drive.file 이라 이 앱이 만든 파일만 보인다.
 * 연결 값(GOOGLE_REFRESH_TOKEN)은 scripts/google-auth.mjs 로 받는다.
 */
import { randomUUID } from "node:crypto";

const API = "https://www.googleapis.com/drive/v3";
const UPLOAD = "https://www.googleapis.com/upload/drive/v3";
const FOLDER = "alt-moa 매매기록";

let access: { token: string; until: number } | null = null;
let folderId: string | null = null;

async function token() {
  if (access && Date.now() < access.until) return access.token;
  const { GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GOOGLE_REFRESH_TOKEN } = process.env;
  if (!GOOGLE_CLIENT_ID || !GOOGLE_CLIENT_SECRET || !GOOGLE_REFRESH_TOKEN) {
    throw new Error(
      "구글 드라이브 연결 값이 없습니다 (GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GOOGLE_REFRESH_TOKEN)",
    );
  }
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    body: new URLSearchParams({
      client_id: GOOGLE_CLIENT_ID,
      client_secret: GOOGLE_CLIENT_SECRET,
      refresh_token: GOOGLE_REFRESH_TOKEN,
      grant_type: "refresh_token",
    }),
  });
  const json = await res.json();
  if (!res.ok) {
    throw new Error(`구글 인증 실패: ${json.error_description ?? json.error ?? res.status}`);
  }
  access = { token: json.access_token, until: Date.now() + (json.expires_in - 60) * 1000 };
  return access.token;
}

async function api(url: string, init: RequestInit = {}) {
  const res = await fetch(url, {
    ...init,
    headers: { ...init.headers, authorization: `Bearer ${await token()}` },
  });
  if (!res.ok) {
    throw new Error(`구글 드라이브 오류 ${res.status}: ${(await res.text()).slice(0, 200)}`);
  }
  return res;
}

async function find(q: string): Promise<string | null> {
  const res = await api(`${API}/files?q=${encodeURIComponent(q)}&fields=files(id)&pageSize=1`);
  return (await res.json()).files[0]?.id ?? null;
}

async function folder() {
  if (folderId) return folderId;
  const type = "application/vnd.google-apps.folder";
  folderId =
    (await find(`name='${FOLDER}' and mimeType='${type}' and trashed=false`)) ??
    (
      await (
        await api(`${API}/files?fields=id`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ name: FOLDER, mimeType: type }),
        })
      ).json()
    ).id;
  return folderId!;
}

/** 폴더 안에 새 파일을 만들고 파일 ID를 돌려준다 */
export async function upload(name: string, mime: string, body: Uint8Array | string) {
  const boundary = `altmoa-${randomUUID()}`;
  const meta = JSON.stringify({ name, parents: [await folder()] });
  const res = await api(`${UPLOAD}/files?uploadType=multipart&fields=id`, {
    method: "POST",
    headers: { "content-type": `multipart/related; boundary=${boundary}` },
    body: Buffer.concat([
      Buffer.from(
        `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n` +
          `--${boundary}\r\nContent-Type: ${mime}\r\n\r\n`,
      ),
      Buffer.from(body),
      Buffer.from(`\r\n--${boundary}--`),
    ]),
  });
  return (await res.json()).id as string;
}

/** 파일 내용 그대로 (사진을 브라우저로 넘길 때 쓴다) */
export function download(id: string) {
  return api(`${API}/files/${encodeURIComponent(id)}?alt=media`);
}

export async function remove(id: string) {
  await api(`${API}/files/${encodeURIComponent(id)}`, { method: "DELETE" });
}

/** 폴더 안의 JSON 파일을 읽는다. 없으면 null */
export async function readJson<T>(name: string): Promise<{ id: string; data: T } | null> {
  const id = await find(`name='${name}' and '${await folder()}' in parents and trashed=false`);
  if (!id) return null;
  return { id, data: (await (await download(id)).json()) as T };
}

/** id 가 있으면 그 파일을 덮어쓰고, 없으면 새로 만든다 */
export async function writeJson(name: string, data: unknown, id: string | null) {
  const body = JSON.stringify(data);
  if (!id) return upload(name, "application/json", body);
  await api(`${UPLOAD}/files/${id}?uploadType=media`, {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body,
  });
  return id;
}
