import { describe, expect, it } from "vitest";
import { parseNewsReply, replyJson } from "./claude";
import { MODEL_INFO, costOf } from "./pricing";
import { DEFAULT_SETTINGS, upgradeModel } from "./storage";
import { MEDIA, wordsPerMinute } from "./sources";
import { splitSentences } from "./tts";
import { realLife, streakDays } from "./stats";
import type { SessionRecord } from "./types";

describe("news reply parsing", () => {
  const facts = "Η κυβέρνηση ανακοίνωσε νέα μέτρα για τη στέγαση. ".repeat(6);
  it("parses the structured reply", () => {
    const r = parseNewsReply(`TITLE: Νέα μέτρα για τη στέγαση\nURL: https://www.ertnews.gr/x\nPUBLISHER: ΕΡΤ\nDATE: unknown\nFACTS:\n${facts}`);
    expect(r?.title).toBe("Νέα μέτρα για τη στέγαση");
    expect(r?.url).toBe("https://www.ertnews.gr/x");
    expect(r?.text.length).toBeGreaterThan(200);
  });
  it("returns null for NOT_FOUND or too little text", () => {
    expect(parseNewsReply("NOT_FOUND: blocked")).toBeNull();
    expect(parseNewsReply("TITLE: x\nFACTS:\nshort")).toBeNull();
  });
  it("drops non-http URLs", () => {
    expect(parseNewsReply(`TITLE: x\nURL: javascript:alert(1)\nFACTS:\n${facts}`)?.url).toBeUndefined();
  });
});

describe("pricing", () => {
  it("estimates cost from usage", () => {
    const c = costOf("claude-sonnet-5-5", { input_tokens: 10_000, output_tokens: 3_000, server_tool_use: { web_search_requests: 1 } });
    // 10k * $2/M + 3k * $10/M + 1 search * $0.01
    expect(c.usd).toBeCloseTo(0.02 + 0.03 + 0.01, 6);
  });
});

describe("sentence splitting", () => {
  it("splits on Greek question marks and full stops", () => {
    expect(splitSentences("Πού πας; Πάω σπίτι. Εντάξει!")).toEqual(["Πού πας;", "Πάω σπίτι.", "Εντάξει!"]);
  });
});

describe("streak", () => {
  it("counts consecutive days ending today or yesterday", () => {
    const mk = (d: string) => ({ date: new Date(d).toISOString() }) as SessionRecord;
    const now = new Date("2026-11-13T12:00:00");
    expect(streakDays([mk("2026-11-11T10:00:00"), mk("2026-11-12T10:00:00"), mk("2026-11-13T09:00:00")], now)).toBe(3);
    expect(streakDays([mk("2026-11-11T10:00:00"), mk("2026-11-12T10:00:00")], now)).toBe(2);
    expect(streakDays([mk("2026-11-10T10:00:00")], now)).toBe(0);
  });
});

describe("models", () => {
  it("moves Opus 5.5 to 5.6 once, keeps a later choice of 5.5, and leaves the other models alone", () => {
    expect(upgradeModel({ model: "claude-opus-5-5" }).model).toBe("claude-opus-5-6");
    expect(upgradeModel({ model: "claude-opus-5-5", modelsFrom: "5.5-default" }).model).toBe("claude-opus-5-6");
    expect(upgradeModel({ model: "claude-opus-5-6", modelsFrom: "5.6" }).model).toBe("claude-opus-5-6");
    expect(upgradeModel({ model: "claude-sonnet-5-5" }).model).toBe("claude-sonnet-5-5");
    expect(upgradeModel({ model: "claude-haiku-5-5" }).model).toBe("claude-haiku-5-5");
    expect(upgradeModel({ ...DEFAULT_SETTINGS, model: "claude-opus-5-5" }).model).toBe("claude-opus-5-5");
    expect(upgradeModel({})).not.toHaveProperty("model");
    expect(MODEL_INFO[DEFAULT_SETTINGS.model]).toBeTruthy();
  });
  it("reads the JSON from the last text block only", () => {
    expect(replyJson([{ type: "text", text: "Let me load {the page}." }, { type: "web_fetch_tool_result" }, { type: "text", text: '{"a":1}' }])).toEqual({ a: 1 });
    expect(replyJson([{ type: "text", text: '{"a":[1,' }])).toBeNull();
    expect(replyJson([])).toBeNull();
  });
});

describe("real-life listening on the progress screen", () => {
  const mk = (score: number, audioUrl?: string) => ({ score, source: { kind: "textbank", audioUrl } }) as unknown as SessionRecord;
  it("averages the last 5 recordings and compares only with 5 full ones before", () => {
    expect(realLife([mk(1)]).recent).toBeUndefined();
    const six = [0.1, 0.5, 0.5, 0.5, 0.5, 1].map((x) => mk(x, "a"));
    expect(realLife([...six, mk(0)]).recent).toBeCloseTo(0.6);
    expect(realLife(six).all[0].score).toBe(1);
    expect(realLife(six).before).toBeUndefined();
    expect(realLife([...[0.2, 0.2, 0.2, 0.2].map((x) => mk(x, "a")), ...six]).before).toBeCloseTo(0.18);
  });
  it("gives the speaking speed only where it's plausible", () => {
    const url = (id: number) => MEDIA.find((m) => m.id === id)!.audio;
    expect(wordsPerMinute(url(757))).toBe(110);
    expect(wordsPerMinute(url(730))).toBeUndefined(); // 194 words for 334 s: partial transcript or music
    expect(wordsPerMinute(url(1040))).toBeUndefined(); // 798 words for 109 s: the recording is cut off
    expect(wordsPerMinute(undefined)).toBeUndefined();
  });
});
