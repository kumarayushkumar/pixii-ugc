import { randomUUID } from "node:crypto";
import type { JobState, JobStep, Storyboard } from "./types";

// Persist across hot-reloads + share the same Map between every route handler
// in the dev server. Without this, POST and GET each get their own bundled
// copy of this module and the Map is empty in one of them.
const globalAny = globalThis as unknown as {
  __pixieJobs?: Map<string, JobState>;
};
const jobs: Map<string, JobState> =
  globalAny.__pixieJobs ?? (globalAny.__pixieJobs = new Map());

export function createJob(): JobState {
  const id = randomUUID();
  const job: JobState = {
    id,
    step: "queued",
    progress: 0,
    message: "Queued",
    createdAt: Date.now(),
  };
  jobs.set(id, job);
  return job;
}

export function getJob(id: string): JobState | undefined {
  return jobs.get(id);
}

export function updateJob(
  id: string,
  patch: Partial<Omit<JobState, "id" | "createdAt">>,
): void {
  const cur = jobs.get(id);
  if (!cur) return;
  jobs.set(id, { ...cur, ...patch });
}

export function setStep(
  id: string,
  step: JobStep,
  progress: number,
  message: string,
): void {
  updateJob(id, { step, progress, message });
}

export function setStoryboard(id: string, storyboard: Storyboard): void {
  updateJob(id, { storyboard });
}

export function fail(id: string, error: string): void {
  updateJob(id, { step: "error", error, message: error });
}

export function complete(id: string, videoUrl: string): void {
  updateJob(id, {
    step: "done",
    progress: 1,
    message: "Done",
    videoUrl,
  });
}
