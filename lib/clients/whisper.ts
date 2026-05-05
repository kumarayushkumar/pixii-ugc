import OpenAI from "openai";
import { createReadStream } from "node:fs";
import { WHISPER_MODEL } from "../constants";

export interface CaptionWord {
  word: string;
  start: number;
  end: number;
}

export async function transcribeWords(audioPath: string): Promise<CaptionWord[]> {
  const client = new OpenAI();
  const resp = await client.audio.transcriptions.create({
    file: createReadStream(audioPath),
    model: WHISPER_MODEL,
    response_format: "verbose_json",
    timestamp_granularities: ["word"],
  });

  // SDK returns words as { word, start, end }
  const words = (resp as unknown as { words?: CaptionWord[] }).words ?? [];
  return words;
}
