# ImpactLens

> Every builder deserves a fair shot. **No voice required. No fakers rewarded.**

The grant system is broken in two directions at once — it excludes people who can't speak well, and it rewards people who fake impact. ImpactLens fixes both: multimodal pitches, GitHub-grounded scoring, on-chain attestation. Built at the **2026 BETA Hackathon** (Frontier Tower, San Francisco).

| Track | How ImpactLens hits it |
|---|---|
| **Crypto & Agents (GCC)** — primary | DAO-grants evaluator agent · fund-allocation tooling · impact evaluation · AI-safety credibility check · on-chain EAS attestations |
| **Voice & Vision** | Multimodal pitch input: voice (Web Speech), ASL fingerspelling (MediaPipe + GLM-4.5V), gesture recognition, symbol-board AAC, eye-gaze |
| **AI Native** | The artifact is the **on-chain attestation**, not the chat. New format: portable, verifiable, fraud-resistant impact receipts |

---

## Why This Matters

- **1B+** people globally have communication / speech disabilities. None of them are first-class citizens of the grant world today.
- **$140M+** distributed by Gitcoin / Optimism RetroPGF — with documented sybil and inflation problems.
- **~30%** of applications in major rounds are estimated fraudulent or inflated.
- **0** open-source tools address both barriers at once. ImpactLens is the first.

---

## Features

### 1. Multimodal Pitch Input (Accessibility-First)

Applicants can pitch using **any** modality — no voice or typing required:

| Mode | How it works | Accessibility |
|---|---|---|
| **Text** | Standard text input | Baseline |
| **Voice** | Browser Web Speech API, real-time transcription | Speech-capable users |
| **Symbol Board (AAC)** | Tap semantic tiles (Problem, Who, How, Built) to compose a pitch | Non-verbal / AAC users |
| **ASL Fingerspelling** | MediaPipe hand tracking + rule-based classifier (25 letters A-Y) or Z.AI GLM-4.5V vision AI (full A-Z) | Deaf / hard-of-hearing signers |
| **Gesture** | 7 MediaPipe gestures → full sentences (thumbs up, open palm, victory, etc.) | Motor-impaired users |
| **Eye Gaze** | Placeholder for eye-tracking pitch input | Locked-in / severe motor disability |

All modalities feed the same downstream evaluation pipeline — the scoring doesn't know or care how you communicated.

### 2. ASL Recognition & Transcription

Full ASL support with two engines:

- **Rule-based** (client-side, zero latency): MediaPipe hand landmarks → geometric templates for 25 static handshapes (A-Y). Runs at 30fps in the browser via WebAssembly.
- **AI-powered** (GLM-4.5V vision): Crops the hand region from the camera feed, sends to Z.AI for recognition. Full A-Z including motion letters J and Z. Detailed per-letter handshape reference in the system prompt for maximum accuracy.
- **Video transcription**: Upload a signing video → extract keyframes → per-frame letter recognition + sentence-level batch translation.

### 3. GitHub Fingerprint (Ground Truth)

Every application is grounded in **actual code**, not just promises:

- **Velocity** — commit frequency over the last 90 days
- **Contributor diversity** — unique contributors
- **Engagement** — issues closed, PRs merged
- **Star health** — penalizes suspicious star patterns (spikes, stars-without-commits)

### 4. AI Impact Evaluation

Four sub-scores, each 0–25, total 0–100:

| Score | What it measures |
|---|---|
| **Utility** | Real-world usefulness — does this solve a problem people have? |
| **Innovation** | Is this novel or just a clone? |
| **Technical** | Code quality, architecture, derived from GitHub signals |
| **Credibility** | Cross-references pitch claims against GitHub evidence. "Team of 10" with 1 contributor? Penalized. |

Primary: Z.AI GLM-4.5 · Fallback: Anthropic Claude · Mock mode: works without any API key using GitHub signals alone.

### 5. Fraud Detection

Five explainable heuristics — every flag comes with a human-verifiable detail string:

| Flag | Severity | Trigger |
|---|---|---|
| `ghost-repo` | high | ≥50 stars but <3 commits in 90d and <3 contributors |
| `star-spike` | medium | >60% of total stars accumulated in last 30 days |
| `thin-contributor-graph` | low | Pitch references "team"/"we" but repo has 1 contributor |
| `ai-generated-pitch` | medium | 3+ LLM-typical phrases ("leverage", "cutting-edge", etc.) |
| `ghost-repo` (variant) | high | Repo created <14 days ago but 100+ stars |
| `duplicate-face` | high | Same face descriptor submitted on multiple applications |

### 6. Face Verification & Liveness

Optional browser-based identity verification using MediaPipe Face Landmarker:

- **Liveness detection**: Blink and head-turn challenges to prevent photo spoofing
- **Face descriptor**: Mesh-derived numeric fingerprint stored per application
- **Duplicate detection**: Compares face descriptors across all applications to catch sybil attempts

### 7. Vision Analysis

Image and video analysis of pitch media via GLM-4.5V:

- Upload screenshots, demos, or product videos alongside your pitch
- AI analyzes visual evidence to validate claims
- Video keyframe extraction and per-frame analysis

### 8. 3D Avatar Narrator

Interactive avatar that reads evaluation results aloud with lip-sync and body animation:

- **SpatialReal SDK** for 3D avatar rendering via WebSocket
- **Server-side TTS**: OpenAI TTS → Z.AI GLM-TTS → Microsoft Edge TTS (free fallback)
- PCM16 audio streaming with real-time lip-sync and gesture animation
- Female voice (Emma) by default, configurable

### 9. On-Chain Attestation (EAS)

Publish evaluation results permanently on **Base Sepolia** via Ethereum Attestation Service:

- Schema: project name, GitHub URL, total score, sub-scores, fraud flags, rationale
- **Real attestation** with `EAS_PRIVATE_KEY` set, or **deterministic mock UID** (keccak of stable inputs) for demos
- A builder in 2030 can prove they scored 87/100 in 2026

### 10. Reviewer Dashboard

Sorted, filterable panel for grant reviewers:

- Applications ranked by composite score
- Fraud flags surfaced with visual badges
- Video/transcript/face-ID/on-chain status indicators
- One-click evaluate, re-evaluate, and attest

---

## Tech Stack

| Layer | Technologies |
|---|---|
| **Frontend** | Next.js 15 (App Router), React 19, TypeScript, Tailwind CSS |
| **Backend** | Next.js Route Handlers, Node.js runtime |
| **AI/ML** | Z.AI GLM-4.5 / GLM-4.5V, OpenAI TTS, Anthropic Claude (fallback) |
| **On-device ML** | MediaPipe Tasks Vision (Face Landmarker, Gesture Recognizer, Hand Landmarks) — runs in-browser via WASM |
| **Avatar** | SpatialReal SDK (@spatialwalk/avatarkit), edge-tts-universal |
| **Blockchain** | Ethereum Attestation Service (EAS), ethers v6, Base Sepolia |
| **Data** | Filesystem JSON store (zero-config, no database needed) |
| **Validation** | Zod schemas on all API routes |

---

## Architecture

```
Next.js 15 (App Router) + TypeScript + Tailwind
├── app/
│   ├── page.tsx                    Landing — manifesto + dual entry (apply / review)
│   ├── apply/page.tsx              Multimodal pitch form (6 input modes)
│   ├── a/[id]/page.tsx             Application detail: scores, fingerprint, fraud, avatar, attest
│   ├── review/page.tsx             Reviewer dashboard sorted by score
│   ├── asl-demo/page.tsx           Standalone ASL recognition demo
│   └── api/
│       ├── applications[/[id]]     CRUD for application JSON files
│       ├── evaluate                GitHub fingerprint → fraud detection → LLM scoring
│       ├── github/analyze          Fetch + derive GitHub sub-scores
│       ├── attest                  EAS attestation (Base Sepolia) or mock UID
│       ├── asl/recognize           Single-frame ASL letter → GLM-4.5V
│       ├── asl/transcribe-video    Multi-frame ASL → sentence translation
│       ├── vision/analyze          Image analysis via GLM-4.5V
│       ├── vision/analyze-video    Video keyframe analysis
│       ├── transcribe              Speech-to-text for audio/video
│       ├── avatar/session-token    SpatialReal SDK auth
│       ├── avatar/tts              Multi-backend TTS (OpenAI → Z.AI → Edge TTS)
│       ├── uploads/video           Video upload handler
│       └── videos/[id]             Video streaming/serving
├── components/
│   ├── ApplyForm.tsx               6-mode pitch input switcher
│   ├── ApplicationView.tsx         Full application view with scores + avatar
│   ├── AvatarReader.tsx            SpatialReal 3D avatar with TTS lip-sync
│   ├── FaceIdCapture.tsx           MediaPipe face verification + liveness
│   ├── LiveGestureCapture.tsx      Real-time gesture + ASL recognition
│   └── AslVideoDemo.tsx            Video-based ASL transcription UI
├── lib/
│   ├── evaluator.ts                LLM scoring (Z.AI → Anthropic → mock)
│   ├── github.ts                   GitHub API fingerprinting
│   ├── fraud.ts                    5 explainable fraud heuristics
│   ├── face.ts                     Face descriptor matching + duplicate detection
│   ├── asl.ts                      Rule-based ASL classifier (25 letters)
│   ├── asl-vision.ts               GLM-4.5V ASL recognition prompts
│   ├── vision.ts                   Image/video vision analysis
│   ├── eas.ts                      EAS attestation on Base Sepolia
│   ├── zai.ts                      Z.AI key pool with cooldown + failover
│   ├── store.ts                    Filesystem JSON persistence
│   └── types.ts                    Shared TypeScript types
└── scripts/
    └── register-schema.mjs         One-shot EAS schema registration
```

---

## Quickstart

```bash
git clone https://github.com/Kush614/ImpactLens.git
cd ImpactLens
npm install
cp .env.example .env.local           # fill in at least ZAI_API_KEY
npm run dev                          # http://localhost:3000
```

That alone gives you the full demo loop: multimodal apply → GitHub fingerprint → AI scoring → fraud detection → reviewer panel → avatar narrator → mock on-chain attestation.

### Environment Variables

| Variable | Required? | Purpose |
|---|---|---|
| `ZAI_API_KEY` | Recommended | Z.AI GLM-4.5/4.5V for evaluation + ASL recognition |
| `ANTHROPIC_API_KEY` | Optional | Fallback evaluator when Z.AI is unavailable |
| `OPENAI_API_KEY` | Optional | High-quality TTS for avatar lip-sync |
| `GITHUB_TOKEN` | Optional | Boosts GitHub API rate limit from 60 to 5,000 req/h |
| `SPATIALREAL_API_KEY` | Optional | 3D avatar narrator on application detail page |
| `EAS_PRIVATE_KEY` | Optional | Real on-chain attestation on Base Sepolia |
| `BASE_SEPOLIA_RPC_URL` | Optional | Default: `https://sepolia.base.org` |

**Zero-key mode**: The app works without any API keys — evaluation uses mock scoring based on real GitHub signals, attestation generates deterministic mock UIDs, ASL uses rule-based classifier, avatar falls back to browser speech synthesis.

### On-Chain Attestation Setup

```bash
# 1. Fund a wallet from a faucet (0.01 ETH covers everything)
# https://www.alchemy.com/faucets/base-sepolia

# 2. Add to .env.local
EAS_PRIVATE_KEY=0x...
BASE_SEPOLIA_RPC_URL=https://sepolia.base.org

# 3. Register the schema
npm run register:schema
# → Paste the printed UID into EAS_SCHEMA_UID and NEXT_PUBLIC_EAS_SCHEMA_UID
```

---

## Demo Flow (90 seconds)

1. **Open `/`** — read the manifesto and the impact counters (1B / $140M / 30% / 0).
2. **Click "Apply for a grant" → choose "Symbol board"**. Tap semantic tiles to compose a pitch without typing a word. Submit.
3. **Switch to ASL mode** → fingerspell your project name using hand signs in front of the camera. Watch letters appear in real-time.
4. **View the application page** → click *Run evaluation*. Watch the system: fetch GitHub fingerprint → run fraud heuristics → score with AI → render the 3D avatar narrator reading results aloud with lip-sync.
5. **Submit a fake project** for contrast — paste a brand-new repo with suspicious star patterns. Watch fraud flags surface and credibility score drop.
6. **Click "Publish attestation"** — the on-chain receipt is permanent and verifiable.
7. **Open the Reviewer panel** — applications sorted by score, fraud-flagged ones clearly surfaced.

---

## API Endpoints

| Method | Endpoint | Description |
|---|---|---|
| GET/POST | `/api/applications` | List all or create new application |
| GET/PATCH | `/api/applications/[id]` | Get or update a specific application |
| POST | `/api/evaluate` | Full pipeline: GitHub → fraud → LLM → scores |
| POST | `/api/github/analyze` | GitHub repository fingerprinting |
| POST | `/api/attest` | Publish EAS attestation on Base Sepolia |
| POST | `/api/asl/recognize` | Single-image ASL letter recognition (GLM-4.5V) |
| POST | `/api/asl/transcribe-video` | Multi-frame ASL → English sentence |
| POST | `/api/vision/analyze` | Image analysis via vision model |
| POST | `/api/vision/analyze-video` | Video keyframe analysis |
| POST | `/api/transcribe` | Audio/video speech-to-text |
| POST | `/api/avatar/tts` | Text-to-speech (OpenAI → Z.AI → Edge TTS) |
| POST | `/api/avatar/session-token` | SpatialReal avatar auth token |
| POST | `/api/uploads/video` | Video file upload |
| GET | `/api/videos/[id]` | Stream uploaded video |

---

## What Works Without API Keys

| Feature | Without keys | With keys |
|---|---|---|
| All 6 input modes | Yes | Yes |
| GitHub fingerprint | Yes (60 req/h) | Yes (5k req/h with `GITHUB_TOKEN`) |
| Fraud detection | Yes (fully deterministic) | Yes |
| ASL rule-based (25 letters) | Yes | Yes |
| ASL AI recognition (full A-Z) | No | Yes (`ZAI_API_KEY`) |
| LLM impact scoring | Mock (GitHub-signal based) | Full AI scoring |
| Avatar narrator | Browser speechSynthesis | 3D avatar + lip-sync |
| On-chain attestation | Deterministic mock UID | Real Base Sepolia tx |
| Face verification | Yes (MediaPipe runs locally) | Yes |

---

## Why This Wins

**GCC's published criteria** call for projects that meaningfully serve decentralized organizations and the public goods ecosystem:

- **DAO governance** → reviewer panel is the governance UI
- **Fund allocation** → composite score is the allocation signal
- **Impact evaluation** → the entire product
- **AI safety & trust** → fraud heuristics + credibility cross-check + attestation
- **Workflow optimization** → replaces hours of human review per application

**Voice & Vision track** → 6 multimodal input modes including ASL, gesture, symbol board, and voice — true accessibility-first design.

**AI Native track** → the output isn't a chat — it's a **portable, verifiable, fraud-resistant on-chain attestation**.

---

## License

MIT
