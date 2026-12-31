import Anthropic from "@anthropic-ai/sdk";
import type { Lesson, Mode, Settings, SourceKind, UsageCost } from "./types";
import type { Target } from "./cefr";
import {
  aiMaterial,
  fetchWikipedia,
  interestList,
  pickMixedSource,
  mediaUrl,
  pickTextbank,
  skipMedia,
  textbankUrl,
  type Material,
  type MediaItem,
} from "./sources";
import { LessonError, UnreadableReplyError, describeError, findNews, generateLesson, generateLessonFromPage } from "./claude";
import { addCost } from "./pricing";
import { addToStock, isRecording, loadStock, type StockItem } from "./library";

export interface CreateOptions {
  /** A specific article to adapt (implies the news source). */
  url?: string;
  /** Titles of texts already used, so sources don't repeat. */
  avoidTitles?: string[];
  /** Source URLs already used (text-bank texts are never repeated). */
  usedUrls?: string[];
  signal?: AbortSignal;
  /** Which cost bucket the API calls go to (default: written while you wait). */
  job?: "lesson" | "lesson-bg" | "placement";
  onStep?: (text: string) => void;
  onNote?: (text: string) => void;
}

const SOURCE_LABEL: Record<SourceKind, string> = {
  textbank: "graded text",
  wikipedia: "Wikipedia article",
  news: "news article",
  ai: "everyday text",
};

/** Errors that another source can't fix (bad key, rate/spend limit, connection, refusal …). */
function isFatal(e: unknown): boolean {
  return e instanceof Anthropic.APIError && !(e instanceof LessonError);
}

/**
 * Make a lesson. With source "mixed" the source is chosen by
 * pickMixedSource() and, if it fails, the next one is tried:
 * text bank → Wikipedia → AI-written. A specific source is tried alone.
 */
export async function createLesson(
  apiKey: string,
  settings: Settings,
  mode: Mode,
  target: Target,
  source: SourceKind | "mixed",
  opts: CreateOptions = {},
): Promise<{ lesson: Lesson; cost: UsageCost }> {
  const { signal, onStep = () => {}, onNote = () => {} } = opts;
  const tag = { job: opts.job ?? "lesson", mode } as const;
  const avoid = opts.avoidTitles ?? [];
  const usedUrls = new Set(opts.usedUrls ?? []);
  const mixed = source === "mixed" && !opts.url;
  const first: SourceKind = opts.url ? "news" : mixed ? pickMixedSource(settings, mode) : (source as SourceKind);
  const chain: SourceKind[] = mixed
    ? [...new Set<SourceKind>([first, "textbank", "wikipedia", "ai"])].filter((k) => k === "ai" || settings.sources[k])
    : [first];

  const writing = () => onStep(`Writing a ${target.level} ${mode === "reading" ? "text" : "listening script"} and tasks…`);

  for (const [i, kind] of chain.entries()) {
    try {
      switch (kind) {
        case "textbank": {
          const item = pickTextbank(mode, target.level, usedUrls);
          if (!item) throw new LessonError(`no unused ${target.level} ${mode} text left in the text bank`);
          onStep("Fetching a graded text from the Centre for the Greek Language…");
          const material: Material = {
            kind: "textbank",
            text: "",
            title: item.title,
            url: textbankUrl(item.id),
            publisher: "Κέντρο Ελληνικής Γλώσσας",
            license: "© ΚΕΓ, used for personal study",
            gradedLevel: item.level,
          };
          return await generateLessonFromPage(apiKey, settings, mode, target, material, signal, tag);
        }
        case "news": {
          onStep(opts.url ? "Fetching your article…" : "Finding a current Greek news article…");
          const r = await findNews(apiKey, settings, { avoidTitles: avoid, interests: interestList(settings), url: opts.url, signal, mode });
          writing();
          const l = await generateLesson(apiKey, settings, mode, target, r.material, signal, tag);
          return { lesson: l.lesson, cost: addCost(r.cost, l.cost) };
        }
        case "wikipedia": {
          onStep("Picking a Greek Wikipedia article…");
          const material = await fetchWikipedia(settings, avoid, Math.random, signal);
          writing();
          return await generateLesson(apiKey, settings, mode, target, material, signal, tag);
        }
        case "ai": {
          writing();
          return await generateLesson(apiKey, settings, mode, target, aiMaterial(settings), signal, tag);
        }
      }
    } catch (e) {
      const last = i === chain.length - 1;
      if (signal?.aborted || !mixed || last || isFatal(e)) throw e;
      onNote(`No ${SOURCE_LABEL[kind]} this time (${describeError(e)}); using another source.`);
    }
  }
  throw new LessonError("No source available.");
}

const recordingsInFlight = new Map<number, Promise<StockItem>>();

/**
 * "Real-life listening": questions on an original radio/TV recording. The
 * lesson text is the recording's transcript, word for word. A recording whose
 * transcript can't be used is skipped from then on (so it isn't paid for twice).
 *
 * The result goes into the stock, and writing continues if the learner leaves,
 * so questions that were paid for are ready next time.
 */
export function recordingLesson(apiKey: string, settings: Settings, rec: MediaItem): Promise<StockItem> {
  const url = mediaUrl(rec.id);
  const ready = loadStock().listening.find((i) => isRecording(i.lesson) && i.lesson.source.url === url);
  if (ready) return Promise.resolve(ready);
  const running = recordingsInFlight.get(rec.id);
  if (running) return running;
  const material: Material = {
    kind: "textbank",
    text: "",
    title: rec.title,
    url,
    publisher: "Κέντρο Ελληνικής Γλώσσας",
    license: "© ΚΕΓ and the broadcaster, used for personal study",
    gradedLevel: rec.level,
    audioUrl: rec.audio,
  };
  const target: Target = { level: rec.level, band: "middle" };
  const job = generateLessonFromPage(apiKey, settings, "listening", target, material, undefined, { job: "lesson", mode: "listening" })
    .then(({ lesson, cost }) => {
      const item: StockItem = { lesson, createdAt: new Date().toISOString(), costUsd: cost.usd };
      addToStock("listening", item);
      return item;
    })
    .catch((e) => {
      if (e instanceof LessonError && !(e instanceof UnreadableReplyError)) skipMedia(url);
      throw e;
    })
    .finally(() => recordingsInFlight.delete(rec.id));
  recordingsInFlight.set(rec.id, job);
  return job;
}
