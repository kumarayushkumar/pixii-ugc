export interface Shot {
  index: number;
  durationSeconds: number;
  visual: string;
  motion: string;
  voiceover: string;
}

export interface Storyboard {
  productName: string;
  persona: string;
  hook: string;
  shots: Shot[];
}

export type JobStep =
  | "queued"
  | "storyboard"
  | "keyframes"
  | "video"
  | "voiceover"
  | "captions"
  | "stitch"
  | "done"
  | "error";

export interface JobState {
  id: string;
  step: JobStep;
  progress: number;
  message: string;
  videoUrl?: string;
  storyboard?: Storyboard;
  error?: string;
  createdAt: number;
}
