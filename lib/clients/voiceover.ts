import { promises as fs } from "node:fs";
import { GoogleAuth } from "google-auth-library";
import { env, ensureGcpCreds } from "../env";
import {
  ELEVENLABS_API,
  ELEVENLABS_DEFAULT_VOICE,
  ELEVENLABS_MODEL,
  EL_VOICE_SIMILARITY,
  EL_VOICE_SPEAKER_BOOST,
  EL_VOICE_STABILITY,
  EL_VOICE_STYLE,
  GCP_TTS_API,
  GCP_TTS_DEFAULT_VOICE,
  GCP_TTS_SPEAKING_RATE,
} from "../constants";

export async function synthesizeVoiceover(args: {
  text: string;
  outPath: string;
  voiceId?: string;
}): Promise<string> {
  if (env.ELEVENLABS_API_KEY) {
    try {
      return await synthesizeElevenLabs(args);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      console.warn(
        `[voiceover] ElevenLabs failed, falling back to GCP TTS: ${msg.slice(0, 200)}`,
      );
    }
  }
  return synthesizeGcp(args);
}

async function synthesizeElevenLabs(args: {
  text: string;
  outPath: string;
  voiceId?: string;
}): Promise<string> {
  const apiKey = env.ELEVENLABS_API_KEY!;
  const voiceId =
    args.voiceId ?? env.ELEVENLABS_VOICE_ID ?? ELEVENLABS_DEFAULT_VOICE;

  const res = await fetch(`${ELEVENLABS_API}/${voiceId}`, {
    method: "POST",
    headers: {
      "xi-api-key": apiKey,
      "Content-Type": "application/json",
      Accept: "audio/mpeg",
    },
    body: JSON.stringify({
      text: args.text,
      model_id: ELEVENLABS_MODEL,
      voice_settings: {
        stability: EL_VOICE_STABILITY,
        similarity_boost: EL_VOICE_SIMILARITY,
        style: EL_VOICE_STYLE,
        use_speaker_boost: EL_VOICE_SPEAKER_BOOST,
      },
    }),
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`ElevenLabs failed (${res.status}): ${text}`);
  }
  const ab = await res.arrayBuffer();
  await fs.writeFile(args.outPath, Buffer.from(ab));
  return args.outPath;
}

async function synthesizeGcp(args: {
  text: string;
  outPath: string;
}): Promise<string> {
  await ensureGcpCreds();
  const auth = new GoogleAuth({
    scopes: ["https://www.googleapis.com/auth/cloud-platform"],
  });
  const client = await auth.getClient();
  const { token } = await client.getAccessToken();
  if (!token) throw new Error("Failed to obtain GCP access token");

  const voice = env.TTS_VOICE_NAME ?? GCP_TTS_DEFAULT_VOICE;

  const res = await fetch(GCP_TTS_API, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      input: { text: args.text },
      voice: { languageCode: "en-US", name: voice },
      audioConfig: {
        audioEncoding: "MP3",
        speakingRate: GCP_TTS_SPEAKING_RATE,
        pitch: 0,
      },
    }),
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`GCP TTS failed (${res.status}): ${text}`);
  }
  const data = (await res.json()) as { audioContent: string };
  if (!data.audioContent) throw new Error("GCP TTS returned no audio");
  await fs.writeFile(args.outPath, Buffer.from(data.audioContent, "base64"));
  return args.outPath;
}
