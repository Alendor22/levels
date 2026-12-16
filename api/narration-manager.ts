import { readBlob } from "./_lib/blob.js";
import type { ListBlobResult } from "@vercel/blob";
import type { ApiRequest, ApiResponse } from "./_lib/types.js";
import { list, get, put } from "@vercel/blob";
import { createHash, timingSafeEqual } from "node:crypto";
import { allow, authFailed } from "./_lib/guard.js";
const hash = (s: string | Buffer) => createHash("sha256").update(s).digest();
export default async function handler(req: ApiRequest, res: ApiResponse) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") return res.status(405).end();
  if (!allow(req, res, "manager", 120)) return;
  const token = process.env.BLOB_READ_WRITE_TOKEN,
    pass = process.env.NARRATION_ADMIN_PASSWORD;
  if (!token || !pass) return res.status(503).json({ error: "Not configured" });
  if (
    !timingSafeEqual(
      hash(pass),
      hash((req.headers.authorization || "").replace(/^Bearer /, "")),
    )
  ) {
    await authFailed(req);
    return res.status(401).json({ error: "Invalid password" });
  }
  const { action, path } = req.body || {};
  const valid = (p: unknown): p is string =>
    typeof p === "string" &&
    /^narration\/drafts\/focus-(0[1-9]|[12][0-9]|3[0-5])-0[1-9]-[a-f0-9]{64}\.mp3$/.test(
      p,
    );
  try {
    if (action === "list") {
      let cursor: string | undefined,
        items: { path: string; size: number }[] = [];
      do {
        const r: ListBlobResult = await list({
          prefix: "narration/drafts/",
          token,
          cursor,
          limit: 1000,
        });
        items.push(
          ...r.blobs
            .filter((b) => valid(b.pathname))
            .map((b) => ({ path: b.pathname, size: b.size })),
        );
        cursor = r.hasMore ? r.cursor : undefined;
      } while (cursor);
      return res.json({ items });
    }
    if (action === "approved") {
      let cursor: string | undefined,
        items: string[] = [];
      do {
        const r: ListBlobResult = await list({
          prefix: "narration/approved/",
          token,
          cursor,
          limit: 1000,
        });
        items.push(...r.blobs.map((b) => b.pathname));
        cursor = r.hasMore ? r.cursor : undefined;
      } while (cursor);
      return res.json({ items });
    }
    if (action === "playApproved") {
      if (
        typeof path !== "string" ||
        !/^narration\/approved\/focus-(0[1-9]|[12][0-9]|3[0-5])-0[1-9]\.mp3$/.test(
          path,
        )
      )
        return res.status(400).end();
    } else if (!valid(path)) return res.status(400).end();
    if (typeof path !== "string") return res.status(400).end();
    const b = await get(path, { access: "private", token, useCache: false });
    if (!b?.stream) return res.status(404).end();
    const bytes = await readBlob(b.stream);
    if (action === "audition" || action === "playApproved") {
      res.setHeader("Content-Type", "audio/mpeg");
      return res.send(bytes);
    }
    if (action === "approve") {
      const expected = path.match(/-([a-f0-9]{64})\.mp3$/)?.[1];
      if (hash(bytes).toString("hex") !== expected)
        return res.status(409).json({ error: "Integrity mismatch" });
      const target = path
        .replace("/drafts/", "/approved/")
        .replace(/-[a-f0-9]{64}\.mp3$/, ".mp3");
      await put(target, bytes, {
        access: "private",
        token,
        addRandomSuffix: false,
        allowOverwrite: true,
        contentType: "audio/mpeg",
      });
      return res.json({ approved: true, path: target });
    }
    return res.status(400).end();
  } catch {
    return res.status(502).json({ error: "Storage operation failed" });
  }
}
