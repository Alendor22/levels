import { readBlob } from "./_lib/blob.js";
import type { ApiRequest, ApiResponse } from "./_lib/types.js";
import { put, get } from "@vercel/blob";
import { createHash, timingSafeEqual } from "node:crypto";
import { allow, authFailed } from "./_lib/guard.js";
const digest = (b: Buffer | string) =>
  createHash("sha256").update(b).digest("hex");
export default async function handler(req: ApiRequest, res: ApiResponse) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") return res.status(405).end();
  if (!allow(req, res, "migrate", 360)) return;
  const pass = process.env.NARRATION_ADMIN_PASSWORD,
    token = process.env.BLOB_READ_WRITE_TOKEN;
  if (!pass || !token)
    return res.status(503).json({ error: "Storage not configured" });
  if (
    !timingSafeEqual(
      Buffer.from(digest(pass)),
      Buffer.from(
        digest((req.headers.authorization || "").replace(/^Bearer /, "")),
      ),
    )
  ) {
    await authFailed(req);
    return res.status(401).json({ error: "Invalid password" });
  }
  const { name, audio } = req.body || {};
  if (
    typeof name !== "string" ||
    !/^focus-(0[1-9]|[12][0-9]|3[0-5])-0[1-9]\.mp3$/.test(name || "") ||
    typeof audio !== "string" ||
    audio.length > 4000000 ||
    !/^[A-Za-z0-9+/]+={0,2}$/.test(audio)
  )
    return res.status(400).json({ error: "Invalid recording" });
  const bytes = Buffer.from(audio, "base64");
  if (
    bytes.length < 128 ||
    !(
      bytes.subarray(0, 3).toString() === "ID3" ||
      (bytes[0] === 255 && (bytes[1] & 224) === 224)
    )
  )
    return res.status(400).json({ error: "Invalid MP3" });
  const sha = digest(bytes),
    path = "narration/drafts/" + name.replace(".mp3", "") + "-" + sha + ".mp3";
  try {
    let stored = await get(path, { access: "private", token, useCache: false });
    if (!stored) {
      try {
        await put(path, bytes, {
          access: "private",
          token,
          addRandomSuffix: false,
          contentType: "audio/mpeg",
        });
      } catch (e) {
        stored = await get(path, { access: "private", token, useCache: false });
        if (!stored) throw e;
      }
      if (!stored)
        stored = await get(path, { access: "private", token, useCache: false });
    }
    if (!stored?.stream)
      return res.status(502).json({ error: "Readback failed" });
    const verified = await readBlob(stored.stream);
    const size = verified.length;
    if (digest(verified) !== sha || size !== bytes.length)
      return res.status(502).json({ error: "Integrity mismatch" });
    return res.json({ verified: true, sha256: sha, size, path });
  } catch (e) {
    console.error(
      "Narration migration failed",
      e instanceof Error ? e.name : "Unknown error",
    );
    return res
      .status(502)
      .json({ error: "Blob transfer failed; retry safely" });
  }
}
