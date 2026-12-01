import { upload } from "@/lib/drive";
import { isAuthed } from "@/lib/journal-auth";

/** Vercel 이 받는 요청 크기가 4.5MB 까지라 그보다 작게 잡는다 */
const MAX = 4 * 1024 * 1024;

/** 매매 기록에 붙일 사진을 구글 드라이브에 올리고 파일 ID를 돌려준다 */
export async function POST(request: Request) {
  if (!(await isAuthed())) return new Response("Unauthorized", { status: 401 });
  const file = (await request.formData()).get("file");
  if (!(file instanceof File) || !file.type.startsWith("image/")) {
    return Response.json({ error: "사진 파일만 올릴 수 있습니다." }, { status: 400 });
  }
  if (file.size > MAX) {
    return Response.json({ error: "사진은 4MB 이하만 올릴 수 있습니다." }, { status: 413 });
  }
  try {
    const name = `${new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-")}-${file.name}`;
    const id = await upload(name, file.type, new Uint8Array(await file.arrayBuffer()));
    return Response.json({ id });
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : String(e) }, { status: 502 });
  }
}
