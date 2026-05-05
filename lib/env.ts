import { promises as fs } from "node:fs";
import path from "node:path";
import os from "node:os";

function required(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Missing required env var: ${name}`);
  return v;
}

function optional(name: string, fallback?: string): string | undefined {
  return process.env[name] ?? fallback;
}

// Lazy getters so `next build` (which evaluates modules without runtime env)
// doesn't blow up. Validation kicks in the first time something asks for the value.
export const env = {
  get GEMINI_API_KEY() {
    return required("GEMINI_API_KEY");
  },
  get ELEVENLABS_API_KEY() {
    return optional("ELEVENLABS_API_KEY");
  },
  get ELEVENLABS_VOICE_ID() {
    return optional("ELEVENLABS_VOICE_ID");
  },
  get TTS_VOICE_NAME() {
    return optional("TTS_VOICE_NAME");
  },
  get GCP_PROJECT_ID() {
    return required("GCP_PROJECT_ID");
  },
  get GCP_LOCATION() {
    return optional("GCP_LOCATION", "us-central1")!;
  },
  get OPENAI_API_KEY() {
    return optional("OPENAI_API_KEY");
  },
  get ACCESS_USER() {
    return optional("ACCESS_USER");
  },
  get ACCESS_PASS() {
    return optional("ACCESS_PASS");
  },
};

// If GOOGLE_APPLICATION_CREDENTIALS_JSON is set, materialize it to a temp file
// once and rewrite GOOGLE_APPLICATION_CREDENTIALS so google-auth-library finds it.
// Lets the droplet keep service-account creds in a single env var.
let gcpCredsResolved = false;
export async function ensureGcpCreds(): Promise<void> {
  if (gcpCredsResolved) return;
  const json = process.env.GOOGLE_APPLICATION_CREDENTIALS_JSON;
  if (json && !process.env.GOOGLE_APPLICATION_CREDENTIALS) {
    const dest = path.join(os.tmpdir(), "pixie-gcp-creds.json");
    await fs.writeFile(dest, json, { mode: 0o600 });
    process.env.GOOGLE_APPLICATION_CREDENTIALS = dest;
  }
  gcpCredsResolved = true;
}
