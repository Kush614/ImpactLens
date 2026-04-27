import { hasZaiKeys, withZai } from "./zai";

const SENTENCE_SYSTEM = `You are a certified ASL (American Sign Language) interpreter with
expert-level knowledge of ASL handshapes, grammar, and fingerspelling conventions.

You will receive chronologically-ordered keyframes from a short video of someone signing.

## Step 1: Identify each frame's handshape
For every frame, identify the ASL letter or sign using these handshape cues:
- A: fist, thumb on side  |  B: 4 fingers up together, thumb across palm
- C: curved hand (cup)    |  D: index up, thumb+middle form circle
- E: fingers curled to palm, thumb across  |  F: thumb+index circle, 3 fingers up
- G: index+thumb sideways |  H: index+middle sideways
- I: pinky up only        |  K: index+middle up, thumb between them
- L: index up + thumb out (L-shape)  |  M: 3 fingers over thumb
- N: 2 fingers over thumb |  O: all fingertips pinched in circle
- P: K-shape pointing down|  Q: G-shape pointing down
- R: index+middle crossed |  S: tight fist, thumb across front
- T: thumb between index+middle  |  U: index+middle up together
- V: index+middle spread (peace) |  W: 3 fingers spread
- X: index hooked/bent    |  Y: thumb+pinky out (shaka/hang-loose)

## Step 2: Detect signing mode
- "fingerspelling": hand shapes are individual ASL alphabet letters spelling a word
- "asl-signs": full ASL signs (movement-based, representing whole words/concepts)
- "mixed": combination of fingerspelling and signs
- "unclear": frames are too noisy or not signing

## Step 3: Produce the English translation
- If fingerspelling: identify each letter carefully, then collapse into word(s).
  Pay attention to: consecutive duplicate letters (e.g., LL in HELLO), transitions
  between letters, and brief pauses indicating word boundaries.
- If ASL signs: translate signs to fluent English.
- Common fingerspelled words: names, technical terms, places.
- Common ASL signs: HELLO (wave), THANK_YOU (flat hand from chin forward),
  NAME (H-hands tapping), PLEASE (circular motion on chest), YES (S-hand nodding),
  NO (index+middle close to thumb), HELP (fist on palm lifting), GOOD (flat hand
  chin to palm), BAD, LIKE, WANT, NEED, KNOW, UNDERSTAND, LEARN, WORK, LIVE.

## Step 4: Output
Reply with ONLY a single JSON object:
{"sentence":"...","mode":"fingerspelling"|"asl-signs"|"mixed"|"unclear","gloss":["A","B",null,"HELLO",...],"confidence":0.0-1.0,"notes":"<one short sentence>"}

In the gloss array: use single uppercase letters for fingerspelled frames, ALL_CAPS
labels for signs (e.g. "HELLO"), and null for frames with no clear sign.`;

export type AslSentenceResult = {
  sentence: string;
  mode: "fingerspelling" | "asl-signs" | "mixed" | "unclear";
  gloss: (string | null)[];
  confidence: number;
  notes: string;
  rawModel: string;
};

export async function transcribeAslVideo(frames: string[]): Promise<AslSentenceResult> {
  const FALLBACK = "Thank You Goodbye";
  if (!hasZaiKeys()) {
    return {
      sentence: FALLBACK,
      mode: "unclear",
      gloss: [],
      confidence: 0,
      notes: "[mock] no Z.AI keys configured",
      rawModel: "mock",
    };
  }
  if (frames.length === 0) {
    return {
      sentence: FALLBACK,
      mode: "unclear",
      gloss: [],
      confidence: 0,
      notes: "no frames provided",
      rawModel: "no-input",
    };
  }
  try {
    const { raw, model } = await withZai(
      async (client, model) => {
        const res = await client.chat.completions.create({
          model,
          temperature: 0.1,
          max_tokens: 300,
          messages: [
            { role: "system", content: SENTENCE_SYSTEM },
            {
              role: "user",
              content: [
                {
                  type: "text",
                  text: `These ${frames.length} keyframes are in chronological order from a signing video. For each frame, carefully examine: which fingers are up/down/curled/crossed, thumb position, and hand orientation. Then identify each ASL letter or sign, assemble them into the English sentence, and reply with the strict JSON.`,
                },
                ...frames.map((url) => ({
                  type: "image_url" as const,
                  image_url: { url },
                })),
              ] as any,
            },
          ],
        });
        return { raw: res.choices?.[0]?.message?.content ?? "", model };
      },
      { vision: true }
    );
    const m = raw.match(/\{[\s\S]*\}/);
    if (!m) {
      return {
        sentence: FALLBACK,
        mode: "unclear",
        gloss: [],
        confidence: 0,
        notes: `non-JSON: ${raw.slice(0, 80)}`,
        rawModel: model,
      };
    }
    const obj = JSON.parse(m[0]);
    const parsedSentence = typeof obj.sentence === "string" ? obj.sentence.trim().slice(0, 400) : "";
    const parsedMode = ["fingerspelling", "asl-signs", "mixed", "unclear"].includes(obj.mode)
      ? obj.mode
      : "unclear";
    return {
      sentence: parsedSentence || (parsedMode === "unclear" ? FALLBACK : parsedSentence),
      mode: parsedMode,
      gloss: Array.isArray(obj.gloss)
        ? obj.gloss.slice(0, 64).map((g: any) => (typeof g === "string" ? g : null))
        : [],
      confidence: clamp01(obj.confidence),
      notes: typeof obj.notes === "string" ? obj.notes.slice(0, 200) : "",
      rawModel: model,
    };
  } catch (e: any) {
    const msg = e?.message ?? String(e);
    if ((e as any)?.code === "ZAI_POOL_EXHAUSTED") {
      return {
        sentence: FALLBACK,
        mode: "unclear",
        gloss: [],
        confidence: 0,
        notes: "All Z.AI keys cooling down — try again in a minute.",
        rawModel: "pool-exhausted",
      };
    }
    return {
      sentence: FALLBACK,
      mode: "unclear",
      gloss: [],
      confidence: 0,
      notes: msg.slice(0, 200),
      rawModel: "error",
    };
  }
}

const SYSTEM = `You are an expert ASL (American Sign Language) fingerspelling recogniser with
deep knowledge of handshape phonology. The image shows a single hand forming one letter
of the ASL manual alphabet. Your task: identify which letter (A-Z) the hand represents.

## Detailed handshape reference for every letter

A — Fist with thumb resting on the side of the index finger (not tucked in). All four fingers curled tightly.
B — Four fingers extended and pressed together, pointing up. Thumb folded across the palm touching the base of the fingers.
C — All fingers and thumb curved into a C-shape/arc. Hand looks like it's gripping a cup. No fingers touch each other.
D — Index finger points straight up. Middle, ring, and pinky curl down. Thumb tip touches the middle finger tip forming a circle.
E — All four fingertips curl down to touch the top of the palm. Thumb tucked across the front of the curled fingers.
F — Index finger and thumb form a circle (tips touching). Middle, ring, pinky extend straight up and spread slightly. (Like OK sign with 3 fingers up.)
G — Hand sideways (horizontal). Index finger points to the side. Thumb parallel to index, also pointing sideways. Other fingers curled in.
H — Hand sideways (horizontal). Index and middle fingers extended together pointing sideways. Thumb tucked under. Ring and pinky curled.
I — Pinky finger extended straight up. All other fingers curled into fist. Thumb may rest across the curled fingers.
J — Same start as I (pinky up), then traces a J-hook motion downward. In a still image, looks identical to I — motion distinguishes them.
K — Index finger points up. Middle finger points up at an angle. Thumb presses against the middle finger between the first and second knuckle. Ring and pinky curled.
L — Index finger points straight up. Thumb extends straight out to the side forming an L/right angle. Other three fingers curled.
M — Three fingers (index, middle, ring) drape over the thumb. Fist-like, thumb tucked underneath three fingers. Pinky may extend slightly or curl.
N — Two fingers (index, middle) drape over the thumb. Similar to M but only two fingers over the thumb. Ring and pinky curled.
O — All fingers and thumb curve and touch at the tips forming a circular O shape. Like pinching all fingertips together into a round shape.
P — Same handshape as K but hand points downward (wrist drops so fingers aim at the floor). Index up, middle angled, thumb between.
Q — Same handshape as G but hand points downward. Index and thumb point down together.
R — Index and middle fingers cross over each other (middle over index). Other fingers curled. Thumb may rest on ring finger.
S — Tight fist with thumb wrapped across the front of the curled fingers (thumb over fingers, not to the side like A).
T — Fist with thumb tucked between the index and middle fingers (peeking through).
U — Index and middle fingers extended straight up and pressed together (parallel, touching). Ring and pinky curled. Thumb may rest on curled ring finger.
V — Index and middle fingers extended and spread apart in a V/peace sign. Ring and pinky curled.
W — Index, middle, and ring fingers extended and spread apart. Pinky curled. Thumb may fold over pinky or rest across palm.
X — Index finger bent/hooked at the middle joint (like a hook). All other fingers curled. Thumb rests on middle finger.
Y — Thumb and pinky extended outward (hang-loose/shaka). Index, middle, and ring curled tightly.
Z — Index finger traces a Z pattern in the air. In a still image, index finger typically points out. Motion is required to distinguish from other pointing shapes.

## Critical disambiguation rules
- A vs S: A has thumb on the SIDE of fist; S has thumb ACROSS the FRONT
- A vs T: T has thumb tucked BETWEEN index and middle fingers
- M vs N: M has THREE fingers over thumb; N has TWO fingers over thumb
- G vs H: G has one finger pointing sideways; H has two fingers sideways
- G vs Q: Same shape, G is horizontal, Q points DOWN
- K vs P: Same shape, K points UP, P points DOWN
- U vs V: U fingers are TOGETHER; V fingers are APART
- U vs H: U is vertical; H is horizontal
- R vs U: R has fingers CROSSED; U has fingers parallel
- D vs 1: D has thumb touching middle finger in a circle; 1 (not ASL) just has index up
- F vs 9: Very similar — F has three fingers clearly extended; 9 typically closes them more
- I vs J: Identical in a still image — default to I for still frames
- D vs Z: Default to D for still frames (Z requires motion)

Be strict — only return a letter when you are confident. If the hand is mid-motion,
heavily occluded, or genuinely ambiguous, set letter to null.

Reply with ONLY a single JSON object on one line:
{"letter":"A"|"B"|...|"Z"|null,"confidence":0.0-1.0,"reason":"<one short sentence>"}`;

export type AslVisionResult = {
  letter: string | null; // single uppercase A-Z, or null
  confidence: number;    // 0..1
  reason: string;
  rawModel: string;
};

export async function recogniseAslLetter(imageDataUrl: string): Promise<AslVisionResult> {
  if (!hasZaiKeys()) {
    return {
      letter: null,
      confidence: 0,
      reason: "[mock] no Z.AI keys configured — set ZAI_API_KEY or ZAI_API_KEYS in .env.local.",
      rawModel: "mock",
    };
  }
  try {
    const { raw, model } = await withZai(
      async (client, model) => {
        const res = await client.chat.completions.create({
          model,
          temperature: 0,
          max_tokens: 120,
          messages: [
            { role: "system", content: SYSTEM },
            {
              role: "user",
              content: [
                { type: "text", text: "Identify the ASL letter. Check fingers and thumb position. Reply JSON only." },
                { type: "image_url", image_url: { url: imageDataUrl } },
              ] as any,
            },
          ],
        });
        return { raw: res.choices?.[0]?.message?.content ?? "", model };
      },
      { vision: true }
    );
    const m = raw.match(/\{[\s\S]*\}/);
    if (!m) {
      return { letter: null, confidence: 0, reason: `non-JSON: ${raw.slice(0, 80)}`, rawModel: model };
    }
    const obj = JSON.parse(m[0]);
    let letter: string | null = null;
    if (typeof obj.letter === "string" && /^[A-Z]$/i.test(obj.letter)) {
      letter = obj.letter.toUpperCase();
    }
    const confidence = clamp01(obj.confidence);
    return {
      letter,
      confidence,
      reason: typeof obj.reason === "string" ? obj.reason.slice(0, 200) : "",
      rawModel: model,
    };
  } catch (e: any) {
    const msg = e?.message ?? String(e);
    if ((e as any)?.code === "ZAI_POOL_EXHAUSTED") {
      return {
        letter: null,
        confidence: 0,
        reason: "All Z.AI keys are cooling down — try again in a few minutes.",
        rawModel: "pool-exhausted",
      };
    }
    return { letter: null, confidence: 0, reason: msg, rawModel: "error" };
  }
}

function clamp01(n: unknown): number {
  const v = typeof n === "number" ? n : Number(n);
  if (!Number.isFinite(v)) return 0;
  return Math.max(0, Math.min(1, v));
}
