/** 매매 기록 잠금. 환경 변수 JOURNAL_PASSWORD 하나로 잠근다 */
import { createHmac, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";

const COOKIE = "journal";

const same = (a: string, b: string) => {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

/** 쿠키에 넣는 값. 비밀번호 자체가 아니라 거기서 만든 서명 */
const sign = (password: string) =>
  createHmac("sha256", password).update("alt-moa-journal").digest("hex");

export async function isAuthed() {
  const password = process.env.JOURNAL_PASSWORD;
  if (!password) return false;
  const value = (await cookies()).get(COOKIE)?.value;
  return !!value && same(value, sign(password));
}

/** 비밀번호가 맞으면 30일짜리 쿠키를 심는다 */
export async function signIn(input: string) {
  const password = process.env.JOURNAL_PASSWORD;
  if (!password || !same(input, password)) return false;
  (await cookies()).set(COOKIE, sign(password), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 30 * 86_400,
  });
  return true;
}
