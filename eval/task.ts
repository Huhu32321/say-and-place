/**
 * Eval task (eval/RUBRIC.md). One case = one session of five commands with the user's clicks.
 * The gold operations of each step (symbolic, written with the cases) are executed by src/ops.ts to
 * get the expected scene after every step. The model's reply is executed the same way and the two
 * scenes are compared (src/ops.ts compare: counts, positions within 0.6 m, facing within 30°, scale).
 *
 * Two passes per session:
 *   step  each command starts from the expected scene before it (errors do not carry over)
 *   chain the session runs on the model's own results, like a real user session
 *
 * Metrics (per session):
 *   step_ok     share of the 5 steps whose resulting scene matches
 *   count_ok, pos_ok, rot_ok   the parts of that check
 *   exec_error  share of steps whose operations could not be executed (unknown id, missing place, ...)
 *   chain_ok    1 if all 5 steps match when the session runs on its own results
 */
import type { Ask, Case, Condition, EvalOutcome } from "../core/eval/run.ts";
import type { ProviderId } from "../core/llm/types.ts";
import { commandRequest, type Mode } from "../src/llm.ts";
import { compare, emptyState, execute, ExecError, type Reply, type State, type SymbolicOp, type View } from "../src/ops.ts";
import { afterCommand, applyClick, type Click } from "../src/session.ts";

interface Step { click?: Click; command: string; gold: SymbolicOp[] }
interface Session extends Case { view: View; steps: Step[] }

export async function evaluate(raw: Case, cond: Condition, ask: Ask): Promise<EvalOutcome> {
  const c = raw as Session;
  const mode = cond.mode as Mode;
  const who = { provider: cond.provider as ProviderId, model: cond.model };

  // expected scenes
  const gold: { before: State; after: State }[] = [];
  let g = emptyState();
  for (const st of c.steps) {
    const before = st.click ? applyClick(g, st.click) : g;
    const after = afterCommand(execute(before, c.view, st.gold, "symbolic"));
    gold.push({ before, after });
    g = after;
  }

  const runStep = async (before: State, i: number, previous: string[]) => {
    const r = await ask({ ...commandRequest(c.steps[i].command, before, c.view, mode, previous), ...who });
    if (r.error || !r.json) return { state: before, error: r.error?.code ?? "no reply", reply: null as Reply | null };
    const reply = r.json as Reply;
    try {
      return { state: afterCommand(execute(before, c.view, reply.ops, mode)), error: null, reply };
    } catch (e) {
      if (e instanceof ExecError) return { state: before, error: `exec: ${e.message}`, reply };
      throw e;
    }
  };

  // pass 1: every step from the expected scene
  const steps: { ok: boolean; count: boolean; pos: boolean; rot: boolean; exec: boolean; why: string; ops: unknown }[] = [];
  const cmds: string[] = [];
  for (let i = 0; i < c.steps.length; i++) {
    const out = await runStep(gold[i].before, i, [...cmds]);
    const cmp = compare(out.state, gold[i].after);
    steps.push({ ok: cmp.ok && !out.error, count: cmp.count_ok, pos: cmp.pos_ok, rot: cmp.rot_ok, exec: !!out.error?.startsWith("exec"), why: out.error ?? cmp.why, ops: out.reply?.ops ?? null });
    cmds.push(c.steps[i].command);
  }

  // pass 2: the session on its own results
  let s = emptyState();
  const chain: boolean[] = [];
  const chainCmds: string[] = [];
  for (let i = 0; i < c.steps.length; i++) {
    if (c.steps[i].click) s = applyClick(s, c.steps[i].click!);
    const out = await runStep(s, i, [...chainCmds]);
    s = out.state;
    chain.push(!out.error && compare(s, gold[i].after).ok);
    chainCmds.push(c.steps[i].command);
  }

  const mean = (xs: boolean[]) => xs.filter(Boolean).length / xs.length;
  return {
    scores: {
      step_ok: mean(steps.map((x) => x.ok)),
      count_ok: mean(steps.map((x) => x.count)),
      pos_ok: mean(steps.map((x) => x.pos)),
      rot_ok: mean(steps.map((x) => x.rot)),
      exec_error: mean(steps.map((x) => x.exec)),
      chain_ok: chain.every(Boolean) ? 1 : 0,
    },
    answer: steps.map((x, i) => `${i + 1}:${x.ok ? "ok" : x.why}`).join(" | "),
    extra: { steps: steps.map((x) => ({ ok: x.ok, why: x.why, ops: x.ops })), chain },
  };
}
