// Models
export const STORYBOARD_MODEL = "gemini-2.5-flash";
export const KEYFRAME_MODEL = "gemini-2.5-flash-image";
export const VEO_MODEL = "veo-3.0-generate-001";
export const ELEVENLABS_MODEL = "eleven_multilingual_v2";
export const ELEVENLABS_DEFAULT_VOICE = "21m00Tcm4TlvDq8ikWAM"; // Rachel
export const GCP_TTS_DEFAULT_VOICE = "en-US-Studio-O";
export const WHISPER_MODEL = "whisper-1";

// Endpoints
export const ELEVENLABS_API = "https://api.elevenlabs.io/v1/text-to-speech";
export const GCP_TTS_API = "https://texttospeech.googleapis.com/v1/text:synthesize";

// Video
export const VIDEO_WIDTH = 1080;
export const VIDEO_HEIGHT = 1920;
export const VIDEO_FPS = 30;
export const VIDEO_AUDIO_BITRATE = "160k";
export const NUM_SHOTS = 6;
export const VEO_ALLOWED_DURATIONS = [4, 6, 8] as const;

// Veo polling
export const VEO_POLL_INTERVAL_MS = 5000;
export const VEO_MAX_POLL_ATTEMPTS = 120; // ~10 min

// Retry
export const STORYBOARD_RETRY_ATTEMPTS = 5;
export const STORYBOARD_RETRY_BASE_MS = 5000;
export const KEYFRAME_RETRY_ATTEMPTS = 3;
export const KEYFRAME_RETRY_BASE_MS_RATE_LIMITED = 8000;
export const KEYFRAME_RETRY_BASE_MS_OTHER = 1000;

// ElevenLabs voice settings
export const EL_VOICE_STABILITY = 0.35;
export const EL_VOICE_SIMILARITY = 0.75;
export const EL_VOICE_STYLE = 0.55;
export const EL_VOICE_SPEAKER_BOOST = true;

// GCP TTS
export const GCP_TTS_SPEAKING_RATE = 1.05;

// Static fallback clip (when Veo blocks)
export const STATIC_CLIP_ZOOM_RATE = 0.0008;
export const STATIC_CLIP_MAX_ZOOM = 1.08;

// API + UI
export const GENERATE_MAX_DURATION_SECONDS = 800;
export const STATUS_POLL_INTERVAL_MS = 1500;
export const UPLOAD_BODY_LIMIT = "20mb";
export const UPLOAD_MAX_BYTES = 15 * 1024 * 1024; // 15 MB hard limit
export const ALLOWED_UPLOAD_MIME = ["image/jpeg", "image/png", "image/webp"] as const;
