/** Applying a user click to the state, shared by the page and the evaluation. */
import type { State } from "./ops.ts";

export type Click = { ground: [number, number] } | { object: string };

export function applyClick(s: State, c: Click): State {
  const n: State = JSON.parse(JSON.stringify(s));
  if ("ground" in c) {
    n.pointer = c.ground;
    n.focus = "pointer";
  } else {
    n.selected = c.object;
    n.focus = "selected";
  }
  return n;
}

/** After a command: the clicks before it are used up (the pointer and selection stay for later "there" / "that"). */
export const afterCommand = (s: State): State => ({ ...s, focus: null });
