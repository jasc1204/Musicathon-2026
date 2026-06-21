import type { ProblemSpot, TakeScore } from "./scoreTake";
import type { Highlights, PitchTendency, RangeCoverage } from "./feedbackInsights";

// What a vocal coach (or an LLM) needs to write useful feedback about a take.
export interface CoachInput {
  songTitle: string;
  artistName: string;
  overall: number;
  pitch: number;
  stability: number;
  timing: number;
  vibratoPct: number;
  breathGaps: number;
  durationSec: number;
  tendency: PitchTendency | null;
  range: RangeCoverage | null;
  bestLineText: string | null;
  worstLineText: string | null;
  longestStreakSec: number;
  topProblem: ProblemSpot | null;
}

// The coach's voice, in three pieces the UI renders separately.
export interface CoachSummary {
  headline: string; // one-line verdict
  summary: string; // short, friendly paragraph
  drill: string; // the single most useful thing to practice next
}

const clip = (s: string, n = 42): string => (s.length > n ? `${s.slice(0, n).trim()}…` : s);

type Weakness = "pitch" | "stability" | "timing" | "breath" | "none";

function pickWeakness(i: CoachInput): Weakness {
  const breathRate = i.durationSec > 0 ? i.breathGaps / (i.durationSec / 60) : i.breathGaps;
  const ranked: Array<{ k: Weakness; severity: number }> = [
    { k: "pitch", severity: 100 - i.pitch },
    { k: "stability", severity: 100 - i.stability },
    { k: "timing", severity: 100 - i.timing },
    { k: "breath", severity: breathRate > 2 ? 55 : 0 },
  ];
  ranked.sort((a, b) => b.severity - a.severity);
  return ranked[0].severity < 25 ? "none" : ranked[0].k;
}

function buildHeadline(i: CoachInput): string {
  const song = i.songTitle && i.songTitle !== "Unknown Song" ? ` on "${clip(i.songTitle, 30)}"` : "";
  if (i.overall >= 85) return `Fantastic take${song} — you stayed locked in almost the whole way through.`;
  if (i.overall >= 70) return `Solid work${song} — mostly in tune, with just a few spots to tighten up.`;
  if (i.overall >= 50) return `Good effort${song} — the foundation's there, let's clean up the rough patches.`;
  return `Nice start${song} — let's build this one up phrase by phrase.`;
}

function buildSummary(i: CoachInput): string {
  const parts: string[] = [];

  if (i.tendency && i.tendency.direction !== "on") {
    const d = i.tendency.direction;
    const pct = d === "sharp" ? i.tendency.pctSharp : i.tendency.pctFlat;
    parts.push(`You leaned ${d} about ${pct}% of the time, so notes sat a little ${d === "sharp" ? "high" : "low"}.`);
  } else if (i.tendency) {
    parts.push(`Your pitch landed right on the note ${i.tendency.pctOn}% of the time — nice centering.`);
  }

  if (i.longestStreakSec >= 3) {
    parts.push(`Your steadiest stretch held for about ${i.longestStreakSec.toFixed(0)}s without drifting.`);
  }
  if (i.bestLineText) parts.push(`Your strongest line was "${clip(i.bestLineText)}".`);
  if (i.worstLineText) parts.push(`The line that needs the most love is "${clip(i.worstLineText)}".`);

  const breathRate = i.durationSec > 0 ? i.breathGaps / (i.durationSec / 60) : i.breathGaps;
  if (breathRate > 2) parts.push(`You also broke mid-phrase a few times — steadier breath support will help you carry through.`);

  return parts.join(" ") || "Sing a full take with the mic on and I'll break down exactly where to focus.";
}

function buildDrill(i: CoachInput): string {
  const line = i.worstLineText ? ` on "${clip(i.worstLineText)}"` : "";
  switch (pickWeakness(i)) {
    case "pitch":
      return `Hum the melody${line} slowly first, then sing it on "la" before adding words — let your ear find each note.`;
    case "stability":
      return `Hold one comfortable note for a steady 8 seconds without wavering, then bring that control to the held notes${line}.`;
    case "timing":
      return `Sing along with the original once to lock the timing${line}, then try it solo.`;
    case "breath":
      return `Plan your breaths: take a full, low breath right before${line || " each long phrase"} so you don't run out mid-line.`;
    default:
      if (i.tendency?.direction === "sharp")
        return `You ran a touch sharp — aim a hair lower and relax your throat on the high notes.`;
      if (i.tendency?.direction === "flat")
        return `You ran a touch flat — give the high notes more breath support to lift them into place.`;
      return `You're in great shape — try a harder song, or focus on clean, confident note attacks.`;
  }
}

// Assemble the coach input from a scored take + the derived insights.
export function buildCoachInput(args: {
  songTitle: string;
  artistName: string;
  take: TakeScore;
  durationSec: number;
  tendency: PitchTendency | null;
  range: RangeCoverage | null;
  highlights: Highlights | null;
  topProblem: ProblemSpot | null;
}): CoachInput {
  const { take, highlights } = args;
  return {
    songTitle: args.songTitle,
    artistName: args.artistName,
    overall: take.overall_score,
    pitch: take.pitch_score,
    stability: take.stability_score,
    timing: take.timing_score,
    vibratoPct: take.vibrato_pct,
    breathGaps: take.breath_gaps,
    durationSec: args.durationSec,
    tendency: args.tendency,
    range: args.range,
    bestLineText: highlights?.bestLine?.text ?? null,
    worstLineText: highlights?.worstLine?.text ?? null,
    longestStreakSec: highlights?.longestStreakSec ?? 0,
    topProblem: args.topProblem,
  };
}

// Rule-based coach voice — free, instant, always works.
export function localCoachSummary(i: CoachInput): CoachSummary {
  return { headline: buildHeadline(i), summary: buildSummary(i), drill: buildDrill(i) };
}

// ─── Coach voice: Claude writes the words, ElevenLabs reads them aloud ──────────
// Async so the UI never changes. Asks the backend (which holds the Anthropic key —
// never call Anthropic from the browser) to write the coaching text, and falls back
// to the free templated coach on ANY error so the page always renders something.
export async function getCoachSummary(input: CoachInput): Promise<CoachSummary> {
  try {
    const res = await fetch("/api/coach/summary", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    });
    if (res.ok) {
      const data = await res.json();
      // Guard against degenerate output (e.g. a one-char "x" field): require each
      // part to be substantial, else fall back to the templated coach below.
      const ok = (s: unknown) => typeof s === "string" && s.trim().length >= 10;
      if (ok(data?.headline) && ok(data?.summary) && ok(data?.drill)) {
        return { headline: data.headline.trim(), summary: data.summary.trim(), drill: data.drill.trim() };
      }
    }
  } catch {
    /* network/API error — fall back to the built-in coach below */
  }
  return localCoachSummary(input);
}
