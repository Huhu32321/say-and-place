/** Execute every gold step of eval/cases.jsonl and print the resulting objects (sanity check of the cases). */
import { readFileSync } from "node:fs";
import { emptyState, execute, type SymbolicOp } from "../src/ops.ts";
import { afterCommand, applyClick, type Click } from "../src/session.ts";
for (const line of readFileSync("eval/cases.jsonl", "utf8").trim().split("\n")) {
  const c = JSON.parse(line);
  let s = emptyState();
  console.log(`\n${c.id}`);
  for (const st of c.steps as { click?: Click; command: string; gold: SymbolicOp[] }[]) {
    if (st.click) s = applyClick(s, st.click);
    s = afterCommand(execute(s, c.view, st.gold, "symbolic"));
    console.log(`  "${st.command}" -> ${s.objects.map((o) => `${o.id}:${o.asset}(${o.x.toFixed(1)},${o.z.toFixed(1)} ${Math.round(o.rot)}°${o.scale !== 1 ? " x" + o.scale : ""})`).join(" ")}`);
  }
}
