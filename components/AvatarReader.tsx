"use client";

import { useEffect, useRef, useState } from "react";

type Props = {
  text: string;
  scoreLabel?: string;
};

const PUBLIC_APP_ID    = process.env.NEXT_PUBLIC_SPATIALREAL_APP_ID;
const PUBLIC_REGION    = process.env.NEXT_PUBLIC_SPATIALREAL_REGION || "us-west";
const PUBLIC_AVATAR_ID = process.env.NEXT_PUBLIC_SPATIALREAL_AVATAR_ID;

const SDK_SAMPLE_RATE = 24000;
const BYTES_PER_SAMPLE = 2;
const CHUNK_DURATION_S = 0.5;
const CHUNK_BYTES = SDK_SAMPLE_RATE * BYTES_PER_SAMPLE * CHUNK_DURATION_S;

type Status =
  | "idle"
  | "minting"
  | "loading-model"
  | "loading-avatar"
  | "connecting"
  | "connected"
  | "generating-speech"
  | "ready"
  | "speaking"
  | "paused"
  | "error";

export default function AvatarReader({ text, scoreLabel }: Props) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const sdkRef = useRef<any>(null);
  const viewRef = useRef<any>(null);
  const pcmCacheRef = useRef<ArrayBuffer | null>(null);
  const [status, setStatus] = useState<Status>("idle");
  const [err, setErr] = useState<string | null>(null);
  const [open, setOpen] = useState(false);

  const configured = Boolean(PUBLIC_APP_ID && PUBLIC_AVATAR_ID);

  useEffect(() => () => {
    teardown();
    if (typeof window !== "undefined") window.speechSynthesis?.cancel?.();
  }, []);

  function teardown() {
    try {
      viewRef.current?.controller?.interrupt?.();
      viewRef.current?.controller?.close?.();
      viewRef.current?.dispose?.();
    } catch {}
    viewRef.current = null;
  }

  const fullText = `${scoreLabel ? scoreLabel + " " : ""}${text}`;

  /**
   * Fetch WAV from the TTS API, decode it via AudioContext (handles any
   * source sample-rate), resample to SDK_SAMPLE_RATE, and return PCM16 S16LE.
   */
  async function fetchTtsAudio(message: string): Promise<ArrayBuffer> {
    const r = await fetch("/api/avatar/tts", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ text: message }),
    });
    if (!r.ok) {
      const data = await r.json().catch(() => ({}));
      throw new Error(data?.error ?? `TTS failed (${r.status})`);
    }
    const wavBuf = await r.arrayBuffer();

    // Decode WAV → Float32 at the target sample rate
    const offCtx = new OfflineAudioContext(1, 1, SDK_SAMPLE_RATE);
    const audioBuf = await offCtx.decodeAudioData(wavBuf);

    // If source rate differs from SDK rate, resample
    let float32: Float32Array;
    if (audioBuf.sampleRate !== SDK_SAMPLE_RATE) {
      const resampleCtx = new OfflineAudioContext(
        1,
        Math.ceil(audioBuf.duration * SDK_SAMPLE_RATE),
        SDK_SAMPLE_RATE
      );
      const src = resampleCtx.createBufferSource();
      src.buffer = audioBuf;
      src.connect(resampleCtx.destination);
      src.start();
      const resampled = await resampleCtx.startRendering();
      float32 = resampled.getChannelData(0);
    } else {
      float32 = audioBuf.getChannelData(0);
    }

    // Float32 → PCM16 S16LE
    const pcm = new ArrayBuffer(float32.length * 2);
    const view = new DataView(pcm);
    for (let i = 0; i < float32.length; i++) {
      const s = Math.max(-1, Math.min(1, float32[i]));
      view.setInt16(i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    }
    return pcm;
  }

  function streamPcmToController(pcm: ArrayBuffer) {
    const controller = viewRef.current?.controller;
    if (!controller) return;

    const total = pcm.byteLength;
    if (total === 0) return;

    const usable = total - (total % BYTES_PER_SAMPLE);
    let offset = 0;

    // Status transitions (idle→playing→idle) are driven by the SDK's
    // onConversationState callback — no manual setStatus("speaking") needed.
    function sendNextChunk() {
      if (!viewRef.current) return;
      const end = Math.min(offset + CHUNK_BYTES, usable);
      const chunk = pcm.slice(offset, end);
      const isLast = end >= usable;
      controller.send(chunk, isLast);
      offset = end;

      if (!isLast) {
        setTimeout(sendNextChunk, CHUNK_DURATION_S * 1000 * 0.8);
      }
    }

    sendNextChunk();
  }

  async function start() {
    setErr(null);
    setOpen(true);
    if (!configured) {
      setErr(
        "SpatialReal not configured — set NEXT_PUBLIC_SPATIALREAL_APP_ID + NEXT_PUBLIC_SPATIALREAL_AVATAR_ID in .env.local."
      );
      setStatus("error");
      return;
    }
    try {
      setStatus("loading-model");
      const sdkMod: any = await import("@spatialwalk/avatarkit");
      const {
        AvatarSDK,
        AvatarManager,
        AvatarView,
        Environment,
        DrivingServiceMode,
      } = sdkMod;

      if (!sdkRef.current) {
        await AvatarSDK.initialize(PUBLIC_APP_ID, {
          environment:
            PUBLIC_REGION === "ap-northeast" ? Environment.cn : Environment.intl,
          drivingServiceMode: DrivingServiceMode.sdk,
          audioFormat: { channelCount: 1, sampleRate: SDK_SAMPLE_RATE },
        });
        sdkRef.current = AvatarSDK;
      }

      setStatus("minting");
      const tokenRes = await fetch("/api/avatar/session-token", {
        method: "POST",
      });
      const tokenData = await tokenRes.json();
      if (!tokenRes.ok)
        throw new Error(tokenData?.error ?? "session token mint failed");
      AvatarSDK.setSessionToken(tokenData.sessionToken);

      setStatus("loading-avatar");
      const avatar = await AvatarManager.shared.load(PUBLIC_AVATAR_ID);
      const view = new AvatarView(avatar, containerRef.current);
      viewRef.current = view;

      // ── Wire all SDK event callbacks ──────────────────────────────

      // onFirstRendering: fires once when the avatar renders its first frame
      view.onFirstRendering = () => {
        console.log("[AvatarKit] first frame rendered");
      };

      // onConversationState: tracks playback state (idle / playing / paused)
      view.controller.onConversationState = (state: string) => {
        switch (state) {
          case "idle":
            setStatus("ready");
            break;
          case "playing":
            setStatus("speaking");
            break;
          case "paused":
            setStatus("paused");
            break;
        }
      };

      // onError: runtime errors from the SDK
      view.controller.onError = (error: any) => {
        console.error("[AvatarKit] error:", error?.code, error?.message);
        setErr(`Avatar error: ${error?.message ?? error?.code ?? "unknown"}`);
      };

      // initializeAudioContext must happen inside a user gesture context
      await view.controller.initializeAudioContext();

      setStatus("connecting");
      await view.controller.start();

      // onConnectionState: wait for WebSocket connection before sending audio
      await new Promise<void>((resolve) => {
        const timeout = setTimeout(() => {
          console.warn("[AvatarKit] connection timeout — proceeding with fallback");
          resolve();
        }, 15000);

        view.controller.onConnectionState = (state: string) => {
          switch (state) {
            case "connected":
              setStatus("connected");
              clearTimeout(timeout);
              resolve();
              break;
            case "failed":
              console.warn("[AvatarKit] connection failed — SDK fallback active");
              clearTimeout(timeout);
              resolve();
              break;
            case "connecting":
              setStatus("connecting");
              break;
          }
        };
      });

      await speak(fullText);
    } catch (e: any) {
      setErr(e?.message ?? "avatar init failed");
      setStatus("error");
    }
  }

  async function speak(message: string) {
    try {
      setStatus("generating-speech");

      let pcm = pcmCacheRef.current;
      if (!pcm) {
        try {
          pcm = await fetchTtsAudio(message);
          pcmCacheRef.current = pcm;
        } catch {
          // Server TTS unavailable — fall back to browser speechSynthesis
          speakBrowserTts(message);
          return;
        }
      }

      if (!pcm || pcm.byteLength === 0) {
        speakBrowserTts(message);
        return;
      }

      streamPcmToController(pcm);
    } catch (e: any) {
      setErr(e?.message ?? "speech generation failed");
      setStatus("error");
    }
  }

  /** Browser speechSynthesis fallback (no lip-sync, avatar idles). */
  function speakBrowserTts(message: string) {
    if (typeof window === "undefined" || !window.speechSynthesis) {
      setStatus("ready");
      return;
    }
    window.speechSynthesis.cancel();

    const doSpeak = () => {
      const voices = window.speechSynthesis.getVoices();
      const voice =
        voices.find((v) => v.lang.startsWith("en") && v.localService) ??
        voices.find((v) => v.lang.startsWith("en")) ??
        voices[0];

      const chunks = message.match(/[^.!?]+[.!?]+\s*/g) ?? [message];
      let idx = 0;
      const next = () => {
        if (idx >= chunks.length) { setStatus("ready"); return; }
        const u = new SpeechSynthesisUtterance(chunks[idx].trim());
        u.rate = 1.02;
        if (voice) u.voice = voice;
        u.onstart = () => setStatus("speaking");
        u.onend = () => { idx++; next(); };
        u.onerror = () => setStatus("ready");
        window.speechSynthesis.speak(u);
      };
      next();
    };

    if (window.speechSynthesis.getVoices().length > 0) {
      setTimeout(doSpeak, 50);
    } else {
      const cb = () => {
        window.speechSynthesis.removeEventListener("voiceschanged", cb);
        setTimeout(doSpeak, 50);
      };
      window.speechSynthesis.addEventListener("voiceschanged", cb);
      setTimeout(() => {
        window.speechSynthesis.removeEventListener("voiceschanged", cb);
        doSpeak();
      }, 1000);
    }
  }

  function stop() {
    try { viewRef.current?.controller?.interrupt?.(); } catch {}
    window.speechSynthesis?.cancel?.();
    teardown();
    setOpen(false);
    setStatus("idle");
  }

  function replay() {
    if (!viewRef.current) return;
    try { viewRef.current.controller.interrupt?.(); } catch {}
    speak(fullText);
  }

  const busy =
    status === "loading-model" ||
    status === "loading-avatar" ||
    status === "minting" ||
    status === "connecting" ||
    status === "connected" ||
    status === "generating-speech";

  return (
    <div className="glass rounded-2xl p-5">
      <div className="flex items-center justify-between gap-2 mb-2">
        <h2 className="text-lg font-semibold">Reviewer narrator</h2>
        <span className="tag">SpatialReal · GLM rationale</span>
      </div>
      <p className="text-sm text-white/60 mb-3">
        A SpatialReal digital human reads the LLM's evaluation aloud with
        lip-sync and body animation. Useful for blind reviewers and for an
        at-a-glance "verdict" presentation.
      </p>

      {!open ? (
        <button className="btn" onClick={start}>
          🔊 Hear the verdict
        </button>
      ) : (
        <>
          <div
            ref={containerRef}
            className="rounded-xl overflow-hidden border border-white/10 bg-black"
            style={{ width: "100%", height: 360 }}
          />
          <div className="mt-2 flex items-center justify-between gap-2 flex-wrap">
            <div className="text-xs text-white/60">
              <StatusPill status={status} configured={configured} />
            </div>
            <div className="flex gap-2">
              <button
                className="btn-ghost text-xs"
                onClick={replay}
                disabled={busy}
              >
                ↻ Replay
              </button>
              <button className="btn-ghost text-xs" onClick={stop}>
                ⏹ Close
              </button>
            </div>
          </div>
          {err && <div className="mt-2 text-xs text-warn">{err}</div>}
          {!configured && (
            <div className="mt-2 text-[11px] text-white/50">
              Drop these into <code>.env.local</code> and refresh:{" "}
              <code className="font-mono">NEXT_PUBLIC_SPATIALREAL_APP_ID</code>,{" "}
              <code className="font-mono">NEXT_PUBLIC_SPATIALREAL_AVATAR_ID</code>,{" "}
              <code className="font-mono">SPATIALREAL_API_KEY</code>.
            </div>
          )}
        </>
      )}
    </div>
  );
}

function StatusPill({
  status,
  configured,
}: {
  status: Status;
  configured: boolean;
}) {
  if (!configured)
    return <span className="text-warn">⚠ SpatialReal not configured</span>;
  const map: Record<Status, { dot: string; label: string }> = {
    idle:                { dot: "bg-white/30",   label: "idle" },
    minting:             { dot: "bg-accent2",    label: "minting session token…" },
    "loading-model":     { dot: "bg-accent2",    label: "loading SDK…" },
    "loading-avatar":    { dot: "bg-accent2",    label: "loading avatar…" },
    connecting:          { dot: "bg-yellow-400", label: "connecting…" },
    connected:           { dot: "bg-green-400",  label: "connected" },
    "generating-speech": { dot: "bg-accent2",    label: "generating speech…" },
    ready:               { dot: "bg-green-400",  label: "ready (avatar idling)" },
    speaking:            { dot: "bg-accent",     label: "● speaking" },
    paused:              { dot: "bg-yellow-400", label: "⏸ paused" },
    error:               { dot: "bg-warn",       label: "error" },
  };
  const m = map[status];
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className={`inline-block w-2 h-2 rounded-full ${m.dot}`} />
      {m.label}
    </span>
  );
}
