/**
 * Record the demo session (src/tour.ts) with the real model so the online page can replay it.
 * Builds exactly the requests the page sends (same state, same previous commands), so the replay
 * transport finds them by hash.
 *
 *   npx tsx tools/record-tour.ts     -> public/recordings/*.jsonl + index.json
 */
import "dotenv/config";
import { rmSync } from "node:fs";
import { chat } from "../core/llm/chat.ts";
import { directTransport, Recorder } from "../core/replay/node.ts";
import { commandRequest } from "../src/llm.ts";
import { emptyState, execute, type Reply } from "../src/ops.ts";
import { afterCommand, applyClick } from "../src/session.ts";
import { TOUR, TOUR_VIEW } from "../src/tour.ts";

rmSync("public/recordings", { recursive: true, force: true });
const t = directTransport({ recorder: new Recorder("public/recordings") });
let s = emptyState();
const prev: string[] = [];
for (const step of TOUR) {
  if (step.click) s = applyClick(s, step.click);
  const r = await chat(t, commandRequest(step.command, s, TOUR_VIEW, "symbolic", [...prev]));
  if (r.error || !r.json) throw new Error(`${step.command}: ${r.error?.message}`);
  const reply = r.json as Reply;
  s = afterCommand(execute(s, TOUR_VIEW, reply.ops, "symbolic"));
  prev.push(step.command);
  console.log(`"${step.command}" -> ${reply.reply}\n   ${JSON.stringify(reply.ops)}\n   objects: ${s.objects.map((o) => `${o.id}:${o.asset}(${o.x.toFixed(1)},${o.z.toFixed(1)} ${Math.round(o.rot)}°)`).join(" ")}`);
}
