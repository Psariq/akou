import { describe, expect, it } from "vitest";
import { MAX_CHANGE, applyProposal, blend, estimateTheta, openMonth, proposal, stage2Level, startLevel, type MonthState } from "./placement";
import { describeTheta } from "./cefr";

describe("when the placement test is open", () => {
  it("in the last 7 days of a month", () => {
    expect(openMonth(new Date(2026, 10, 23))).toBeNull(); // 23 Nov (30 days)
    expect(openMonth(new Date(2026, 10, 24))).toBe("2026-11");
    expect(openMonth(new Date(2026, 10, 30))).toBe("2026-11");
    expect(openMonth(new Date(2027, 1, 22))).toBe("2027-02"); // February (28 days)
  });
  it("and for the previous month during the first 7 days", () => {
    expect(openMonth(new Date(2026, 11, 1))).toBe("2026-11");
    expect(openMonth(new Date(2026, 11, 7))).toBe("2026-11");
    expect(openMonth(new Date(2027, 0, 3))).toBe("2026-12");
    expect(openMonth(new Date(2026, 11, 8))).toBeNull();
  });
});

describe("adaptive levels", () => {
  it("starts at the level of the normal lessons, never below A2", () => {
    expect(startLevel(2.0)).toBe("A2");
    expect(startLevel(3.4)).toBe("B1");
    expect(startLevel(3.9)).toBe("B2"); // lessons are B2 by then
    expect(startLevel(1.8)).toBe("A2"); // starting at A1 would cap the result at the end of A2
  });
  it("a start at A1 could not show more than the end of A2, a start at A2 can", () => {
    const perfect = (a: "A1" | "A2", b: "A2" | "B1") => estimateTheta([{ level: a, score: 1 }, { level: b, score: 1 }]);
    expect(perfect("A1", "A2")).toBeLessThan(3);
    expect(perfect("A2", "B1")).toBeGreaterThan(3.5);
  });
  it("goes up after ≥60% and down otherwise, within A1–C1", () => {
    expect(stage2Level("A2", 0.6)).toBe("B1");
    expect(stage2Level("A2", 0.59)).toBe("A1");
    expect(stage2Level("C1", 0.9)).toBe("C1");
    expect(stage2Level("A1", 0.1)).toBe("A1");
  });
});

describe("placement estimate", () => {
  const lvl = (t: number) => describeTheta(t);
  it("~65% at a level means 'just reached that level'", () => {
    expect(estimateTheta([{ level: "B1", score: 0.65 }])).toBeCloseTo(3.0, 1);
  });
  it("strong at A2 and fair at B1 → late A2 / early B1", () => {
    const t = estimateTheta([
      { level: "A2", score: 0.9 },
      { level: "B1", score: 0.6 },
    ]);
    expect(t).toBeGreaterThan(2.7);
    expect(t).toBeLessThan(3.2);
  });
  it("weak at A2 and fair at A1 → A1", () => {
    expect(lvl(estimateTheta([{ level: "A2", score: 0.3 }, { level: "A1", score: 0.6 }])).level).toBe("A1");
  });
  it("never claims more than one level beyond what was tested", () => {
    const t = estimateTheta([
      { level: "A2", score: 1 },
      { level: "B1", score: 1 },
    ]);
    expect(t).toBeLessThan(4);
    expect(lvl(t).level).toBe("B1");
  });
  it("more right means a higher estimate", () => {
    const a = estimateTheta([{ level: "B1", score: 0.5 }, { level: "A2", score: 0.8 }]);
    const b = estimateTheta([{ level: "B1", score: 0.5 }, { level: "A2", score: 0.95 }]);
    expect(b).toBeGreaterThan(a);
  });
});

describe("proposal", () => {
  it("lists reading, listening and (if written) writing", () => {
    const m: MonthState = {
      month: "2026-11",
      prepared: {},
      results: {
        reading: { stages: [], theta: 2.8, completedAt: "", writing: { level: "B1", answer: "x" } },
        listening: { stages: [], theta: 2.4, completedAt: "" },
      },
    };
    const progress = { reading: { theta: 2, n: 5 }, listening: { theta: 2, n: 5 } };
    const p = proposal(m, progress);
    expect(p).toEqual([
      { skill: "reading", from: 2, test: 2.8, to: 2.4 },
      { skill: "listening", from: 2, test: 2.4, to: 2.2 },
      { skill: "writing", from: undefined, test: 3.5, to: 3.5 }, // no estimate yet: the test counts fully
    ]);
    // Applying keeps the weight of earlier lessons; the test counts as two more sessions.
    expect(applyProposal(progress, p)).toEqual({
      reading: { theta: 2.4, n: 7 },
      listening: { theta: 2.2, n: 7 },
      writing: { theta: 3.5, n: 2 },
    });
  });
});

describe("blending the test with the lessons", () => {
  it("goes half way, and never more than half a level", () => {
    expect(blend({ theta: 3, n: 10 }, 3.6)).toBe(3.3);
    expect(blend({ theta: 3, n: 10 }, 2.4)).toBe(2.7);
    expect(blend({ theta: 3.92, n: 5 }, 2.16)).toBe(3.42); // December 2026, listening: was −1.76 levels
    expect(blend({ theta: 2.37, n: 8 }, 3.87)).toBe(2.87);
    for (let t = 1; t < 6; t += 0.25)
      for (let x = 1; x < 6; x += 0.25) expect(Math.abs(blend({ theta: t, n: 4 }, x) - t)).toBeLessThanOrEqual(MAX_CHANGE + 1e-9);
  });
  it("counts fully if there are no earlier results", () => {
    expect(blend({ theta: 2, n: 0 }, 3.4)).toBe(3.4);
    expect(blend(undefined, 3.4)).toBe(3.4);
  });
});
