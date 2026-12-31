import type { Cefr, Mode, SourceKind, Settings } from "./types";
import { LEVELS, levelToNum } from "./cefr";
import textbankIndex from "../data/textbank-index.json";
import mediaIndex from "../data/media-index.json";

/** Raw material a lesson is adapted from. */
export interface Material {
  kind: SourceKind;
  /** Greek source text (news facts or Wikipedia extract); empty for "ai". */
  text: string;
  title?: string;
  url?: string;
  publisher?: string;
  license?: string;
  /** Topic hint for AI-written texts. */
  topicHint?: string;
  /** Text bank: the CEFR level the Centre assigned to the text. */
  gradedLevel?: Cefr;
  /** Multimedia bank: the original recording (the lesson plays it instead of text-to-speech). */
  audioUrl?: string;
}

export function enabledSources(s: Settings): SourceKind[] {
  const all: SourceKind[] = ["textbank", "wikipedia", "news", "ai"];
  const on = all.filter((k) => s.sources[k]);
  return on.length ? on : ["ai"];
}


/**
 * Source for "Mixed" sessions and for the background stock. Open or
 * learner-graded material comes first; commercial news sites are only used
 * when the learner picks "News" explicitly. AI-written texts are used for
 * listening dialogues now and then, or when nothing else is enabled.
 */
export function pickMixedSource(s: Settings, mode: Mode, rnd: () => number = Math.random): SourceKind {
  const weights: [SourceKind, number][] =
    mode === "reading"
      ? [["textbank", 0.6], ["wikipedia", 0.4]]
      : [["textbank", 0.6], ["wikipedia", 0.2], ["ai", 0.2]];
  const on = weights.filter(([k]) => s.sources[k]);
  if (!on.length) return s.sources.ai || !s.sources.news ? "ai" : "news";
  const total = on.reduce((a, [, w]) => a + w, 0);
  let r = rnd() * total;
  for (const [k, w] of on) {
    if ((r -= w) < 0) return k;
  }
  return on[on.length - 1][0];
}

/* ---------------- Centre for the Greek Language: text bank ---------------- */

export interface TextbankItem {
  id: number;
  title: string;
  level: Cefr;
  skill: Mode;
}

export const TEXTBANK: TextbankItem[] = (textbankIndex as { items: TextbankItem[] }).items;

export const textbankUrl = (id: number) => `https://www.greek-language.gr/certification/dbs/teachers/show.html?id=${id}`;

/** A text-bank text for this skill at exactly this level that hasn't been used yet. */
export function pickTextbank(
  mode: Mode,
  level: Cefr,
  usedUrls: Set<string>,
  rnd: () => number = Math.random,
): TextbankItem | null {
  const pool = TEXTBANK.filter((t) => t.skill === mode && t.level === level && !usedUrls.has(textbankUrl(t.id)));
  return pool.length ? pool[Math.floor(rnd() * pool.length)] : null;
}

/* ---------------- Centre for the Greek Language: multimedia bank ---------------- */

/**
 * An authentic radio/TV recording with transcript. The level is the Centre's
 * label for the material as a whole, meant for taking excerpts for exam tasks,
 * and lengths vary a lot. So recordings are a separate exercise that doesn't
 * change the level estimate, and they aren't used in the placement test.
 */
export interface MediaItem {
  id: number;
  title: string;
  level: Cefr;
  /** The mp3, streamed from the Centre's site (never copied into the app). */
  audio: string;
  /** Length of the recording in seconds. */
  sec: number;
  /** Words in the transcript (some transcripts cover only part of the recording). */
  words: number;
}

export const MEDIA: MediaItem[] = (mediaIndex as { items: MediaItem[] }).items;

export const mediaUrl = (id: number) => `https://www.greek-language.gr/certification/dbs/media/show.html?id=${id}`;

/**
 * Average words per minute of a recording (pauses and music included), or
 * undefined where the number would mislead: part of the transcript or of the
 * recording is missing, or there is a lot of music.
 */
export function wordsPerMinute(audioUrl: string | undefined): number | undefined {
  const m = MEDIA.find((x) => x.audio === audioUrl);
  if (!m) return undefined;
  const wpm = Math.round((m.words / m.sec) * 60);
  return wpm >= 90 && wpm <= 240 ? wpm : undefined;
}

const MEDIA_SKIP_KEY = "akou.mediaskip.v1";

/** Recordings whose transcript couldn't be turned into a lesson (not tried again, to save cost). */
export function loadMediaSkip(): string[] {
  try {
    return JSON.parse(localStorage.getItem(MEDIA_SKIP_KEY) ?? "[]") as string[];
  } catch {
    return [];
  }
}

export function skipMedia(url: string): void {
  try {
    localStorage.setItem(MEDIA_SKIP_KEY, JSON.stringify([...new Set([...loadMediaSkip(), url])]));
  } catch {
    /* storage blocked: it may be tried again */
  }
}

/** Shortest transcript worth writing questions for, and shortest recording (one in the bank is cut off after 8 seconds). */
const MIN_TRANSCRIPT_WORDS = 60;
const MIN_SECONDS = 30;

/**
 * Unused recordings for the "Real-life listening" exercise, nearest level
 * first (the easier one if two are equally near). Within a level, recordings
 * whose questions are already written come first, then the shortest.
 */
export function mediaChoices(level: Cefr, usedUrls: Set<string>, readyUrls: Set<string> = new Set()): MediaItem[] {
  const skip = new Set(loadMediaSkip());
  const t = levelToNum(level);
  const key = (m: MediaItem) => {
    const n = levelToNum(m.level);
    return [Math.abs(n - t), n, readyUrls.has(mediaUrl(m.id)) ? 0 : 1, m.sec];
  };
  return MEDIA.filter(
    (m) =>
      LEVELS.includes(m.level) &&
      m.words >= MIN_TRANSCRIPT_WORDS &&
      m.sec >= MIN_SECONDS &&
      !usedUrls.has(mediaUrl(m.id)) &&
      !skip.has(mediaUrl(m.id)),
  ).sort((a, b) => {
    const [x, y] = [key(a), key(b)];
    const d = x.findIndex((v, k) => v !== y[k]);
    return d < 0 ? 0 : x[d] - y[d];
  });
}

export function interestList(s: Settings): string[] {
  return s.interests
    .split(/[,\n;]/)
    .map((x) => x.trim())
    .filter(Boolean);
}

/* ---------------- Greek Wikipedia ---------------- */

const WIKI_API = "https://el.wikipedia.org/w/api.php";
const MIN_EXTRACT = 1500;
const MAX_EXTRACT = 7000;

async function wikiQuery(params: Record<string, string>, signal?: AbortSignal): Promise<any> {
  const qs = new URLSearchParams({ format: "json", formatversion: "2", origin: "*", ...params });
  const res = await fetch(`${WIKI_API}?${qs}`, { signal });
  if (!res.ok) throw new Error(`Wikipedia returned HTTP ${res.status}`);
  return res.json();
}

async function candidateTitles(interests: string[], rnd: () => number, signal?: AbortSignal): Promise<string[]> {
  if (interests.length && rnd() < 0.7) {
    const term = interests[Math.floor(rnd() * interests.length)];
    const j = await wikiQuery({ action: "query", list: "search", srsearch: term, srnamespace: "0", srlimit: "20" }, signal);
    const hits: { title: string; size?: number }[] = j?.query?.search ?? [];
    const good = hits.filter((h) => (h.size ?? 0) > 4000);
    const pool = good.length ? good : hits;
    if (pool.length) {
      const start = Math.floor(rnd() * pool.length);
      return [...pool.slice(start), ...pool.slice(0, start)].map((h) => h.title).slice(0, 4);
    }
  }
  // Random articles: take a batch and prefer the longest (random picks are often stubs).
  const j = await wikiQuery(
    { action: "query", generator: "random", grnnamespace: "0", grnlimit: "20", prop: "info" },
    signal,
  );
  const pages: { title: string; length?: number }[] = j?.query?.pages ?? [];
  return pages
    .slice()
    .sort((a, b) => (b.length ?? 0) - (a.length ?? 0))
    .slice(0, 4)
    .map((p) => p.title);
}

export async function fetchWikipedia(
  s: Settings,
  avoidTitles: string[] = [],
  rnd: () => number = Math.random,
  signal?: AbortSignal,
): Promise<Material> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const titles = (await candidateTitles(interestList(s), rnd, signal)).filter((t) => !avoidTitles.includes(t));
    for (const title of titles) {
      const j = await wikiQuery(
        {
          action: "query",
          prop: "extracts|info",
          inprop: "url",
          explaintext: "1",
          exsectionformat: "plain",
          redirects: "1",
          titles: title,
        },
        signal,
      );
      const page = j?.query?.pages?.[0];
      const extract: string = page?.extract ?? "";
      if (extract.length >= MIN_EXTRACT) {
        return {
          kind: "wikipedia",
          text: extract.slice(0, MAX_EXTRACT),
          title: page.title,
          url: page.fullurl ?? `https://el.wikipedia.org/wiki/${encodeURIComponent(page.title)}`,
          publisher: "Βικιπαίδεια",
          license: "CC BY-SA 4.0",
        };
      }
    }
  }
  throw new Error("Couldn't find a suitable Wikipedia article. Try again, or change your interests.");
}

/* ---------------- AI-written everyday texts ---------------- */

const EVERYDAY_TOPICS = [
  "a conversation at a bakery or a laiki (street market)",
  "booking a room on an island by phone",
  "two friends planning a weekend trip",
  "a voicemail from a landlord about repairs",
  "an email to a colleague about a schedule change",
  "a radio announcement about a ferry strike and changed timetables",
  "a doctor's appointment",
  "a neighbour asking for help",
  "a short story about a name day celebration",
  "a blog post about learning to cook a regional dish",
  "a dialogue at the KTEO or a public service office",
  "a weather forecast and its effect on weekend plans",
  "a museum audio guide",
  "a podcast-style monologue about city life vs village life",
  "a customer complaint about a delivery",
  "a job interview for a summer job",
  "a story about a lost item on the metro",
  "parents discussing school and after-school activities",
  "an announcement at the airport or port",
  "a short opinion piece about tourism on the islands",
];

export function aiMaterial(s: Settings, rnd: () => number = Math.random): Material {
  const interests = interestList(s);
  const useInterest = interests.length > 0 && rnd() < 0.5;
  const topicHint = useInterest
    ? `something related to: ${interests[Math.floor(rnd() * interests.length)]}`
    : EVERYDAY_TOPICS[Math.floor(rnd() * EVERYDAY_TOPICS.length)];
  return { kind: "ai", text: "", topicHint };
}
