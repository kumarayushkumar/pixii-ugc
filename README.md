# Pixie UGC

Paste a product photo → 30-second 9:16 "person using it" video.

```
photo + name
   ↓
[Gemini 2.5 Flash]      write 6-shot UGC storyboard
   ↓
[Gemini 2.5 Flash Image] generate 6 keyframes (product + persona consistent)
   ↓
[Veo 3]                  animate each keyframe into a vertical clip (4/6/8s)
   ↓
[ElevenLabs / GCP TTS]   per-shot voiceover
   ↓
[FFmpeg]                 mux audio per shot + concat → 1080×1920 MP4
```

Output: `public/outputs/<job-id>.mp4`

---

## 1. Install

```bash
cd /Users/ayushkumar/code/pixie
npm install
```

FFmpeg must be on `PATH`.

## 2. API keys

Copy `.env.example` to `.env` and fill in:

| Variable | Where to get it |
|---|---|
| `GEMINI_API_KEY` | https://aistudio.google.com/apikey — used for storyboard *and* keyframes (paid tier required for image generation). |
| `GCP_PROJECT_ID` | from your GCP console |
| `GOOGLE_APPLICATION_CREDENTIALS` | absolute path to a Vertex-AI service-account JSON (see below). For Docker, use `GOOGLE_APPLICATION_CREDENTIALS_JSON` instead — paste the JSON inline. |
| `ELEVENLABS_API_KEY` | https://elevenlabs.io/app/settings/api-keys — voiceover. Free tier blocks Indian / VPN IPs; Starter ($5/mo) bypasses that. Pipeline falls back to GCP Cloud TTS automatically if ElevenLabs fails. |
| `ELEVENLABS_VOICE_ID` | optional — defaults to Rachel |
| `ACCESS_USER` / `ACCESS_PASS` | optional — when both are set, every page is gated behind HTTP Basic Auth. Leave blank for local dev. |

### Veo 3 (Vertex AI) one-time setup

1. Create a new GCP project at https://console.cloud.google.com — new accounts get **$300 in free credits**.
2. Enable the **Vertex AI API** (and **Cloud Text-to-Speech API** if you want the GCP TTS fallback).
3. Create a service account with role **Vertex AI User**, generate a JSON key, save it locally.
4. Set `GOOGLE_APPLICATION_CREDENTIALS=/abs/path/to/key.json` in `.env`.

## 3. Test from the CLI (recommended first run)

```bash
npm run generate -- --image ./test-product.jpg --name "Magnesium Glycinate Sleep Gummies" --desc "Sugar-free magnesium gummies for adults"
```

Watch progress in the terminal. Final MP4 lands in `public/outputs/<id>.mp4`. Whole pipeline: ~5–8 minutes.

## 4. Run the web UI

```bash
npm run dev
```

Open http://localhost:3000, upload a photo, fill in product name, hit Generate.

## 5. Deploy

The pipeline takes minutes per video — too long for Vercel serverless. We ship a Docker container to a long-running host. Full runbook in **[DEPLOY.md](./DEPLOY.md)** (DigitalOcean droplet, Docker, HTTP Basic Auth gate).

## Cost per video

| Step | Cost |
|---|---|
| Gemini storyboard | ~$0.001 |
| Gemini keyframes × 6 | ~$0.24 |
| Veo 3 × 6 × 6s | ~$15 paid, $0 with $300 free credit |
| ElevenLabs | ~$0.30 |
| **Total** | **~$0–15** |

GCP free credit covers ~20 demo videos.

## Notes

- In-memory job state (no DB). Restarting the server loses in-progress jobs — fine for the demo.
- Final videos live in `public/outputs/` and are served statically by Next.js.
- Intermediate keyframes / clips / audio are wiped from `tmp/<job-id>/` after the job completes.
- Voiceover uses Rachel by default. Set `ELEVENLABS_VOICE_ID` to override, or `TTS_VOICE_NAME` to override the GCP TTS fallback voice.
- All hardcoded values (model IDs, retry counts, video dimensions) live in `lib/constants.ts`. Env access goes through `lib/env.ts`.
