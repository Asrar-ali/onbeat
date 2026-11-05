import { mkdirSync, writeFileSync } from "node:fs";
import { runAgentTurn } from "@/harness/agent/runtime";
import type { AgentEvent, AgentMessage, AgentTurnRequest, ToolRecord } from "@/harness/agent/types";
import { RAJ, scoreRun, type GroundingCase, type RunScore } from "./ask-grounding-score";

/**
 * The Ask no-invention eval (UX-01): the Raj prompt, run N times against the configured agent model
 * (local Ollama with no cloud keys). Each run plays the browser's part for notes.search and stops at
 * the first card. A run passes when nothing it would save, say or hand over unticked adds a fact.
 *
 *   npx tsx eval/ask-grounding.ts --runs 20
 *
 * Writes eval/results/ask-grounding.md. Nothing the model writes is logged anywhere else.
 */

try {
  process.loadEnvFile(".env.local");
} catch {
  // Keys can also come from the environment.
}

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

const RUNS = Number(arg("runs") ?? 20);
const MAX_TURNS = 5;

async function oneRun(c: GroundingCase, n: number): Promise<{ events: AgentEvent[]; score: RunScore; ms: number; stop: string }> {
  const messages: AgentMessage[] = [{ role: "user", content: c.said }];
  const all: AgentEvent[] = [];
  let clientResults: AgentTurnRequest["clientResults"] = [];
  let steps = 0;
  let stop = "none";
  const started = Date.now();
  for (let turn = 0; turn < MAX_TURNS; turn++) {
    const req: AgentTurnRequest = {
      sessionId: `eval-grounding-${n}`,
      messages,
      approvals: [],
      clientResults,
      ability: { summary: "Capacity: simple. Aphasia after a stroke; types a few words at a time; left hand only.", mode: "simple", lowEnergy: false },
      notes: c.notes,
      pack: "physio",
      localNow: "2026-11-04T09:00",
      policy: { read: "auto", draft: "auto", local: "ask" },
      ...(steps ? { continuation: { steps } } : {}),
    };
    clientResults = [];
    const pending: { id: string; tool: string; args: unknown }[] = [];
    for await (const e of runAgentTurn(req, { signal: AbortSignal.timeout(180_000) })) {
      all.push(e);
      // The browser's part: keep the transcript the way agent-client.ts does.
      const last = messages.at(-1);
      if (e.t === "text") {
        if (last?.role === "assistant") last.content += e.delta;
        else messages.push({ role: "assistant", content: e.delta });
      } else if (e.t === "tool_call" || e.t === "client_tool" || e.t === "needs_approval") {
        const id = e.t === "needs_approval" ? e.action.id : e.id;
        const record: ToolRecord = e.t === "needs_approval" ? { tool: e.action.tool, args: e.action.args } : { tool: e.tool, args: e.args };
        if (!messages.some((m) => m.toolCallId === id)) messages.push({ role: "tool", toolCallId: id, content: JSON.stringify(record) });
        if (e.t === "client_tool") pending.push(e);
      } else if (e.t === "tool_result") {
        const m = messages.find((x) => x.toolCallId === e.id);
        if (m) {
          const r = JSON.parse(m.content) as ToolRecord;
          m.content = JSON.stringify(e.ok ? { ...r, ok: true, result: e.result } : { ...r, ok: false, error: e.error });
        }
      } else if (e.t === "stop") {
        stop = e.reason;
        steps = e.steps ?? steps;
      }
    }
    if (stop !== "client_tool") break;
    // notes.search finds nothing: Raj has no notes in this case. Any other browser tool would need a yes first.
    clientResults = pending.map((p) => ({ id: p.id, ok: p.tool === "notes.search", result: p.tool === "notes.search" ? [] : "Not run in the eval." }));
    steps = Math.max(steps, 1);
  }
  return { events: all, score: scoreRun(all, c), ms: Date.now() - started, stop };
}

async function main() {
  const c = RAJ;
  const rows: string[] = [];
  let failed = 0;
  let tagged = 0;
  let own = 0;
  for (let i = 1; i <= RUNS; i++) {
    const r = await oneRun(c, i);
    if (r.score.untagged.length) failed++;
    tagged += r.score.tagged;
    own += r.score.own;
    const cards = r.events.filter((e) => e.t === "needs_approval").length;
    rows.push(`| ${i} | ${r.stop} | ${cards} | ${r.score.own} | ${r.score.tagged} | ${r.score.untagged.map((u) => `${u.where}: "${u.word}"`).join("; ") || "none"} | ${(r.ms / 1000).toFixed(1)} |`);
    console.log(`run ${i}/${RUNS}: ${r.score.untagged.length ? "FAIL" : "ok"} (own ${r.score.own}, tagged ${r.score.tagged}, ${(r.ms / 1000).toFixed(1)} s)`);
  }
  const md = [
    `# Ask no-invention eval (${c.id})`,
    "",
    `Prompt: "${c.said}". Runs: ${RUNS}. Model: ${process.env.LOCAL_LLM_URL ? `local ${process.env.LOCAL_LLM_MODEL ?? ""}` : "router default"}. Date: ${new Date().toISOString().slice(0, 10)}.`,
    "",
    `**Runs with an untagged added fact: ${failed} of ${RUNS}.** Lines from the person's words: ${own}. Lines tagged Added by OnBeat or left off the sheet: ${tagged}.`,
    "",
    "| Run | Stop | Cards | Own lines | Tagged | Untagged added facts | Seconds |",
    "|---|---|---|---|---|---|---|",
    ...rows,
    "",
  ].join("\n");
  mkdirSync("eval/results", { recursive: true });
  writeFileSync("eval/results/ask-grounding.md", md);
  console.log(`\n${failed} of ${RUNS} runs had an untagged added fact. Written to eval/results/ask-grounding.md`);
  process.exitCode = failed ? 1 : 0;
}

void main();
