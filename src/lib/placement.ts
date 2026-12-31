import type { Cefr, Lesson, Mode, Progress, SkillProgress } from "./types";
import { LEVELS, clampTheta, expectedScore, levelToNum, targetFor } from "./cefr";

/**
 * Monthly placement test (reading and listening, adaptive, 2 texts each).
 *
 * Stage 1 is at the level of the learner's normal lessons. Stage 2 goes one
 * level up if stage 1 was at least STEP_UP_AT right, otherwise one level down.
 * The test score is the level that best explains both scores under the same
 * model the app uses for normal sessions (expectedScore).
 *
 * Two texts are weak evidence: for a learner whose level doesn't change, two
 * tests in a row easily differ by half a level, sometimes by a whole one. So
 * the test corrects the estimate from the normal lessons instead of replacing
 * it (see blend). The learner then confirms whether to apply it.
 *
 * Texts come from the Centre's text bank, which is consistent in length within
 * a level. Original recordings are not used: they vary from 1 to 10 minutes at
 * the same level, so results wouldn't be comparable from month to month.
 */

export const STEP_UP_AT = 0.6;
/** The new estimate moves this share of the way from the current one to the test score … */
export const BLEND = 0.5;
/** … but never by more than this (in CEFR levels). */
export const MAX_CHANGE = 0.5;
/** Window: the last 7 days of a month, plus the first 7 days of the next month (if not done yet). */
export const WINDOW_DAYS_BEFORE_END = 7;
export const GRACE_DAYS_AFTER = 7;
/** Placement tests use levels A1–C1 (the range of the app's estimate). */
const PLACEMENT_LEVELS: Cefr[] = ["A1", "A2", "B1", "B2", "C1"];

export interface StageResult {
  level: Cefr;
  score: number;
  lessonId: string;
  title: string;
  sourceUrl?: string;
}

export interface PartResult {
  stages: StageResult[];
  theta: number;
  completedAt: string;
  /** Reading part: the longer writing task. */
  writing?: { level: Cefr; answer: string; feedback?: string; corrected?: string };
}

export interface Prepared {
  /** Level of stage 1 (decided when preparing). */
  start: Cefr;
  stage1?: Lesson;
  up?: Lesson;
  down?: Lesson;
}

export interface Proposal {
  skill: "reading" | "listening" | "writing";
  /** Estimate before the test (none if there wasn't one yet). */
  from?: number;
  /** Score of this test alone. */
  test: number;
  /** New estimate if applied. */
  to: number;
}

export interface MonthState {
  month: string; // "2026-11"
  prepared: Partial<Record<Mode, Prepared>>;
  results: Partial<Record<Mode, PartResult>>;
  /** undefined = not decided yet; true = applied; false = kept current levels. */
  applied?: boolean;
  /** What was applied, for display afterwards. */
  outcome?: Proposal[];
  /** Hide the home banner until this ISO date. */
  snoozedUntil?: string;
  /** API cost of preparing and grading this test. */
  costUsd?: number;
}

/* ---------------- Timing ---------------- */

export const monthKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;

function daysInMonth(d: Date): number {
  return new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
}

/**
 * Which month's test is open right now (null if none): the current month in
 * its last 7 days, or the previous month during the first 7 days of a new one.
 */
export function openMonth(now: Date = new Date()): string | null {
  if (now.getDate() > daysInMonth(now) - WINDOW_DAYS_BEFORE_END) return monthKey(now);
  if (now.getDate() <= GRACE_DAYS_AFTER) return monthKey(new Date(now.getFullYear(), now.getMonth() - 1, 1));
  return null;
}

export function monthLabel(key: string): string {
  const [y, m] = key.split("-").map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString(undefined, { month: "long", year: "numeric" });
}

/* ---------------- Levels ---------------- */

/**
 * Stage 1 level: the level of the learner's normal lessons (never below A2).
 * Starting lower would cap the result: two perfect texts at A1 and A2 can't
 * show more than "end of A2".
 */
export function startLevel(theta: number): Cefr {
  return targetFor(theta).level;
}

export function stage2Level(start: Cefr, stage1Score: number): Cefr {
  const i = PLACEMENT_LEVELS.indexOf(start);
  const j = stage1Score >= STEP_UP_AT ? Math.min(i + 1, PLACEMENT_LEVELS.length - 1) : Math.max(i - 1, 0);
  return PLACEMENT_LEVELS[j];
}

/**
 * The level (theta) that best explains the stage scores (least squares on the
 * app's expected-score model), limited to at most one level beyond the levels
 * actually tested.
 */
export function estimateTheta(stages: Pick<StageResult, "level" | "score">[]): number {
  const nums = stages.map((s) => levelToNum(s.level));
  const lo = Math.max(1, Math.min(...nums) - 1);
  const hi = Math.min(5.99, Math.max(...nums) + 0.99);
  let best = lo;
  let bestErr = Infinity;
  for (let t = lo; t <= hi + 1e-9; t += 0.01) {
    const err = stages.reduce((a, s) => a + (s.score - expectedScore(t, levelToNum(s.level))) ** 2, 0);
    if (err < bestErr - 1e-12) {
      bestErr = err;
      best = t;
    }
  }
  return Math.round(best * 100) / 100;
}

export const LEVEL_NAMES = LEVELS;

/* ---------------- Storage ---------------- */

const KEY = "akou.placement.v1";

type Store = Record<string, MonthState>;

function load(): Store {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? "{}") as Store;
  } catch {
    return {};
  }
}

function save(s: Store): void {
  // Keep prepared lessons only for the open/last month; results are kept for history.
  const keys = Object.keys(s).sort();
  for (const k of keys.slice(0, -1)) s[k].prepared = {};
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* ignore */
  }
}

export function getMonth(month: string): MonthState {
  return load()[month] ?? { month, prepared: {}, results: {} };
}

export function updateMonth(month: string, fn: (m: MonthState) => MonthState): MonthState {
  const s = load();
  const next = fn(s[month] ?? { month, prepared: {}, results: {} });
  s[month] = next;
  save(s);
  return next;
}

export function allMonths(): MonthState[] {
  return Object.values(load()).sort((a, b) => a.month.localeCompare(b.month));
}

export function isComplete(m: MonthState): boolean {
  return !!m.results.reading && !!m.results.listening;
}

/** Text-bank URLs used in placement tests (so they aren't repeated in normal lessons). */
export function placementUsedUrls(): string[] {
  return allMonths().flatMap((m) =>
    [...Object.values(m.results).flatMap((r) => r?.stages.map((s) => s.sourceUrl) ?? []),
     ...Object.values(m.prepared).flatMap((p) => [p?.stage1, p?.up, p?.down].map((l) => l?.source.url))].filter(
      (x): x is string => !!x,
    ),
  );
}

/** New estimate: part of the way to the test score, by at most MAX_CHANGE. Without earlier results the test counts fully. */
export function blend(p: SkillProgress | undefined, test: number): number {
  if (!p || p.n === 0) return test;
  const change = Math.min(MAX_CHANGE, Math.max(-MAX_CHANGE, BLEND * (test - p.theta)));
  return Math.round(clampTheta(p.theta + change) * 100) / 100;
}

/** Proposed new estimates after a completed test. */
export function proposal(m: MonthState, progress: Progress): Proposal[] {
  const out: Proposal[] = [];
  const add = (skill: Proposal["skill"], test: number) => {
    const p = progress[skill];
    out.push({ skill, from: p && (p.n > 0 || skill !== "writing") ? p.theta : undefined, test, to: blend(p, test) });
  };
  if (m.results.reading) add("reading", m.results.reading.theta);
  if (m.results.listening) add("listening", m.results.listening.theta);
  const w = m.results.reading?.writing;
  if (w) add("writing", levelToNum(w.level) + 0.5);
  return out;
}

/** Progress after applying the proposal; the lesson history keeps its weight, and the test counts as 2 more sessions. */
export function applyProposal(progress: Progress, props: Proposal[]): Progress {
  const next: Progress = { ...progress };
  for (const p of props) next[p.skill] = { theta: p.to, n: (progress[p.skill]?.n ?? 0) + 2 };
  return next;
}
