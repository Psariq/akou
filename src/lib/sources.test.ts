import { describe, expect, it } from "vitest";
import { MEDIA, TEXTBANK, mediaChoices, mediaUrl, pickMixedSource, pickTextbank, skipMedia, textbankUrl } from "./sources";
import { DEFAULT_SETTINGS } from "./storage";
import type { Settings } from "./types";

const seq = (...xs: number[]) => {
  let i = 0;
  return () => xs[i++ % xs.length];
};

describe("source policy for Mixed / background lessons", () => {
  it("never picks news, and uses AI-written texts only for listening", () => {
    const seen = { reading: new Set<string>(), listening: new Set<string>() };
    for (let r = 0; r < 1; r += 0.01) {
      seen.reading.add(pickMixedSource(DEFAULT_SETTINGS, "reading", () => r));
      seen.listening.add(pickMixedSource(DEFAULT_SETTINGS, "listening", () => r));
    }
    expect([...seen.reading].sort()).toEqual(["textbank", "wikipedia"]);
    expect([...seen.listening].sort()).toEqual(["ai", "textbank", "wikipedia"]);
  });

  it("prefers the graded text bank (60%)", () => {
    expect(pickMixedSource(DEFAULT_SETTINGS, "reading", seq(0.59))).toBe("textbank");
    expect(pickMixedSource(DEFAULT_SETTINGS, "reading", seq(0.61))).toBe("wikipedia");
  });

  it("respects disabled sources", () => {
    const s: Settings = { ...DEFAULT_SETTINGS, sources: { textbank: false, wikipedia: true, news: true, ai: true } };
    expect(pickMixedSource(s, "reading", seq(0.1))).toBe("wikipedia");
    const none: Settings = { ...DEFAULT_SETTINGS, sources: { textbank: false, wikipedia: false, news: true, ai: true } };
    expect(pickMixedSource(none, "reading")).toBe("ai");
  });
});

describe("text bank", () => {
  it("has graded reading and listening texts from A2 to C1", () => {
    for (const level of ["A2", "B1", "B2", "C1"] as const) {
      expect(TEXTBANK.filter((t) => t.level === level && t.skill === "reading").length).toBeGreaterThan(10);
      expect(TEXTBANK.filter((t) => t.level === level && t.skill === "listening").length).toBeGreaterThan(10);
    }
  });

  it("picks an unused text of the right level and skill", () => {
    const t = pickTextbank("listening", "B1", new Set(), seq(0));
    expect(t?.level).toBe("B1");
    expect(t?.skill).toBe("listening");
    const all = new Set(TEXTBANK.filter((x) => x.level === "B1" && x.skill === "listening").map((x) => textbankUrl(x.id)));
    expect(pickTextbank("listening", "B1", all)).toBeNull();
  });
});

describe("multimedia bank (original recordings)", () => {
  it("has graded audio at A2 to C2, each with an https mp3 on the Centre's site", () => {
    for (const lv of ["A2", "B1", "B2", "C1", "C2"] as const) expect(MEDIA.filter((m) => m.level === lv).length).toBeGreaterThan(0);
    for (const m of MEDIA) expect(m.audio).toMatch(/^https:\/\/www\.greek-language\.gr\/certification\/files\/audio\/.+\.mp3$/);
    expect(new Set(MEDIA.map((m) => m.id)).size).toBe(MEDIA.length);
  });

  it("suggests unused recordings, nearest level first and shortest first, never one that failed before", () => {
    const mem = new Map<string, string>();
    (globalThis as any).localStorage = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v) };
    const all = mediaChoices("B1", new Set());
    const b1 = all.filter((m) => m.level === "B1");
    expect(all.slice(0, b1.length)).toEqual(b1);
    expect(b1.map((m) => m.sec)).toEqual(b1.map((m) => m.sec).sort((a, b) => a - b));
    expect(all[b1.length].level).toBe("A2"); // then the easier neighbour
    expect(all.every((m) => m.words >= 60 && m.sec >= 30)).toBe(true); // 1043: 37 words; 1057: cut off after 8 seconds
    // Used ones disappear; one whose questions are already written comes first; failed ones are skipped.
    const last = b1[b1.length - 1];
    expect(mediaChoices("B1", new Set([mediaUrl(b1[0].id)]), new Set([mediaUrl(last.id)]))[0].id).toBe(last.id);
    skipMedia(mediaUrl(b1[0].id));
    expect(mediaChoices("B1", new Set()).some((m) => m.id === b1[0].id)).toBe(false);
    delete (globalThis as any).localStorage;
  });

  it("knows the length of every recording and transcript", () => {
    for (const m of MEDIA) expect(m.sec > 0 && m.words > 0, String(m.id)).toBe(true);
  });
});
