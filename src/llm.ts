/**
 * What the model gets for one command. Shared by the page and the evaluation, so the two conditions
 * compared in the evaluation are exactly what the page can send.
 *
 *   symbolic  the scene as a list of objects (no coordinates); the model answers with references
 *             ("pointer", "last", "o2", relation "left", facing "arch") that src/ops.ts resolves
 *   coords    the same scene with coordinates, the user's position and view direction; the model
 *             answers with positions and angles it computes itself
 */
import type { ChatOptions } from "../core/llm/chat.ts";
import { ASSETS, ASSET_BY_ID } from "./assets.ts";
import { CoordReply, LANDMARKS, SymbolicReply, type State, type View } from "./ops.ts";

export type Mode = "symbolic" | "coords";

const r2 = (n: number) => Math.round(n * 100) / 100;

function assetList() {
  return ASSETS.map((a) => `- ${a.id}: ${a.keywords} (about ${a.footprint[0]} × ${a.footprint[1]} m)`).join("\n");
}

export function systemPrompt(mode: Mode): string {
  const common = [
    "You help a user furnish an outdoor space inside a 3D reconstruction of a small park with a stone arch. The user points at the ground or at objects and says what to do.",
    "Turn each command into a list of edit operations. Use only these assets:",
    assetList(),
    "",
    "References: 'here' / 'there' means the point the user last clicked on the ground (pointer), unless they last clicked an object. 'it' / 'this' / 'that' means the object the user last clicked (selected) if they clicked an object after the previous command, otherwise the objects the previous command created or changed (last). Object ids look like o1, o2, ...",
    "Directions (left, right, in front of, behind) are as the user sees the scene; 'in front of' means between the object and the user.",
    "If the command is impossible or unclear, return no operations and ask in reply.",
  ];
  if (mode === "symbolic") {
    common.push(
      "",
      "Do not compute coordinates. Describe places and directions with references and the code will place things:",
      '- place.ref: "pointer", "selected", "last", "arch", or an object id; place.relation: at | left | right | front | behind | near; optional place.distance in metres.',
      '- facing: "arch", "user", "pointer", "away_from_arch", or an object id. New objects face the user unless the command says otherwise.',
      '- count + arrange ("row" side by side across the user\'s view, "around" in a circle around place, facing its centre) for several objects; spacing in metres.',
      '- duplicate without a place puts the copies in a row to the right of the original.',
      '- target for move / rotate / scale / delete / duplicate: "selected", "last", "all", an asset id (every object of that kind), or an object id.',
      "- rotate by degrees: positive = counter-clockwise seen from above. scale: factor.",
    );
  } else {
    common.push(
      "",
      "You compute all positions and angles yourself. The ground is the x-z plane, in metres; y is up and not used.",
      "Yaw (rotation) is in degrees, counter-clockwise seen from above: at 0 an object's front faces +z, at r it faces (sin r, cos r). To face a point P from position A use atan2(P.x - A.x, P.z - A.z) in degrees.",
      "The user's right on the ground is (-fwd.z, fwd.x); in front of an object (towards the user) is -fwd.",
      "For each op give positions [[x, z], ...] (one per resulting object; for move one per target) and rotation (absolute yaw) where it matters.",
      "Conventions (the same ones the app uses elsewhere): new objects face the user unless the command says otherwise.",
      "- left / right of an object: 0.5 m between the two objects' edges, along the user's right vector. In front of / behind: 1.5 m from the object's centre along -fwd / +fwd. Next to / near: to the user's right with 0.8 m between edges.",
      "- several objects in a row: side by side along the user's right vector, centre-to-centre = width + 0.4 m, centred on the place. Around something: on a circle of radius 2 m, each facing the centre.",
      "- copies of an object (\"two more\") go in a row to its right, keeping its rotation, centre-to-centre = width + 0.4 m.",
      "- a moved object keeps its rotation unless the command says otherwise.",
      '- target for move / rotate / scale / delete / duplicate: "selected", "last", "all", an asset id (every object of that kind), or an object id.',
    );
  }
  return common.join("\n");
}

export function sceneText(s: State, v: View, mode: Mode): string {
  const lines: string[] = [];
  if (mode === "coords") {
    lines.push(`User stands at (${r2(v.pos[0])}, ${r2(v.pos[1])}) looking along fwd = (${r2(v.fwd[0])}, ${r2(v.fwd[1])}).`);
    lines.push(`Landmarks: ${Object.entries(LANDMARKS).map(([k, p]) => `${k} at (${p[0]}, ${p[1]})`).join(", ")}.`);
  } else lines.push("Landmarks: arch (the stone arch in the middle of the park).");
  lines.push(
    s.objects.length
      ? "Objects:\n" + s.objects.map((o) => `- ${o.id}: ${ASSET_BY_ID.get(o.asset)!.name}` + (mode === "coords" ? ` at (${r2(o.x)}, ${r2(o.z)}), yaw ${Math.round(o.rot)}°` : "") + (o.scale !== 1 ? `, scale ${r2(o.scale)}` : "")).join("\n")
      : "Objects: none yet.",
  );
  lines.push(`Pointer (last clicked ground point): ${s.pointer ? (mode === "coords" ? `(${r2(s.pointer[0])}, ${r2(s.pointer[1])})` : "set") : "none"}.`);
  lines.push(`Selected (last clicked object): ${s.selected ?? "none"}.`);
  lines.push(`The user's most recent click was ${s.focus === "selected" ? "on an object" : s.focus === "pointer" ? "on the ground" : "none yet"} (after the previous command: ${s.focus ? "yes" : "no"}).`);
  lines.push(`Last (changed by the previous command): ${s.last.length ? s.last.join(", ") : "none"}.`);
  return lines.join("\n");
}

export function commandRequest(command: string, s: State, v: View, mode: Mode, previous: string[] = []): ChatOptions<typeof SymbolicReply | typeof CoordReply> {
  const prev = previous.length ? `Previous commands: ${previous.slice(-3).map((c) => `"${c}"`).join(", ")}\n\n` : "";
  return {
    system: systemPrompt(mode),
    messages: [{ role: "user", content: `${prev}${sceneText(s, v, mode)}\n\nCommand: "${command}"\n\nReply with JSON: {"reply": "...", "ops": [...]}.` }],
    jsonSchema: mode === "symbolic" ? SymbolicReply : CoordReply,
    maxTokens: 700,
  };
}
