import { download } from "@/lib/drive";
import { isAuthed } from "@/lib/journal-auth";

/** 구글 드라이브의 사진을 잠금을 푼 사람에게만 보여준다 */
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!(await isAuthed())) return new Response("Unauthorized", { status: 401 });
  const { id } = await params;
  try {
    const file = await download(id);
    return new Response(file.body, {
      headers: {
        "content-type": file.headers.get("content-type") ?? "application/octet-stream",
        // 한 번 올린 사진은 바뀌지 않는다
        "cache-control": "private, max-age=31536000, immutable",
      },
    });
  } catch {
    return new Response("Not found", { status: 404 });
  }
}
