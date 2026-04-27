import { NextRequest, NextResponse } from "next/server";
import { hasZaiKeys, nextZaiKey, reportKeyResult } from "@/lib/zai";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const OPENAI_KEY = process.env.OPENAI_API_KEY;

const ZAI_TTS_BASE =
  process.env.ZAI_TTS_BASE_URL || "https://open.bigmodel.cn/api/paas/v4";
const ZAI_TTS_MODEL = process.env.ZAI_TTS_MODEL || "glm-tts";
const ZAI_TTS_VOICE = process.env.ZAI_TTS_VOICE || "xiaochen";

const EDGE_VOICE = process.env.EDGE_TTS_VOICE || "en-US-EmmaMultilingualNeural";

/**
 * POST /api/avatar/tts
 * Text → audio (WAV or MP3). Tries backends in order:
 *   1. OpenAI TTS       (if OPENAI_API_KEY is set — highest quality)
 *   2. Z.AI GLM-TTS     (if ZAI keys have glm-tts access)
 *   3. Microsoft Edge TTS (free, no key needed — always available)
 */
export async function POST(req: NextRequest) {
  const { text } = (await req.json()) as { text?: string };
  if (!text || text.length === 0) {
    return NextResponse.json({ error: "text is required" }, { status: 400 });
  }

  // ── 1. OpenAI TTS ────────────────────────────────────────────────────
  if (OPENAI_KEY) {
    try {
      const r = await fetch("https://api.openai.com/v1/audio/speech", {
        method: "POST",
        headers: {
          authorization: `Bearer ${OPENAI_KEY}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          model: process.env.OPENAI_TTS_MODEL || "tts-1",
          voice: process.env.OPENAI_TTS_VOICE || "alloy",
          input: text,
          response_format: "wav",
        }),
      });
      if (r.ok) {
        const wav = await r.arrayBuffer();
        return new NextResponse(wav, {
          status: 200,
          headers: { "content-type": "audio/wav" },
        });
      }
    } catch {}
  }

  // ── 2. Z.AI GLM-TTS ─────────────────────────────────────────────────
  if (hasZaiKeys()) {
    const ctx = nextZaiKey();
    if (ctx) {
      try {
        const r = await fetch(`${ZAI_TTS_BASE}/audio/speech`, {
          method: "POST",
          headers: {
            authorization: `Bearer ${ctx.key}`,
            "content-type": "application/json",
          },
          body: JSON.stringify({
            model: ZAI_TTS_MODEL,
            voice: ZAI_TTS_VOICE,
            input: text,
            response_format: "wav",
          }),
        });
        if (r.ok) {
          reportKeyResult(ctx.key, true);
          const wav = await r.arrayBuffer();
          return new NextResponse(wav, {
            status: 200,
            headers: { "content-type": "audio/wav" },
          });
        }
        reportKeyResult(ctx.key, false, `glm-tts ${r.status}`);
      } catch {}
    }
  }

  // ── 3. Microsoft Edge TTS (free, no API key) ─────────────────────────
  try {
    const { EdgeTTS } = await import("edge-tts-universal");
    const tts = new EdgeTTS(text, EDGE_VOICE);
    const result = await tts.synthesize();
    const mp3 = await result.audio.arrayBuffer();
    return new NextResponse(mp3, {
      status: 200,
      headers: { "content-type": "audio/mpeg" },
    });
  } catch (e: any) {
    return NextResponse.json(
      { error: `All TTS backends failed. Edge TTS: ${e?.message?.slice(0, 200)}` },
      { status: 502 }
    );
  }
}
