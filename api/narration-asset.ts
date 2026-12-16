import type { ApiRequest, ApiResponse } from "./_lib/types.js";
import { createHash, timingSafeEqual } from "node:crypto";
import { allow, authFailed } from "./_lib/guard.js";
export default async function handler(req: ApiRequest, res: ApiResponse) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") return res.status(405).end();
  if (!allow(req, res, "asset", 120)) return;
  const base = process.env.SUPABASE_URL?.replace(/\/$/, ""),
    key = process.env.SUPABASE_SERVICE_ROLE_KEY,
    pass = process.env.NARRATION_ADMIN_PASSWORD;
  if (!base || !key || !pass)
    return res.status(503).json({ error: "Private storage not configured" });
  const token = (req.headers.authorization || "").replace(/^Bearer /, "");
  const hash = (s: string) => createHash("sha256").update(s).digest();
  const { action, level, segment, audio } = req.body || {};
  if (
    typeof level !== "number" ||
    typeof segment !== "number" ||
    !Number.isInteger(level) ||
    level < 1 ||
    level > 35 ||
    !Number.isInteger(segment) ||
    segment < 1 ||
    segment > 9
  )
    return res.status(400).json({ error: "Invalid segment" });
  const headers = { apikey: key, Authorization: "Bearer " + key };
  const path =
    "focus-" +
    String(level).padStart(2, "0") +
    "/" +
    String(segment).padStart(2, "0") +
    ".mp3";
  try {
    if (action === "approve") {
      if (!timingSafeEqual(hash(token), hash(pass))) {
        await authFailed(req);
        return res.status(401).end();
      }
      if (
        typeof audio !== "string" ||
        audio.length > 4000000 ||
        !/^[A-Za-z0-9+/]+={0,2}$/.test(audio)
      )
        return res.status(400).end();
      const bytes = Buffer.from(audio, "base64");
      if (
        bytes.length < 128 ||
        !(
          bytes.subarray(0, 3).toString() === "ID3" ||
          (bytes[0] === 255 && (bytes[1] & 224) === 224)
        )
      )
        return res.status(400).json({ error: "Invalid MP3" });
      const up = await fetch(
        base + "/storage/v1/object/levels-narration/" + path,
        {
          method: "POST",
          headers: {
            ...headers,
            "Content-Type": "audio/mpeg",
            "x-upsert": "true",
          },
          body: new Uint8Array(bytes),
        },
      );
      if (!up.ok)
        return res.status(502).json({ error: "Storage upload failed" });
      const row = await fetch(
        base + "/rest/v1/narration_assets?on_conflict=focus_level,segment",
        {
          method: "POST",
          headers: {
            ...headers,
            "Content-Type": "application/json",
            Prefer: "resolution=merge-duplicates",
          },
          body: JSON.stringify({
            focus_level: level,
            segment,
            object_path: path,
            approved_at: new Date().toISOString(),
          }),
        },
      );
      if (!row.ok)
        return res
          .status(502)
          .json({ error: "Asset registration failed; retry approval" });
      return res.json({ approved: true });
    }
    if (action !== "play" || !token) return res.status(401).end();
    const u = await fetch(base + "/auth/v1/user", {
      headers: { apikey: key, Authorization: "Bearer " + token },
    });
    if (!u.ok) return res.status(401).end();
    const user = (await u.json()) as { id: string };
    const ent = await fetch(
      base +
        "/rest/v1/audio_entitlements?select=sku&user_id=eq." +
        encodeURIComponent(user.id) +
        "&sku=eq.narration-focus-" +
        level,
      { headers },
    );
    if (!ent.ok) return res.status(502).end();
    if (!((await ent.json()) as unknown[]).length)
      return res.status(403).json({ error: "Purchase required" });
    const asset = await fetch(
      base +
        "/rest/v1/narration_assets?select=object_path&focus_level=eq." +
        level +
        "&segment=eq." +
        segment,
      { headers },
    );
    if (!asset.ok) return res.status(502).end();
    const rows = (await asset.json()) as unknown[];
    if (!rows.length) return res.status(404).end();
    const stream = await fetch(
      base + "/storage/v1/object/authenticated/levels-narration/" + path,
      { headers },
    );
    if (!stream.ok) return res.status(502).end();
    res.setHeader("Content-Type", "audio/mpeg");
    return res.send(Buffer.from(await stream.arrayBuffer()));
  } catch {
    return res.status(502).json({ error: "Audio service unavailable" });
  }
}
