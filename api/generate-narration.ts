import type { ApiRequest, ApiResponse } from "./_lib/types.js";
import { createHash, timingSafeEqual } from "node:crypto";
import { allow, authFailed } from "./_lib/guard.js";
const hash = (s: string) => createHash("sha256").update(s).digest();
export default async function handler(req: ApiRequest, res: ApiResponse) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") return res.status(405).end();
  if (!allow(req, res, "generate", 20)) return;
  const secret = process.env.NARRATION_ADMIN_PASSWORD,
    key = process.env.OPENAI_API_KEY;
  if (!secret || !key)
    return res.status(503).json({ error: "Generator not configured" });
  const auth =
    typeof req.headers.authorization === "string"
      ? req.headers.authorization
      : "";
  if (!timingSafeEqual(hash(auth), hash("Bearer " + secret))) {
    await authFailed(req);
    return res.status(401).json({ error: "Unauthorized" });
  }
  const { voice, text } = req.body || {};
  if (
    typeof voice !== "string" ||
    !["cedar", "marin", "onyx"].includes(voice) ||
    typeof text !== "string" ||
    !text.trim() ||
    text.length > 1000
  )
    return res.status(400).json({ error: "Invalid voice or script" });
  try {
    const r = await fetch("https://api.openai.com/v1/audio/speech", {
      method: "POST",
      headers: {
        Authorization: "Bearer " + key,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: "gpt-4o-mini-tts",
        voice,
        input: text,
        instructions:
          "Warm, natural, calm meditation narrator. Conversational low energy, gentle inflection, deliberate pauses, no theatrical whispering.",
        response_format: "mp3",
      }),
      signal: AbortSignal.timeout(45000),
    });
    if (!r.ok)
      return res
        .status(502)
        .json({ error: "Speech service returned " + r.status });
    res.setHeader("Content-Type", "audio/mpeg");
    return res.status(200).send(Buffer.from(await r.arrayBuffer()));
  } catch {
    return res.status(502).json({ error: "Generation failed or timed out" });
  }
}
