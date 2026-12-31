/**
 * End-to-end smoke test against the PRODUCTION build (CSP active), in a phone-sized
 * browser, with the Anthropic API, Wikipedia and speech synthesis mocked.
 * No real API calls are made and no key is needed.
 *
 *   npm run build && npx vite preview --port 4173 &
 *   node e2e/smoke.mjs            # needs the `playwright` package and Chromium
 */
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";

// require() so a globally installed Playwright (NODE_PATH) is found too.
const { chromium } = createRequire(import.meta.url)("playwright");

const BASE = process.env.BASE_URL ?? "http://localhost:4173/";
const SHOTS = new URL("./screenshots/", import.meta.url).pathname;
mkdirSync(SHOTS, { recursive: true });

const segmentsReading = [
  { speaker: "", text: "Η Μαρία ζει στη Θεσσαλονίκη και δουλεύει σε ένα μικρό αρτοποιείο κοντά στο λιμάνι." },
  { speaker: "", text: "Κάθε πρωί ξυπνάει στις πέντε. Ψήνει ψωμί, κουλούρια και τυρόπιτες. Οι πελάτες έρχονται νωρίς, πριν πάνε στη δουλειά." },
  { speaker: "", text: "Την περασμένη εβδομάδα έγινε απεργία στα πλοία και το λιμάνι ήταν άδειο. Η Μαρία πούλησε λιγότερα, αλλά δεν στεναχωρήθηκε." },
];
const segmentsListening = [
  { speaker: "Νίκος", text: "Γεια σου Ελένη! Πάμε στο νησί το Σάββατο;" },
  { speaker: "Ελένη", text: "Θα ήθελα, αλλά λένε ότι θα έχει απεργία στα πλοία." },
  { speaker: "Νίκος", text: "Τότε πάμε την Κυριακή. Θα κλείσω δωμάτιο σήμερα." },
];

function lesson(segments, title) {
  return {
    title,
    title_en: "Test title",
    topic: "everyday life",
    level: "B1",
    segments,
    glossary: [
      { greek: "το αρτοποιείο", english: "bakery", note: "το αρτοποιείο (n.)" },
      { greek: "η απεργία", english: "strike", note: "η απεργία (f.)" },
    ],
    tasks: [
      { type: "multiple_choice", skill: "gist", prompt: "Ποιο είναι το θέμα;", prompt_en: "What is the topic?", options: ["Η δουλειά της Μαρίας", "Ένα ταξίδι", "Ένα σχολείο", "Ο καιρός"], correct_index: 0, accepted_answers: [], pairs: [], explanation: "The text describes Maria's work." },
      { type: "multiple_choice", skill: "detail", prompt: "Τι ώρα ξυπνάει;", prompt_en: "What time does she wake up?", options: ["Στις έξι", "Στις πέντε", "Στις επτά", "Στις οκτώ"], correct_index: 1, accepted_answers: [], pairs: [], explanation: "«ξυπνάει στις πέντε»" },
      { type: "true_false", skill: "detail", prompt: "Το λιμάνι ήταν γεμάτο.", prompt_en: "The port was full.", options: ["Σωστό", "Λάθος"], correct_index: 1, accepted_answers: [], pairs: [], explanation: "«το λιμάνι ήταν άδειο»" },
      { type: "true_false", skill: "inference", prompt: "Η Μαρία είναι ήρεμος άνθρωπος.", prompt_en: "Maria is a calm person.", options: ["Σωστό", "Λάθος"], correct_index: 0, accepted_answers: [], pairs: [], explanation: "«δεν στεναχωρήθηκε»" },
      { type: "vocab_match", skill: "vocabulary", prompt: "Αντιστοίχισε.", prompt_en: "Match.", options: [], correct_index: -1, accepted_answers: [], pairs: [{ greek: "η απεργία", english: "strike" }, { greek: "το λιμάνι", english: "port" }, { greek: "ψήνει", english: "bakes" }, { greek: "άδειο", english: "empty" }], explanation: "" },
      { type: "gap_fill", skill: "grammar", prompt: "Η Μαρία ___ (πουλάω) λιγότερα.", prompt_en: "Maria sold less.", options: [], correct_index: -1, accepted_answers: ["πούλησε"], pairs: [], explanation: "Αόριστος: πούλησε." },
      { type: "short_answer", skill: "writing", prompt: "Θα ήθελες να δουλεύεις σε αρτοποιείο; Γιατί;", prompt_en: "Would you like to work in a bakery? Why?", options: [], correct_index: -1, accepted_answers: [], pairs: [], explanation: "Ναι, γιατί μου αρέσει το φρέσκο ψωμί." },
    ],
  };
}

const grading = {
  results: [{ task_id: "t7", score: 0.8, feedback: "Good answer; watch the verb ending.", corrected_answer: "Ναι, γιατί μου αρέσει το ψωμί.", cefr_level: "B1" }],
  overall_comment: "Well done. Practise the aorist of -άω verbs.",
};

const newsReply = `TITLE: Απεργία στα πλοία την Πέμπτη
URL: https://www.ertnews.gr/eidiseis/test
PUBLISHER: ΕΡΤ
DATE: 2026-11-12
FACTS:
${"Οι ναυτεργάτες κήρυξαν απεργία 24 ωρών την Πέμπτη. Τα πλοία θα μείνουν δεμένα στα λιμάνια. ".repeat(5)}`;

let lastGradingPrompt = "";
const calls = { extras: 0, news: 0, lesson: 0, textbank: 0, recording: 0, mp3: 0, grading: 0, models: 0, wiki: 0, gloss: 0, lookup: 0, badFormat: 0 };
let failFormat = 0;

// A recording from the multimedia bank: the transcript on the page and in the lesson must match word for word.
const segmentsRecording = [
  ...segmentsListening,
  { speaker: "Ελένη", text: "Εντάξει, αλλά πρώτα θα ρωτήσω στο λιμάνι αν υπάρχει πλοίο την Κυριακή το πρωί." },
];

/** One second of silence as a WAV file, served in place of the Centre's mp3s. */
function silentWav(seconds = 1, rate = 8000) {
  const n = seconds * rate;
  const b = Buffer.alloc(44 + n * 2);
  b.write("RIFF", 0); b.writeUInt32LE(36 + n * 2, 4); b.write("WAVE", 8); b.write("fmt ", 12);
  b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(rate, 24);
  b.writeUInt32LE(rate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write("data", 36); b.writeUInt32LE(n * 2, 40);
  return b;
}

function msg(text, extra = {}) {
  return {
    id: "msg_test",
    type: "message",
    role: "assistant",
    model: "claude-opus-5-6",
    content: [{ type: "text", text }],
    stop_reason: "end_turn",
    stop_sequence: null,
    usage: { input_tokens: 3000, output_tokens: 2500, cache_creation_input_tokens: 0, cache_read_input_tokens: 0, ...extra },
  };
}

const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "*",
  "access-control-allow-methods": "GET,POST,OPTIONS",
};

async function mockApis(page) {
  await page.route("https://api.anthropic.com/**", async (route) => {
    const req = route.request();
    if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
    const url = new URL(req.url());
    if (url.pathname.startsWith("/v1/models")) {
      calls.models++;
      return route.fulfill({ status: 200, headers: { ...CORS, "content-type": "application/json" }, body: JSON.stringify({ data: [], has_more: false, first_id: null, last_id: null }) });
    }
    const body = req.postDataJSON();
    // Current SDKs send the key as "Authorization: Bearer"; older ones used "x-api-key".
    const h = req.headers();
    if (h.authorization !== "Bearer sk-ant-test-key" && h["x-api-key"] !== "sk-ant-test-key") throw new Error("API key missing from request");
    if (h["anthropic-dangerous-direct-browser-access"] !== "true") throw new Error("browser-access header missing");
    if (body.model !== "claude-opus-5-6") throw new Error(`unexpected model ${body.model}`);
    if (failFormat > 0) {
      // 5.6 models: the reply never matched the format (billed, content cut off).
      failFormat--;
      calls.badFormat++;
      const bad = { ...msg('{"title": "Το'), stop_reason: "schema_enforcement_failed" };
      return route.fulfill({ status: 200, headers: { ...CORS, "content-type": "application/json" }, body: JSON.stringify(bad) });
    }
    let out;
    const fetchesPage = body.tools?.some((t) => t.name === "web_fetch") && body.output_config?.format;
    const sch = body.output_config?.format?.schema?.properties;
    if (sch?.tasks && !sch?.title) {
      // Extra practice: two grammar gap fills on the same text.
      calls.extras++;
      const extra = (n, sentence, answer) => ({ type: "gap_fill", skill: "grammar", prompt: sentence, prompt_en: `extra ${n}`, options: [], correct_index: -1, accepted_answers: [answer], pairs: [], explanation: "Αόριστος." });
      out = msg(JSON.stringify({ tasks: [extra(1, "Η Μαρία ___ (ξυπνάω) στις πέντε.", "ξύπνησε"), extra(2, "Οι πελάτες ___ (έρχομαι) νωρίς.", "ήρθαν")] }));
      return route.fulfill({ status: 200, headers: { ...CORS, "content-type": "application/json" }, body: JSON.stringify(out) });
    }
    if (fetchesPage) {
      // Text-bank lesson: Claude fetches the page and writes the lesson in one request.
      if (!body.tools[0].allowed_domains?.includes("www.greek-language.gr")) throw new Error("fetch not restricted to the text bank");
      calls.textbank++;
      calls.lesson++;
      const listening = body.messages[0].content.includes("listening");
      const recording = body.messages[0].content.includes("/dbs/media/show.html");
      if (recording) {
        calls.recording++;
        await new Promise((r) => setTimeout(r, 2500)); // questions take a while: listening must work meanwhile
      }
      const segs = recording ? segmentsRecording : listening ? segmentsListening : segmentsReading;
      const page = recording ? `Ηθοποιοί: Νίκος [ΝΚ], Ελένη [ΕΛ] Κείμενο ${segs.map((s) => `[ΧΧ]: ${s.text}`).join(" [μουσική] ")}` : "Κείμενο";
      out = msg(JSON.stringify(lesson(segs, listening ? "Ταξίδι στο νησί" : "Το αρτοποιείο της Μαρίας")));
      out.content.unshift(
        { type: "server_tool_use", id: "srvtoolu_1", name: "web_fetch", input: { url: "https://www.greek-language.gr/x" } },
        { type: "web_fetch_tool_result", tool_use_id: "srvtoolu_1", content: { type: "web_fetch_result", url: "https://www.greek-language.gr/x", content: { type: "document", source: { type: "text", media_type: "text/plain", data: page } } } },
      );
    } else if (body.tools) {
      calls.news++;
      out = msg(newsReply, { server_tool_use: { web_search_requests: 1, web_fetch_requests: 1 } });
    } else if (body.output_config?.format?.schema?.properties?.tasks) {
      calls.lesson++;
      const listening = body.messages[0].content.includes("listening");
      out = msg(JSON.stringify(lesson(listening ? segmentsListening : segmentsReading, listening ? "Ταξίδι στο νησί" : "Το αρτοποιείο της Μαρίας")));
    } else if (body.output_config?.format?.schema?.properties?.glosses) {
      // Glosses for every word of the text, except "λιμάνι" (to exercise the on-demand lookup).
      calls.gloss++;
      const text = body.messages[0].content.match(/<text>([\s\S]*?)<\/text>/)[1];
      const words = [...new Set(text.match(/[\p{L}\p{M}]+/gu))].filter((w) => w !== "λιμάνι");
      out = msg(JSON.stringify({ glosses: words.map((w) => ({ form: w, lemma: `LEMMA:${w}`, en: `EN:${w}`, note: "test note" })) }));
    } else if (body.output_config?.format?.schema?.properties?.lemma) {
      calls.lookup++;
      const word = body.messages[0].content.match(/«([^»]+)»/)[1];
      out = msg(JSON.stringify({ form: word, lemma: `το ${word}`, en: `LOOKUP:${word}`, note: "acc. sg." }));
    } else {
      calls.grading++;
      lastGradingPrompt = body.messages[0].content;
      out = msg(JSON.stringify(grading));
    }
    return route.fulfill({ status: 200, headers: { ...CORS, "content-type": "application/json" }, body: JSON.stringify(out) });
  });

  await page.route("https://www.greek-language.gr/**/*.mp3", async (route) => {
    calls.mp3++;
    // Like the Centre's server, answer range requests (needed to jump within a recording).
    const wav = silentWav();
    const [, from, to] = /bytes=(\d+)-(\d*)/.exec(route.request().headers().range ?? "") ?? [];
    const headers = { "content-type": "audio/wav", "accept-ranges": "bytes" };
    if (from === undefined) return route.fulfill({ status: 200, headers, body: wav });
    const last = to ? Math.min(Number(to), wav.length - 1) : wav.length - 1;
    return route.fulfill({ status: 206, headers: { ...headers, "content-range": `bytes ${from}-${last}/${wav.length}` }, body: wav.subarray(Number(from), last + 1) });
  });

  await page.route("https://el.wikipedia.org/**", async (route) => {
    calls.wiki++;
    const u = new URL(route.request().url());
    let body;
    if (u.searchParams.get("generator") === "random") {
      body = { query: { pages: [{ title: "Θεσσαλονίκη", length: 90000 }, { title: "Μικρό", length: 300 }] } };
    } else if (u.searchParams.get("list") === "search") {
      body = { query: { search: [{ title: "Θεσσαλονίκη", size: 90000 }] } };
    } else {
      body = { query: { pages: [{ title: "Θεσσαλονίκη", fullurl: "https://el.wikipedia.org/wiki/Θεσσαλονίκη", extract: "Η Θεσσαλονίκη είναι η δεύτερη μεγαλύτερη πόλη της Ελλάδας. ".repeat(60) }] } };
    }
    return route.fulfill({ status: 200, headers: { ...CORS, "content-type": "application/json" }, body: JSON.stringify(body) });
  });
}

// Fake speech synthesis: one Greek voice; each sentence "finishes" after 30 ms.
const FAKE_TTS = () => {
  const voice = { name: "Test Ελληνικά", lang: "el-GR", voiceURI: "test-el", default: true, localService: true };
  class FakeUtterance {
    constructor(text) { this.text = text; this.voice = null; this.lang = ""; this.rate = 1; this.pitch = 1; this.onend = null; this.onerror = null; }
  }
  let timer = null;
  const synth = {
    spoken: [],
    getVoices: () => [voice],
    addEventListener() {},
    removeEventListener() {},
    speak(u) { synth.spoken.push(u.text); timer = setTimeout(() => u.onend && u.onend({}), 30); },
    cancel() { clearTimeout(timer); },
    pause() {}, resume() {},
  };
  Object.defineProperty(window, "speechSynthesis", { value: synth, configurable: true });
  Object.defineProperty(window, "SpeechSynthesisUtterance", { value: FakeUtterance, configurable: true });
};

function assert(cond, message) {
  if (!cond) throw new Error(`ASSERTION FAILED: ${message}`);
  console.log(`  ✓ ${message}`);
}

async function answerTasks(page, { wrongGap = false, dontKnow = false, beforeWriting = null, extras = 0, noWriting = false } = {}) {
  // 1 gist (correct = first option)
  await page.getByRole("button", { name: "Η δουλειά της Μαρίας" }).click();
  await page.getByRole("button", { name: "Check" }).click();
  await page.getByText("Correct.").waitFor();
  await page.getByRole("button", { name: "Next" }).click();
  // 2 detail: "Don't know" (or a wrong answer on purpose); both score 0
  if (dontKnow) {
    await page.getByRole("button", { name: /Δεν ξέρω/ }).click();
    await page.getByRole("button", { name: "Check" }).click();
    await page.getByText("Here is the answer.").waitFor();
    await page.getByText("Answer: Στις πέντε.").waitFor();
  } else {
    await page.getByRole("button", { name: "Στις έξι" }).click();
    await page.getByRole("button", { name: "Check" }).click();
    await page.getByText("Not quite.").waitFor();
  }
  await page.getByRole("button", { name: "Next" }).click();
  // 3 true/false
  await page.getByRole("button", { name: "Λάθος" }).click();
  await page.getByRole("button", { name: "Check" }).click();
  await page.getByRole("button", { name: "Next" }).click();
  // 4 inference
  await page.getByRole("button", { name: "Σωστό" }).click();
  await page.getByRole("button", { name: "Check" }).click();
  await page.getByRole("button", { name: "Next" }).click();
  // 5 vocab match
  const map = { "η απεργία": "strike", "το λιμάνι": "port", "ψήνει": "bakes", "άδειο": "empty" };
  for (const [g, e] of Object.entries(map)) await page.getByLabel(`Meaning of ${g}`).selectOption(e);
  await page.getByRole("button", { name: "Check" }).click();
  await page.getByText("4 of 4 right.").waitFor();
  await page.getByRole("button", { name: "Next" }).click();
  // 6 gap fill (accent missing -> partial credit)
  await page.getByLabel("Your answer (Greek)").fill(wrongGap ? "πουλησε" : "πούλησε");
  await page.getByRole("button", { name: "Check" }).click();
  await page.getByText(wrongGap ? "Almost." : "Correct.").waitFor();
  await page.getByRole("button", { name: "Next" }).click();
  // extra practice (inserted before the writing task)
  for (let i = 0; i < extras; i++) {
    await page.getByText("Extra practice · Grammar").waitFor();
    await page.getByRole("button", { name: /Δεν ξέρω/ }).click();
    await page.getByText("Here is the answer.").waitFor();
    await page.getByRole("button", { name: "Next" }).click();
  }
  // 7 writing
  if (noWriting) return;
  if (beforeWriting) await beforeWriting();
  await page.getByLabel(/Your answer in Greek/).fill("Ναι, γιατί μου αρέσει πολύ το ψωμί.");
  await page.getByRole("button", { name: "Save answer" }).click();
}

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
await ctx.addInitScript(FAKE_TTS);
const page = await ctx.newPage();
const consoleErrors = [];
page.on("console", (m) => m.type() === "error" && consoleErrors.push(m.text()));
page.on("pageerror", (e) => consoleErrors.push(String(e)));
await mockApis(page);
// Pin the date to mid-month: in the last week of a month the app prepares the
// placement test in the background, which would change the call counts below.
await page.clock.install({ time: new Date(2026, 10, 12, 10, 0, 0) });
await page.clock.resume();

try {
  console.log("Home without key");
  await page.goto(BASE);
  await page.getByText("One-time setup").waitFor();
  assert(await page.getByRole("button", { name: /Reading/ }).isDisabled(), "sessions disabled without key");
  await page.screenshot({ path: SHOTS + "01-home-nokey.png", fullPage: true });

  console.log("Save key");
  await page.getByRole("button", { name: "Enter key" }).click();
  await page.getByLabel("API key").fill("sk-ant-test-key");
  await page.getByRole("button", { name: "Test & save" }).click();
  await page.getByText("Key works and is saved on this device.").waitFor();
  assert(calls.models === 1, "key tested via models endpoint");
  const stored = await page.evaluate(() => localStorage.getItem("akou.apikey.v1"));
  assert(stored.includes("sk-ant-test-key"), "key stored (plain, as chosen)");

  console.log("Reading session (graded text bank, generated live)");
  await page.goto(BASE + "#/");
  await page.getByRole("button", { name: "Graded", exact: true }).click();
  await page.getByRole("button", { name: /^Reading/ }).click();
  await page.getByRole("heading", { name: "Το αρτοποιείο της Μαρίας" }).waitFor();
  assert(calls.textbank === 1 && calls.lesson === 1 && calls.news === 0, `text-bank lesson made in one fetch+write request (${JSON.stringify(calls)})`);
  await page.getByRole("button", { name: "Show word help" }).click();
  await page.screenshot({ path: SHOTS + "02-reading.png", fullPage: true });

  console.log("Tap-to-translate");
  await page.waitForFunction(() => {
    const s = JSON.parse(localStorage.getItem("akou.glosses.v1") || "{}");
    return Object.values(s).some((r) => r.complete && r.entries.some((e) => e.form === "αρτοποιείο"));
  });
  await page.getByRole("button", { name: "αρτοποιείο", exact: true }).first().click();
  await page.getByRole("dialog").getByText("EN:αρτοποιείο").waitFor();
  assert(calls.lookup === 0, "prepared gloss shown without a lookup");
  await page.getByRole("button", { name: "λιμάνι", exact: true }).first().click();
  await page.getByRole("dialog").getByText("LOOKUP:λιμάνι").waitFor();
  assert(calls.lookup === 1, "missing word looked up on demand");
  await page.screenshot({ path: SHOTS + "02b-word.png" });
  await page.getByRole("button", { name: "λιμάνι", exact: true }).first().click(); // tap again: closes, then reopen from cache
  await page.getByRole("button", { name: "λιμάνι", exact: true }).first().click();
  await page.getByRole("dialog").getByText("LOOKUP:λιμάνι").waitFor();
  assert(calls.lookup === 1, "looked-up word remembered");
  await page.getByRole("button", { name: "Close" }).click();
  await page.getByRole("button", { name: /Go to the questions/ }).click();
  await page.screenshot({ path: SHOTS + "03-task.png", fullPage: true });
  await answerTasks(page, { wrongGap: true, dontKnow: true });
  await page.getByText("Score", { exact: true }).waitFor();
  assert(calls.grading === 1, "written answer sent for grading");
  const scoreText = await page.locator(".level-big").textContent();
  // 1 + 0 + 1 + 1 + 1 + 0.75 + 0.8 = 5.55 / 7 = 79%
  assert(scoreText === "79%", `score is 79% (got ${scoreText})`);
  await page.getByText("Corrected:").waitFor();
  await page.getByText("You: Δεν ξέρω").waitFor();
  await page.getByText("Level shown by this answer: B1").waitFor();
  await page.getByText(/Your written answer shows about B1/).waitFor();
  await page.getByText("Practise the aorist").waitFor();
  await page.screenshot({ path: SHOTS + "04-results.png", fullPage: true });

  console.log("Listening session (news source, generated live)");
  await page.getByRole("button", { name: "Done" }).click();
  await page.getByRole("button", { name: "News", exact: true }).click();
  await page.getByRole("button", { name: /^Listening/ }).click();
  await page.getByRole("heading", { name: "Ταξίδι στο νησί" }).waitFor();
  assert(calls.news === 1, "news searched and fetched");
  const goBtn = page.getByRole("button", { name: /Go to the questions/ });
  assert(await goBtn.isDisabled(), "questions locked until the audio was played");
  await page.getByRole("button", { name: "Play" }).click();
  await page.waitForFunction(() => window.speechSynthesis.spoken.length >= 4);
  await page.getByRole("button", { name: "Play" }).waitFor(); // finished -> back to Play
  const spoken = await page.evaluate(() => window.speechSynthesis.spoken);
  assert(spoken[0] === "Γεια σου Ελένη!" && spoken.length === 5, `spoken sentence by sentence (${spoken.length} sentences)`);
  await page.screenshot({ path: SHOTS + "05-listening.png", fullPage: true });
  assert((await page.getByRole("slider").count()) === 0, "no slider on the first listen");
  await goBtn.click();
  await page.getByRole("button", { name: "Listen again" }).click();
  const slider = page.getByRole("slider", { name: "Go to a passage" });
  await slider.fill("3");
  assert((await slider.getAttribute("aria-valuetext")) === "Sentence 4 of 5", "slider jumps to a sentence while answering");
  await page.evaluate(() => (window.speechSynthesis.spoken.length = 0));
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await page.waitForFunction(() => window.speechSynthesis.spoken.length === 2);
  await page.getByRole("button", { name: "Play", exact: true }).waitFor();
  const again = await page.evaluate(() => window.speechSynthesis.spoken);
  assert(again[0] === "Τότε πάμε την Κυριακή.", `plays on from the chosen sentence (${again.join(" / ")})`);
  const track = await slider.boundingBox();
  await page.mouse.move(track.x + 8, track.y + track.height / 2);
  await page.mouse.down();
  await page.mouse.move(track.x + track.width / 2, track.y + track.height / 2, { steps: 5 });
  assert((await slider.getAttribute("aria-valuetext")) === "Sentence 3 of 5", "label follows the finger while dragging");
  await page.mouse.up();
  assert((await slider.getAttribute("aria-valuetext")) === "Sentence 3 of 5", "stays there after releasing");
  await page.screenshot({ path: SHOTS + "05b-listen-again.png", fullPage: true });
  await answerTasks(page);
  await page.getByText("Score", { exact: true }).waitFor();
  await page.getByText("Adapted and simplified by AI from ΕΡΤ").waitFor();

  console.log("News via pasted URL");
  await page.getByRole("button", { name: "Done" }).click();
  await page.getByText("Use a specific Greek article").click();
  await page.getByLabel("Article URL").fill("https://www.ertnews.gr/eidiseis/test");
  await page.getByRole("button", { name: "Read it" }).click();
  await page.getByRole("heading", { name: "Το αρτοποιείο της Μαρίας" }).waitFor();
  assert(calls.news === 2, "news fetch call made for the pasted link");
  page.once("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "Leave session" }).click();

  console.log("Progress screen");
  await page.goto(BASE + "#/stats");
  await page.getByRole("heading", { name: "Estimated CEFR level" }).waitFor();
  assert((await page.locator(".chart circle").count()) === 4, "chart shows one point per session per skill (2 sessions × reading/listening + writing)");
  await page.getByText("Words you looked up (2)").waitFor();
  const writingLine = await page.locator(".card").filter({ hasText: "Estimated CEFR level" }).getByText(/Writing · B1/).count();
  assert(writingLine === 1, "writing estimate shown (B1 after two answers judged B1)");
  assert((await page.locator(".legend").textContent()).includes("Writing"), "chart has a writing series");
  const labelX = await page.$$eval(".chart text", (els) =>
    els.filter((e) => ["Reading", "Listening", "Writing"].includes(e.textContent)).map((e) => e.getAttribute("x")),
  );
  assert(labelX.length === 3 && new Set(labelX).size === 1, `all three lines end at "now" (label x: ${labelX.join(", ")})`);
  const costCard = page.getByRole("region", { name: "API cost" });
  await costCard.getByRole("heading", { name: "Where the API cost goes" }).waitFor();
  const costText = await costCard.textContent();
  for (const label of ["Grading written answers", "Word translations (whole texts)", "Single-word lookups", "News search"]) {
    assert(costText.includes(label), `cost card lists "${label}"`);
  }
  assert(/Total \$\d/.test(costText) && /per exercise done/.test(costText), "cost card shows a total and the cost per exercise");
  const ledgerJobs = await page.evaluate(() => [...new Set(JSON.parse(localStorage.getItem("akou.ledger.v1")).map((e) => e.job))]);
  assert(ledgerJobs.includes("lesson") || ledgerJobs.includes("lesson-bg"), `lesson writing is logged (jobs: ${ledgerJobs.join(", ")})`);
  await costCard.getByRole("button", { name: "All tracked" }).click();
  await page.screenshot({ path: SHOTS + "06-stats.png", fullPage: true });
  const sessions = await page.evaluate(() => JSON.parse(localStorage.getItem("akou.sessions.v1")).length);
  assert(sessions === 2, "two sessions recorded (abandoned one not saved)");

  console.log("Passphrase lock");
  await page.goto(BASE + "#/settings");
  await page.getByRole("button", { name: "Replace key" }).click();
  await page.getByLabel("API key").fill("sk-ant-test-key");
  await page.getByLabel("Protect it with a passphrase").check();
  await page.getByLabel("Passphrase (at least 6").fill("blue olive tree");
  await page.getByLabel("Repeat passphrase").fill("blue olive tree");
  await page.getByRole("button", { name: "Test & save" }).click();
  await page.getByText("Key works and is saved on this device.").waitFor();
  const enc = await page.evaluate(() => localStorage.getItem("akou.apikey.v1"));
  assert(!enc.includes("sk-ant"), "stored key is encrypted");
  await page.reload();
  await page.getByRole("heading", { name: "Unlock your API key" }).waitFor();
  await page.getByLabel("Passphrase").fill("wrong");
  await page.getByRole("button", { name: "Unlock" }).click();
  await page.getByText("Wrong passphrase.").waitFor();
  await page.getByLabel("Passphrase").fill("blue olive tree");
  await page.getByRole("button", { name: "Unlock" }).click();
  await page.getByText("unlocked now").waitFor();
  await page.goto(BASE + "#/");
  assert(!(await page.getByRole("button", { name: /^Reading/ }).isDisabled()), "unlocked: sessions enabled");

  console.log("Backup excludes key");
  await page.goto(BASE + "#/settings");
  const [dl] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Export backup" }).click()]);
  const path = await dl.path();
  const { readFileSync } = await import("node:fs");
  const backup = readFileSync(path, "utf8");
  assert(!backup.includes("sk-ant") && backup.includes('"sessions"'), "backup has sessions and no key");

  console.log("Library: starter lesson is instant (no API call)");
  const lessonCallsBefore = calls.lesson;
  await page.goto(BASE + "#/");
  await page.getByText("14 lessons ready at your level").first().waitFor();
  const t0 = Date.now();
  await page.getByRole("button", { name: /^Reading/ }).click();
  await page.getByRole("heading", { name: "Ο Καραγκιόζης" }).waitFor();
  const instantMs = Date.now() - t0;
  assert(calls.lesson === lessonCallsBefore, "starter lesson used without generating");
  assert(instantMs < 3000, `starter lesson opened in ${instantMs} ms`);
  assert(calls.lesson === lessonCallsBefore, "Wikipedia-based built-in lesson comes first");
  await page.getByText("Wikipedia", { exact: true }).waitFor();
  await page.screenshot({ path: SHOTS + "08-starter.png", fullPage: true });
  page.once("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "Leave session" }).click();

  console.log("Library: background refill at a level with no starters (C1)");
  await page.evaluate(() => {
    localStorage.setItem("akou.progress.v1", JSON.stringify({ reading: { theta: 4.9, n: 5 }, listening: { theta: 4.9, n: 5 } }));
  });
  await page.goto(BASE + "#/");
  await page.reload();
  await page.getByLabel("Passphrase").fill("blue olive tree"); // the key was locked earlier in this test
  await page.getByRole("button", { name: "Unlock" }).click();
  await page.waitForFunction(() => {
    const s = JSON.parse(localStorage.getItem("akou.stock.v1") || "{}");
    return (s.reading || []).length === 3 && (s.listening || []).length === 3;
  }, null, { timeout: 30000 });
  await page.getByText("3 lessons ready at your level").nth(1).waitFor();
  console.log("Restock reminder (no built-in lessons at C1)");
  const note = page.getByRole("region", { name: "Built-in lessons running low" });
  await note.getByText("Left at your level: 0 C1 reading, 0 C1 listening.", { exact: false }).waitFor();
  assert(await note.getByText("docs/LIBRARY.md").isVisible(), "reminder says how to restock");
  await page.screenshot({ path: SHOTS + "09b-restock-note.png", fullPage: true });
  await note.getByRole("button", { name: "Remind me in a week" }).click();
  assert((await note.count()) === 0, "reminder snoozed");
  await page.reload();
  await page.getByLabel("Passphrase").fill("blue olive tree");
  await page.getByRole("button", { name: "Unlock" }).click();
  await page.getByText("3 lessons ready at your level").nth(1).waitFor();
  assert((await note.count()) === 0, "snooze survives a reload");
  await page.screenshot({ path: SHOTS + "09-refilled.png", fullPage: true });
  assert(calls.lesson === lessonCallsBefore + 6, `refill generated 3 + 3 lessons (${calls.lesson - lessonCallsBefore})`);
  const kinds = await page.evaluate(() => {
    const s = JSON.parse(localStorage.getItem("akou.stock.v1"));
    return [...s.reading, ...s.listening].map((i) => i.lesson.source.kind);
  });
  assert(!kinds.includes("news"), `background lessons use open/graded sources only (${kinds.join(", ")})`);
  const levels = await page.evaluate(() => {
    const s = JSON.parse(localStorage.getItem("akou.stock.v1"));
    return [...s.reading, ...s.listening].map((i) => i.lesson.level);
  });
  assert(levels.every((l) => l === "C1"), "generated lessons carry the requested level (C1)");
  await page.waitForTimeout(500);
  assert(calls.lesson === lessonCallsBefore + 6, "refill stops at 3 per mode");

  console.log("Library: refilled lesson is used instantly");
  await page.getByRole("button", { name: /^Listening/ }).click();
  await page.getByRole("heading", { name: "Ταξίδι στο νησί" }).waitFor();
  assert(calls.lesson === lessonCallsBefore + 6, "no generation when a stocked lesson exists");
  page.once("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "Leave session" }).click();

  console.log("Set my level by hand (A2 beginning)");
  await page.goto(BASE + "#/settings");
  await page.getByLabel("Set my current level").selectOption({ label: "A2 (beginning)" });
  await page.getByRole("button", { name: "Set my level" }).click();
  await page.getByText("Level set to A2 (beginning).").waitFor();
  await page.goto(BASE + "#/");
  assert((await page.locator(".mode-btn .pill").allTextContents()).every((t) => t === "A2"), "next texts are A2");
  assert((await page.getByRole("region", { name: "Built-in lessons running low" }).count()) === 0, "no restock reminder at A2 (22+ built-in lessons per mode)");
  const callsBeforeA2 = calls.lesson;
  await page.getByRole("button", { name: /^Reading/ }).click();
  await page.getByRole("heading", { name: "Η ελιά" }).waitFor();
  assert(calls.lesson === callsBeforeA2, "A2 Wikipedia-based lesson opened instantly");
  page.once("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "Leave session" }).click();

  console.log("Longer written answer (every 3rd exercise, once per sitting)");
  await page.goto(BASE + "#/settings");
  await page.getByLabel(/Longer written answer/).selectOption({ label: "Every 3rd exercise" });
  await page.goto(BASE + "#/");
  await page.getByRole("button", { name: "Graded", exact: true }).click();
  await page.getByRole("button", { name: /^Reading/ }).click();
  await page.getByRole("heading", { name: "Το αρτοποιείο της Μαρίας" }).waitFor();
  await page.getByRole("button", { name: /Go to the questions/ }).click();
  // Answer up to the writing task, then check it asks for a longer answer at A2 length.
  const sessionsBeforeLong = await page.evaluate(() => JSON.parse(localStorage.getItem("akou.sessions.v1")).length);
  await answerTasks(page, { beforeWriting: async () => {
    await page.getByText("Longer answer", { exact: true }).waitFor();
    await page.getByText(/40–70 λέξεις/).waitFor();
    await page.getByText("40 words to go").waitFor();
    await page.getByLabel(/Your answer in Greek/).fill("Ναι, γιατί μου αρέσει πολύ το ψωμί.");
    await page.getByText("33 words to go").waitFor();
  } });
  await page.getByText("Score", { exact: true }).waitFor();
  assert(lastGradingPrompt.includes("<length_target>40–70 words (longer writing task"), "grader told it was a longer task (40–70 words)");
  const rec = await page.evaluate(() => JSON.parse(localStorage.getItem("akou.sessions.v1")).at(-1));
  assert(rec.longWriting === true && sessionsBeforeLong === 2, "session recorded as longer writing task");
  // Next exercise in the same sitting: back to a short task.
  await page.getByRole("button", { name: "Done" }).click();
  await page.getByRole("button", { name: "Graded", exact: true }).click();
  await page.getByRole("button", { name: /^Listening/ }).click();
  await page.getByRole("heading", { name: "Ταξίδι στο νησί" }).waitFor();
  await page.getByRole("button", { name: "Play" }).click();
  await page.getByRole("button", { name: /Go to the questions/ }).click();
  await answerTasks(page, { beforeWriting: async () => {
    assert((await page.getByText("Longer answer", { exact: true }).count()) === 0, "no second longer task in the same sitting");
  } });
  await page.getByText("Score", { exact: true }).waitFor();
  assert(lastGradingPrompt.includes("<length_target>15–30 words (a guide only)"), "short task graded with its normal word guide (15–30)");


  console.log("Extra practice for a weak area (grammar)");
  await page.evaluate(() => {
    // Add older history in which grammar answers were wrong (4 × 0%).
    const s = JSON.parse(localStorage.getItem("akou.sessions.v1"));
    const old = new Date(Date.now() - 3 * 86400e3).toISOString();
    for (let i = 0; i < 4; i++) {
      s.unshift({ ...s[0], id: `old${i}`, lessonId: `old${i}`, date: old, longWriting: false,
        taskResults: [{ taskId: "t6", type: "gap_fill", skill: "grammar", score: 0, userAnswer: "x" }] });
    }
    localStorage.setItem("akou.sessions.v1", JSON.stringify(s));
  });
  await page.goto(BASE + "#/settings");
  await page.getByLabel(/Longer written answer/).selectOption({ label: "Never" });
  await page.goto(BASE + "#/");
  await page.reload();
  await page.getByLabel("Passphrase").fill("blue olive tree"); // key is passphrase-protected in this test
  await page.getByRole("button", { name: "Unlock" }).click();
  await page.getByText(/Grammar \(\d+% recently\)/).waitFor();
  await page.screenshot({ path: SHOTS + "10-extra-home.png", fullPage: true });
  await page.getByRole("button", { name: "Graded", exact: true }).click();
  await page.getByRole("button", { name: /^Reading/ }).click();
  await page.getByRole("heading", { name: "Το αρτοποιείο της Μαρίας" }).waitFor();
  await page.getByRole("button", { name: /Go to the questions \(9\)/ }).waitFor();
  assert(calls.extras >= 1, "extra practice generated for the weak area");
  await page.getByRole("button", { name: /Go to the questions/ }).click();
  await answerTasks(page, { extras: 2 });
  await page.getByText("Score", { exact: true }).waitFor();
  const score = await page.locator(".level-big").textContent();
  // 7 normal tasks: 1+0+1+1+1+1+0.8 = 5.8/7 = 83%; the two extras (Δεν ξέρω) don't count.
  assert(score === "83%", `extras don't lower the score (got ${score})`);
  await page.getByText("Grammar · extra practice").first().waitFor();
  await page.getByText(/Extra practice \(not in the score\): 0 of 2 right/).waitFor();
  const extraResults = await page.evaluate(() => JSON.parse(localStorage.getItem("akou.sessions.v1")).at(-1).taskResults.filter((r) => r.extra).length);
  assert(extraResults === 2, "extras recorded (for accuracy stats) and marked as extra");

  console.log("Real-life listening (original recording, no effect on the level)");
  await page.goto(BASE + "#/");
  const real = page.getByRole("region", { name: "Real-life listening" });
  const firstTitle = await real.locator("strong").innerText();
  await real.getByRole("button", { name: "Suggest another" }).click();
  assert((await real.locator("strong").innerText()) !== firstTitle, "another recording can be suggested");
  await page.screenshot({ path: SHOTS + "13-real-life-home.png", fullPage: true });
  const progressBefore = await page.evaluate(() => localStorage.getItem("akou.progress.v1"));
  failFormat = 1; // the first reply is unusable; the app must ask again by itself
  await real.getByRole("button", { name: "Listen" }).click();
  await page.getByText(/^Original recording · 0:01$/).waitFor();
  await page.getByText("The questions are being written.").waitFor();
  await page.getByRole("button", { name: "Play" }).click();
  await page.locator("audio").evaluate((a) => (a.dataset.same = "1"));
  assert(await page.getByRole("button", { name: /Go to the questions/ }).isDisabled(), "listening works while the questions are written");
  await page.screenshot({ path: SHOTS + "14-real-life.png", fullPage: true });
  await page.getByRole("button", { name: "Show key words" }).waitFor();
  assert(calls.badFormat === 1, "a reply in the wrong format is requested again");
  assert((await page.locator("audio").getAttribute("data-same")) === "1", "the player keeps going when the questions arrive");
  await page.getByRole("button", { name: /Go to the questions/ }).click();
  await page.getByRole("button", { name: "Listen again" }).click();
  const recSlider = page.getByRole("slider", { name: "Go to a passage" });
  await page.waitForFunction(() => !document.querySelector('input[type="range"]').disabled);
  await recSlider.fill("0.6");
  await page.waitForFunction(() => Math.abs(document.querySelector("audio").currentTime - 0.6) < 0.05);
  assert(await page.evaluate(() => document.querySelector("audio").paused), "slider moves the recording to the chosen second (and stays paused)");
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await page.waitForFunction(() => document.querySelector("audio").currentTime > 0.65 || document.querySelector("audio").currentTime === 0);
  await answerTasks(page);
  await page.getByText("Real-life listening doesn't change your level.").waitFor();
  assert((await page.evaluate(() => localStorage.getItem("akou.progress.v1"))) === progressBefore, "level estimates unchanged");
  assert(await page.evaluate(() => JSON.parse(localStorage.getItem("akou.sessions.v1")).at(-1).noLevel === true), "session recorded, marked as not counting for the level");
  await page.getByRole("button", { name: "Done" }).click();

  console.log("Placement test (adaptive, reading + writing, listening)");
  await page.goto(BASE + "#/stats");
  const realCard = page.getByRole("region", { name: "Real-life listening" });
  await realCard.getByText(/on your first recording/).waitFor();
  assert((await realCard.locator("li").count()) === 1, "progress screen shows the real-life listening score on its own");
  await realCard.screenshot({ path: SHOTS + "15-real-life-progress.png" });
  await page.getByRole("button", { name: /this month's placement test/ }).click();
  await page.getByRole("heading", { name: "Placement test" }).waitFor();
  const lessonsBeforePlacement = calls.lesson;
  // Reading part: text 1 at the current level, 6 questions (no writing yet).
  await page.getByRole("button", { name: "Start reading part" }).click();
  await page.getByRole("heading", { name: "Το αρτοποιείο της Μαρίας" }).waitFor();
  assert((await page.getByText("Tap any word").count()) === 0, "no word help in the placement test");
  await page.getByText("text 1 of 2").waitFor();
  await page.getByRole("button", { name: /Go to the questions/ }).click();
  await answerTasks(page, { noWriting: true }); // 5 of 6 right (83%) → next text one level up
  // Text 2 (one level higher), then the longer writing task.
  await page.getByText("text 2 of 2").waitFor();
  await page.getByRole("button", { name: /Go to the questions/ }).click();
  await answerTasks(page, { beforeWriting: async () => {
    await page.getByText("Longer answer", { exact: true }).waitFor();
  } });
  await page.getByRole("heading", { name: "Placement test" }).waitFor();
  const pm = await page.evaluate(() => Object.values(JSON.parse(localStorage.getItem("akou.placement.v1")))[0]);
  const st = pm.results.reading.stages;
  const order = ["A1", "A2", "B1", "B2", "C1"];
  assert(st.length === 2 && order.indexOf(st[1].level) === order.indexOf(st[0].level) + 1, `second reading text one level up (${st[0].level} → ${st[1].level})`);
  assert(pm.results.reading.writing?.level === "B1", "longer writing task graded (B1)");
  assert(calls.lesson >= lessonsBeforePlacement + 3, "first text and both possible second texts prepared");
  // Listening part.
  const recordingsBefore = calls.recording;
  await page.getByRole("button", { name: "Start listening part" }).click();
  await page.getByRole("heading", { name: "Ταξίδι στο νησί" }).waitFor();
  assert((await page.locator("audio").count()) === 0 && calls.recording === recordingsBefore, "placement listening uses comparable texts, not original recordings");
  await page.getByRole("button", { name: "Play" }).click();
  await page.getByRole("button", { name: /Go to the questions/ }).click();
  await answerTasks(page, { noWriting: true });
  await page.getByText("text 2 of 2").waitFor();
  await page.getByRole("button", { name: "Play" }).click();
  await page.getByRole("button", { name: /Go to the questions/ }).click();
  await answerTasks(page, { noWriting: true });
  // Result: compare and apply.
  await page.getByRole("heading", { name: "Result" }).waitFor();
  await page.screenshot({ path: SHOTS + "11-placement-result.png", fullPage: true });
  const before = await page.evaluate(() => {
    const p = JSON.parse(localStorage.getItem("akou.progress.v1"));
    return { r: p.reading.theta, l: p.listening.theta, w: p.writing.theta };
  });
  const shown = await page.locator("table.data").innerText();
  await page.getByRole("button", { name: "Apply new levels" }).click();
  await page.getByText("Applied as your new levels.").waitFor();
  assert((await page.locator("table.data").innerText()) === shown, "the applied result stays as it was shown");
  const applied = await page.evaluate(() => {
    const m = Object.values(JSON.parse(localStorage.getItem("akou.placement.v1")))[0];
    const p = JSON.parse(localStorage.getItem("akou.progress.v1"));
    return { r: [m.results.reading.theta, p.reading.theta], l: [m.results.listening.theta, p.listening.theta], w: p.writing.theta };
  });
  const near = (from, test, to) => Math.abs(to - from) <= 0.5 + 0.0051 && Math.abs(to - (from + Math.max(-0.5, Math.min(0.5, (test - from) / 2)))) < 0.011;
  assert(near(before.r, applied.r[0], applied.r[1]) && near(before.l, applied.l[0], applied.l[1]), `levels corrected half way, at most half a level (reading ${before.r} → test ${applied.r[0]} → ${applied.r[1]}, listening ${before.l} → test ${applied.l[0]} → ${applied.l[1]})`);
  assert(near(before.w, 3.5, applied.w), `writing blended too (${before.w.toFixed(2)} → ${applied.w})`);
  const lowNote = page.getByRole("region", { name: "Built-in lessons running low" });
  assert((await lowNote.count()) === 0, "no restock reminder after placement while there are enough built-in lessons");
  // Use up 8 B1 reading lessons: the result page should now point out that B1 reading is running low.
  await page.evaluate(() => {
    const s = JSON.parse(localStorage.getItem("akou.sessions.v1"));
    const r = s.filter((x) => x.mode === "reading").at(-1);
    for (let i = 1; i <= 8; i++) s.push({ ...r, id: `fake-${i}`, lessonId: `lib-reading-B1-0${i}`, level: "B1" });
    localStorage.setItem("akou.sessions.v1", JSON.stringify(s));
    const p = JSON.parse(localStorage.getItem("akou.progress.v1"));
    localStorage.setItem("akou.progress.v1", JSON.stringify({ ...p, reading: { ...p.reading, theta: 3.3 }, listening: { ...p.listening, theta: 3.3 } }));
  });
  await page.reload();
  await page.getByLabel("Passphrase").fill("blue olive tree");
  await page.getByRole("button", { name: "Unlock" }).click();
  await page.goto(BASE + "#/placement");
  await page.getByText("Applied as your new levels.").waitFor();
  await lowNote.getByText("Left at your level: 6 B1 reading, 13 B1 listening.", { exact: false }).waitFor();
  assert((await lowNote.getByRole("button", { name: "Remind me in a week" }).count()) === 0, "restock reminder on the placement result (not snoozable there)");
  await page.screenshot({ path: SHOTS + "11b-placement-restock.png", fullPage: true });
  await page.goto(BASE + "#/stats");
  await page.getByText(/· applied/).waitFor();

  console.log("Dark mode render");
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto(BASE + "#/stats");
  await page.getByRole("heading", { name: "Estimated CEFR level" }).waitFor();
  await page.screenshot({ path: SHOTS + "07-stats-dark.png", fullPage: true });

  const relevant = consoleErrors.filter((e) => !/favicon/i.test(e));
  assert(relevant.length === 0, `no console errors / CSP violations${relevant.length ? ": " + relevant.join(" | ") : ""}`);
  console.log("\nALL CHECKS PASSED", calls);
} catch (e) {
  await page.screenshot({ path: SHOTS + "failure.png", fullPage: true }).catch(() => {});
  console.error(e);
  console.error("console errors:", consoleErrors);
  process.exitCode = 1;
} finally {
  await browser.close();
}
