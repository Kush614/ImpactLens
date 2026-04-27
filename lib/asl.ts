// ASL fingerspelling classifier — rule-based over MediaPipe hand landmarks.
//
// MediaPipe Hands returns 21 landmarks per hand:
//   0  wrist
//   1-4   thumb (CMC, MCP, IP, TIP)
//   5-8   index (MCP, PIP, DIP, TIP)
//   9-12  middle (MCP, PIP, DIP, TIP)
//   13-16 ring (MCP, PIP, DIP, TIP)
//   17-20 pinky (MCP, PIP, DIP, TIP)
//
// Covers A-Y static handshapes (J and Z require motion).

export type Pt = { x: number; y: number; z?: number };

type FingerName = "thumb" | "index" | "middle" | "ring" | "pinky";

type FingerStat = {
  extended: boolean;
  curled: boolean;
  tipNearWrist: number;
  bendAngleDeg: number;
};

type HandStats = Record<FingerName, FingerStat> & {
  spread: number;
  palmWidth: number;
  thumbToIndexTip: number;
  thumbToMiddleTip: number;
  thumbToRingTip: number;
  thumbToPinkyTip: number;
  thumbTipToIndexDip: number;
  indexToMiddleTipDist: number;
  facingCamera: boolean;
  handPointsDown: boolean;
  handPointsSideways: boolean;
  indexCrossesMiddle: boolean;
};

const FINGER_INDICES: Record<FingerName, [number, number, number, number]> = {
  thumb:  [1, 2, 3, 4],
  index:  [5, 6, 7, 8],
  middle: [9, 10, 11, 12],
  ring:   [13, 14, 15, 16],
  pinky:  [17, 18, 19, 20],
};

function dist(a: Pt, b: Pt): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function angle3(a: Pt, b: Pt, c: Pt): number {
  const ux = a.x - b.x, uy = a.y - b.y;
  const vx = c.x - b.x, vy = c.y - b.y;
  const dot = ux * vx + uy * vy;
  const mag = Math.hypot(ux, uy) * Math.hypot(vx, vy) || 1e-6;
  const cos = Math.max(-1, Math.min(1, dot / mag));
  return (Math.acos(cos) * 180) / Math.PI;
}

function fingerStat(landmarks: Pt[], name: FingerName, palmWidth: number): FingerStat {
  const [mcp, pip, dip, tip] = FINGER_INDICES[name].map((i) => landmarks[i]);
  const wrist = landmarks[0];
  const bendAngleDeg = angle3(mcp, pip, tip);
  const tipToWrist = dist(tip, wrist);
  const mcpToWrist = dist(mcp, wrist);
  const tipNearWrist = Math.max(0, 1 - tipToWrist / Math.max(0.0001, palmWidth * 2));
  const extended =
    tipToWrist > mcpToWrist * (name === "thumb" ? 1.05 : 1.35) && bendAngleDeg > 130;
  const curled = tipToWrist < mcpToWrist * 0.95;
  return { extended, curled, tipNearWrist, bendAngleDeg };
}

export function computeHandStats(landmarks: Pt[]): HandStats | null {
  if (!landmarks || landmarks.length < 21) return null;
  const indexMcp = landmarks[5];
  const pinkyMcp = landmarks[17];
  const palmWidth = dist(indexMcp, pinkyMcp) || 0.01;
  const thumb  = fingerStat(landmarks, "thumb",  palmWidth);
  const index  = fingerStat(landmarks, "index",  palmWidth);
  const middle = fingerStat(landmarks, "middle", palmWidth);
  const ring   = fingerStat(landmarks, "ring",   palmWidth);
  const pinky  = fingerStat(landmarks, "pinky",  palmWidth);
  const indexTip = landmarks[8];
  const pinkyTip = landmarks[20];
  const thumbTip = landmarks[4];
  const middleTip = landmarks[12];
  const ringTip = landmarks[16];
  const wrist = landmarks[0];
  const spread = dist(indexTip, pinkyTip) / palmWidth;
  const thumbToIndexTip = dist(thumbTip, indexTip) / palmWidth;
  const thumbToMiddleTip = dist(thumbTip, middleTip) / palmWidth;
  const thumbToRingTip = dist(thumbTip, ringTip) / palmWidth;
  const thumbToPinkyTip = dist(thumbTip, pinkyTip) / palmWidth;
  const thumbTipToIndexDip = dist(thumbTip, landmarks[7]) / palmWidth;
  const indexToMiddleTipDist = dist(indexTip, middleTip) / palmWidth;

  // Hand orientation heuristics
  const middleMcp = landmarks[9];
  const fingersVsWrist = middleTip.y - wrist.y;
  const handPointsDown = fingersVsWrist > 0 && Math.abs(fingersVsWrist) > palmWidth * 0.5;
  const handPointsSideways = Math.abs(middleTip.x - wrist.x) > Math.abs(middleTip.y - wrist.y) * 1.2;

  // Crossed fingers: index tip is closer to middle's side than normal
  const indexCrossesMiddle = dist(indexTip, middleTip) / palmWidth < 0.2 &&
    index.extended && middle.extended;

  const facingCamera = true;
  return {
    thumb, index, middle, ring, pinky,
    spread, palmWidth,
    thumbToIndexTip, thumbToMiddleTip, thumbToRingTip, thumbToPinkyTip,
    thumbTipToIndexDip, indexToMiddleTipDist,
    facingCamera, handPointsDown, handPointsSideways, indexCrossesMiddle,
  };
}

export type AslLetter =
  | "A" | "B" | "C" | "D" | "E" | "F" | "G" | "H"
  | "I" | "K" | "L" | "M" | "N" | "O" | "P" | "Q"
  | "R" | "S" | "T" | "U" | "V" | "W" | "X" | "Y" | "5";

export type AslPrediction = { letter: AslLetter; confidence: number } | null;

const TEMPLATES: { letter: AslLetter; score: (s: HandStats, lm: Pt[]) => number }[] = [
  {
    // A: fist, thumb on side (not across front like S, not tucked like T)
    letter: "A",
    score: (s, lm) => {
      const allCurled = s.index.curled && s.middle.curled && s.ring.curled && s.pinky.curled;
      if (!allCurled) return 0;
      // Thumb on side: thumb tip is to the side, not across the front of fingers
      const thumbBesideIndex = dist(lm[4], lm[5]) / s.palmWidth < 0.8;
      const thumbNotTucked = lm[4].y < lm[7].y || dist(lm[4], lm[7]) / s.palmWidth > 0.3;
      return thumbBesideIndex && thumbNotTucked ? 0.8 : 0;
    },
  },
  {
    // B: four fingers up together, thumb across palm
    letter: "B",
    score: (s, lm) => {
      const allUp = s.index.extended && s.middle.extended && s.ring.extended && s.pinky.extended;
      const thumbAcross = !s.thumb.extended && dist(lm[4], lm[5]) / s.palmWidth < 0.7;
      const tight = s.spread < 0.9;
      return allUp && thumbAcross && tight ? 0.9 : 0;
    },
  },
  {
    // C: curved hand (cup shape), no fingers touching
    letter: "C",
    score: (s) => {
      const allCurved = [s.index, s.middle, s.ring, s.pinky].every(
        (f) => !f.extended && !f.curled && f.bendAngleDeg > 100 && f.bendAngleDeg < 160
      );
      return allCurved && s.thumbToIndexTip > 0.5 && s.thumbToIndexTip < 1.4 ? 0.75 : 0;
    },
  },
  {
    // D: index up, thumb+middle form circle
    letter: "D",
    score: (s) =>
      s.index.extended && !s.middle.extended && !s.ring.extended && !s.pinky.extended &&
      s.thumbToMiddleTip < 0.55
        ? 0.9
        : 0,
  },
  {
    // E: all fingertips curled to palm, thumb across front
    letter: "E",
    score: (s, lm) => {
      const allCurled = s.index.curled && s.middle.curled && s.ring.curled && s.pinky.curled;
      if (!allCurled) return 0;
      // E differs from A/S: fingertips touch the palm with thumb across the front
      const tightCurl = [s.index, s.middle, s.ring, s.pinky].every(
        (f) => f.bendAngleDeg < 100
      );
      // Thumb across the fingertips area
      const thumbAcross = dist(lm[4], lm[8]) / s.palmWidth < 0.6;
      return tightCurl && thumbAcross ? 0.75 : 0;
    },
  },
  {
    // F: thumb+index circle, middle/ring/pinky extended up
    letter: "F",
    score: (s) => {
      const threeUp = s.middle.extended && s.ring.extended && s.pinky.extended;
      const circleFormed = s.thumbToIndexTip < 0.4 && !s.index.extended;
      return threeUp && circleFormed ? 0.9 : 0;
    },
  },
  {
    // G: index+thumb pointing sideways, hand horizontal
    letter: "G",
    score: (s) => {
      const indexOut = s.index.extended;
      const othersIn = !s.middle.extended && !s.ring.extended && !s.pinky.extended;
      return indexOut && othersIn && s.handPointsSideways && !s.handPointsDown ? 0.8 : 0;
    },
  },
  {
    // H: index+middle pointing sideways, hand horizontal
    letter: "H",
    score: (s) => {
      const twoOut = s.index.extended && s.middle.extended;
      const othersIn = !s.ring.extended && !s.pinky.extended;
      return twoOut && othersIn && s.handPointsSideways && !s.handPointsDown ? 0.8 : 0;
    },
  },
  {
    // I: pinky up, all others curled
    letter: "I",
    score: (s) =>
      !s.index.extended && !s.middle.extended && !s.ring.extended && s.pinky.extended &&
      s.index.curled && s.middle.curled && s.ring.curled
        ? 0.9
        : 0,
  },
  {
    // K: index up, middle up at angle, thumb between them
    letter: "K",
    score: (s, lm) => {
      const twoUp = s.index.extended && s.middle.extended;
      const othersDown = !s.ring.extended && !s.pinky.extended;
      if (!twoUp || !othersDown) return 0;
      // Thumb presses against middle finger between knuckles
      const thumbBetween = dist(lm[4], lm[10]) / s.palmWidth < 0.5;
      const fingersApart = s.indexToMiddleTipDist > 0.3;
      return thumbBetween && fingersApart && !s.handPointsSideways ? 0.8 : 0;
    },
  },
  {
    // L: index up + thumb out forming L-shape
    letter: "L",
    score: (s, lm) => {
      const ok =
        s.thumb.extended && s.index.extended &&
        !s.middle.extended && !s.ring.extended && !s.pinky.extended;
      if (!ok) return 0;
      const v1 = { x: lm[4].x - lm[2].x, y: lm[4].y - lm[2].y };
      const v2 = { x: lm[8].x - lm[5].x, y: lm[8].y - lm[5].y };
      const cos = (v1.x * v2.x + v1.y * v2.y) /
        (Math.hypot(v1.x, v1.y) * Math.hypot(v2.x, v2.y) || 1e-6);
      return Math.abs(cos) < 0.45 ? 0.9 : 0.4;
    },
  },
  {
    // M: three fingers (index, middle, ring) drape over thumb
    letter: "M",
    score: (s, lm) => {
      const allDown = !s.index.extended && !s.middle.extended && !s.ring.extended;
      if (!allDown) return 0;
      // Thumb tucked under three fingers: thumb tip below finger DIPs
      const thumbUnder = lm[4].y > lm[7].y && lm[4].y > lm[11].y && lm[4].y > lm[15].y;
      // Ring is also draped (not just index+middle like N)
      const threeOver = s.index.curled && s.middle.curled && s.ring.curled;
      const pinkyFree = s.pinky.curled || !s.pinky.extended;
      return thumbUnder && threeOver && pinkyFree ? 0.7 : 0;
    },
  },
  {
    // N: two fingers (index, middle) drape over thumb
    letter: "N",
    score: (s, lm) => {
      const twoDown = !s.index.extended && !s.middle.extended;
      const ringDown = !s.ring.extended && s.ring.curled;
      if (!twoDown || !ringDown) return 0;
      // Thumb tucked under two fingers
      const thumbUnder = lm[4].y > lm[7].y && lm[4].y > lm[11].y;
      // Ring is NOT draped over thumb (distinguishes from M)
      const ringNotOver = lm[16].y < lm[4].y || dist(lm[16], lm[4]) / s.palmWidth > 0.4;
      return thumbUnder && s.index.curled && s.middle.curled && ringNotOver ? 0.7 : 0;
    },
  },
  {
    // O: all fingertips pinched together in a circle
    letter: "O",
    score: (s) =>
      !s.index.extended && !s.middle.extended && !s.ring.extended && !s.pinky.extended &&
      s.thumbToIndexTip < 0.45
        ? 0.85
        : 0,
  },
  {
    // P: same as K but hand points down
    letter: "P",
    score: (s, lm) => {
      const twoOut = s.index.extended && s.middle.extended;
      const othersDown = !s.ring.extended && !s.pinky.extended;
      if (!twoOut || !othersDown) return 0;
      const thumbBetween = dist(lm[4], lm[10]) / s.palmWidth < 0.5;
      return thumbBetween && s.handPointsDown ? 0.8 : 0;
    },
  },
  {
    // Q: same as G but hand points down
    letter: "Q",
    score: (s) => {
      const indexOut = s.index.extended;
      const othersIn = !s.middle.extended && !s.ring.extended && !s.pinky.extended;
      return indexOut && othersIn && s.handPointsDown ? 0.8 : 0;
    },
  },
  {
    // R: index+middle crossed (tips very close together)
    letter: "R",
    score: (s, lm) => {
      const twoUp = s.index.extended && s.middle.extended;
      const othersDown = !s.ring.extended && !s.pinky.extended;
      if (!twoUp || !othersDown) return 0;
      // Crossed: tips overlap/very close AND middle tip is on the index side
      const crossed = s.indexToMiddleTipDist < 0.25;
      return crossed && !s.handPointsSideways ? 0.85 : 0;
    },
  },
  {
    // S: tight fist, thumb across front of curled fingers
    letter: "S",
    score: (s, lm) => {
      const allCurled = s.index.curled && s.middle.curled && s.ring.curled && s.pinky.curled;
      if (!allCurled) return 0;
      // Thumb across front (not side like A): thumb tip near middle of curled fingers
      const thumbAcrossFront = dist(lm[4], lm[10]) / s.palmWidth < 0.5;
      return thumbAcrossFront ? 0.75 : 0;
    },
  },
  {
    // T: fist, thumb tucked between index and middle fingers
    letter: "T",
    score: (s, lm) => {
      const allCurled = s.index.curled && s.middle.curled && s.ring.curled && s.pinky.curled;
      if (!allCurled) return 0;
      // Thumb between index and middle: very close to index DIP
      const thumbTucked = s.thumbTipToIndexDip < 0.35;
      return thumbTucked ? 0.75 : 0;
    },
  },
  {
    // U: index+middle up together (parallel, touching)
    letter: "U",
    score: (s, lm) => {
      const ok = s.index.extended && s.middle.extended && !s.ring.extended && !s.pinky.extended;
      if (!ok) return 0;
      const tipsClose = s.indexToMiddleTipDist < 0.4;
      return tipsClose && !s.handPointsSideways ? 0.9 : 0;
    },
  },
  {
    // V: index+middle spread apart (peace sign)
    letter: "V",
    score: (s) => {
      const ok = s.index.extended && s.middle.extended && !s.ring.extended && !s.pinky.extended;
      if (!ok) return 0;
      const tipsApart = s.indexToMiddleTipDist > 0.5;
      return tipsApart && !s.handPointsSideways ? 0.9 : 0;
    },
  },
  {
    // W: index+middle+ring spread, pinky curled
    letter: "W",
    score: (s) =>
      s.index.extended && s.middle.extended && s.ring.extended && !s.pinky.extended
        ? 0.85
        : 0,
  },
  {
    // X: index finger hooked/bent at middle joint, others curled
    letter: "X",
    score: (s) => {
      const othersDown = !s.middle.extended && !s.ring.extended && !s.pinky.extended;
      if (!othersDown) return 0;
      // Index is partially bent (not fully extended, not fully curled)
      const hooked = !s.index.extended && !s.index.curled &&
        s.index.bendAngleDeg > 60 && s.index.bendAngleDeg < 140;
      return hooked ? 0.8 : 0;
    },
  },
  {
    // Y: thumb+pinky out, others curled (hang-loose/shaka)
    letter: "Y",
    score: (s) =>
      s.thumb.extended && !s.index.extended && !s.middle.extended && !s.ring.extended && s.pinky.extended
        ? 0.9
        : 0,
  },
  {
    // 5/open-palm: all five fingers extended and splayed
    letter: "5",
    score: (s) => {
      const allUp =
        s.thumb.extended && s.index.extended && s.middle.extended && s.ring.extended && s.pinky.extended;
      return allUp && s.spread > 1.0 ? 0.85 : 0;
    },
  },
];

export function classifyAsl(landmarks: Pt[]): AslPrediction {
  const stats = computeHandStats(landmarks);
  if (!stats) return null;
  let best: AslPrediction = null;
  for (const t of TEMPLATES) {
    const c = t.score(stats, landmarks);
    if (c <= 0) continue;
    if (!best || c > best.confidence) best = { letter: t.letter, confidence: c };
  }
  return best;
}

export const SUPPORTED_LETTERS: AslLetter[] = [
  "A", "B", "C", "D", "E", "F", "G", "H", "I", "K", "L", "M",
  "N", "O", "P", "Q", "R", "S", "T", "U", "V", "W", "X", "Y", "5",
];
