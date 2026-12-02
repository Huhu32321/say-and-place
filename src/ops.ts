/**
 * Edit operations and their executor. The LLM never moves anything itself: it returns a list of
 * operations, and this code turns them into object positions. Two operation formats are compared
 * in the evaluation:
 *
 *   symbolic  places and directions are references the code resolves:
 *             { op: "add", asset: "bench", place: { ref: "pointer" }, facing: "arch" }
 *             { op: "move", target: "last", place: { ref: "o2", relation: "left" } }
 *   coords    the model computes positions and angles itself from the numbers it is given:
 *             { op: "add", asset: "bench", positions: [[1.2, -0.4]], rotation: 145 }
 *
 * Units: the scene is scaled so the camera height is about 1.6, i.e. roughly metres. The ground is
 * y = 0, so positions are (x, z). rot is the yaw in degrees, counter-clockwise seen from above;
 * at rot = 0 an object's front faces +z, at rot = r it faces (sin r, cos r).
 */
import { z } from "zod";
import { ASSET_BY_ID, ASSET_IDS, type AssetId } from "./assets.ts";

export interface Obj { id: string; asset: AssetId; x: number; z: number; rot: number; scale: number }
export interface View { pos: [number, number]; fwd: [number, number] } // camera on the ground plane, fwd normalised
export interface State {
  objects: Obj[];
  pointer: [number, number] | null; // last ground point the user clicked
  selected: string | null; // last object the user clicked
  focus: "pointer" | "selected" | null; // which of the two the user pointed at most recently
  last: string[]; // objects created or changed by the previous command
  nextId: number;
}
export const LANDMARKS: Record<string, [number, number]> = { arch: [0, 0] };
export const emptyState = (): State => ({ objects: [], pointer: null, selected: null, focus: null, last: [], nextId: 1 });
export const clone = (s: State): State => JSON.parse(JSON.stringify(s));

// ---------------- schemas ----------------

const OPS = z.enum(["add", "move", "rotate", "scale", "delete", "duplicate"]);
const TARGET = z.string().describe('"selected", "last", "all", an asset id (every object of that kind), or an object id like "o3"');

export const SymbolicOp = z.object({
  op: OPS,
  asset: z.enum(ASSET_IDS).optional().describe("add: which asset"),
  count: z.number().int().min(1).max(8).optional().describe("add / duplicate: how many (default 1)"),
  target: TARGET.optional().describe("move / rotate / scale / delete / duplicate: which objects"),
  place: z
    .object({
      ref: z.string().describe('"pointer", "selected", "last", "arch", or an object id'),
      relation: z.enum(["at", "left", "right", "front", "behind", "near"]).optional().describe("seen from the user's view; front = towards the user"),
      distance: z.number().optional().describe("gap in metres for left / right / front / behind / near (default about 1.5)"),
    })
    .optional(),
  arrange: z.enum(["row", "around"]).optional().describe("count > 1: row = side by side across the user's view; around = in a circle around place"),
  spacing: z.number().optional().describe("row: centre-to-centre distance; around: circle radius"),
  facing: z.string().optional().describe('"arch", "user", "pointer", "away_from_arch", or an object id'),
  degrees: z.number().optional().describe("rotate: turn by this many degrees (positive = counter-clockwise seen from above)"),
  factor: z.number().optional().describe("scale: multiply size by this"),
});
export type SymbolicOp = z.infer<typeof SymbolicOp>;

export const CoordOp = z.object({
  op: OPS,
  asset: z.enum(ASSET_IDS).optional(),
  target: TARGET.optional(),
  positions: z.array(z.array(z.number()).length(2)).optional().describe("add / move / duplicate: [x, z] of each resulting object"),
  rotation: z.number().optional().describe("absolute yaw in degrees for every object this op places or rotates"),
  factor: z.number().optional(),
});
export type CoordOp = z.infer<typeof CoordOp>;

export const SymbolicReply = z.object({ reply: z.string().describe("one short sentence to the user"), ops: z.array(SymbolicOp) });
export const CoordReply = z.object({ reply: z.string(), ops: z.array(CoordOp) });
export type Reply = { reply: string; ops: (SymbolicOp | CoordOp)[] };

// ---------------- geometry helpers ----------------

const deg = (r: number) => (r * 180) / Math.PI;
export const yawToward = (from: [number, number], to: [number, number]) => deg(Math.atan2(to[0] - from[0], to[1] - from[1]));
const norm = (a: number) => ((((a + 180) % 360) + 360) % 360) - 180;
export const angleDiff = (a: number, b: number) => Math.abs(norm(a - b));
const right = (v: View): [number, number] => [-v.fwd[1], v.fwd[0]]; // viewer's right on the ground (y up, fwd = (x, z))
const width = (o: { asset: AssetId; scale?: number }) => ASSET_BY_ID.get(o.asset)!.footprint[0] * (o.scale ?? 1);

export class ExecError extends Error {}

function targets(s: State, t: string | undefined): Obj[] {
  if (!t) throw new ExecError("no target given");
  let ids: string[];
  if (t === "selected") ids = s.selected ? [s.selected] : [];
  else if (t === "last") ids = s.last;
  else if (t === "all") ids = s.objects.map((o) => o.id);
  else if ((ASSET_IDS as string[]).includes(t)) ids = s.objects.filter((o) => o.asset === t).map((o) => o.id);
  else ids = [t];
  const objs = ids.map((id) => s.objects.find((o) => o.id === id)).filter((o): o is Obj => !!o);
  if (!objs.length) throw new ExecError(`nothing matches "${t}"`);
  return objs;
}

function refPoint(s: State, ref: string): [number, number] {
  if (ref === "pointer") {
    if (!s.pointer) throw new ExecError("no point has been clicked yet");
    return s.pointer;
  }
  if (LANDMARKS[ref]) return LANDMARKS[ref];
  const objs = targets(s, ref);
  return [objs.reduce((a, o) => a + o.x, 0) / objs.length, objs.reduce((a, o) => a + o.z, 0) / objs.length];
}

function placePoint(s: State, v: View, p: NonNullable<SymbolicOp["place"]>, newWidth: number): [number, number] {
  const base = refPoint(s, p.ref);
  const rel = p.relation ?? "at";
  if (rel === "at") return base;
  const refW = p.ref === "pointer" || LANDMARKS[p.ref] ? 0 : Math.max(...targets(s, p.ref).map(width));
  const r = right(v);
  const sideGap = p.distance ?? refW / 2 + newWidth / 2 + 0.5;
  const depthGap = p.distance ?? 1.5;
  switch (rel) {
    case "left": return [base[0] - r[0] * sideGap, base[1] - r[1] * sideGap];
    case "right": return [base[0] + r[0] * sideGap, base[1] + r[1] * sideGap];
    case "front": return [base[0] - v.fwd[0] * depthGap, base[1] - v.fwd[1] * depthGap];
    case "behind": return [base[0] + v.fwd[0] * depthGap, base[1] + v.fwd[1] * depthGap];
    case "near": {
      // beside the reference on the side closer to the user, so it stays visible
      const d = p.distance ?? refW / 2 + newWidth / 2 + 0.8;
      return [base[0] + r[0] * d, base[1] + r[1] * d];
    }
  }
  return base;
}

function facingYaw(s: State, v: View, at: [number, number], facing: string | undefined): number {
  const f = facing ?? "user";
  if (f === "user" || f === "viewer") return yawToward(at, v.pos);
  if (f === "away_from_arch") return yawToward(LANDMARKS.arch, at);
  if (f === "pointer") return yawToward(at, refPoint(s, "pointer"));
  return yawToward(at, refPoint(s, f));
}

function layout(v: View, center: [number, number], n: number, arrange: string | undefined, spacing: number): [number, number][] {
  if (n === 1) return [center];
  if (arrange === "around") {
    return Array.from({ length: n }, (_, i) => {
      const a = (2 * Math.PI * i) / n;
      return [center[0] + Math.sin(a) * spacing, center[1] + Math.cos(a) * spacing] as [number, number];
    });
  }
  const r = right(v);
  return Array.from({ length: n }, (_, i) => {
    const k = i - (n - 1) / 2;
    return [center[0] + r[0] * k * spacing, center[1] + r[1] * k * spacing] as [number, number];
  });
}

const newObj = (s: State, asset: AssetId, p: [number, number], rot: number, scale = 1): Obj => ({ id: `o${s.nextId++}`, asset, x: p[0], z: p[1], rot: norm(rot), scale });

// ---------------- executor ----------------

/** Apply a reply's operations to a copy of the state. Throws ExecError (state untouched) on a bad op. */
export function execute(state: State, view: View, ops: (SymbolicOp | CoordOp)[], mode: "symbolic" | "coords"): State {
  const s = clone(state);
  const changed: string[] = [];
  for (const raw of ops) {
    if (mode === "coords") execCoord(s, raw as CoordOp, changed);
    else execSymbolic(s, view, raw as SymbolicOp, changed);
  }
  s.last = [...new Set(changed)].filter((id) => s.objects.some((o) => o.id === id));
  return s;
}

function execSymbolic(s: State, v: View, op: SymbolicOp, changed: string[]) {
  switch (op.op) {
    case "add": {
      if (!op.asset) throw new ExecError("add without an asset");
      const n = op.count ?? 1;
      const w = width({ asset: op.asset });
      const center = placePoint(s, v, op.place ?? { ref: s.focus === "selected" && s.selected ? s.selected : "pointer", relation: s.focus === "selected" ? "near" : "at" }, w);
      const pts = layout(v, center, n, op.arrange, op.spacing ?? (op.arrange === "around" ? 2 : w + 0.4));
      for (const p of pts) {
        const facing = op.arrange === "around" && !op.facing ? undefined : op.facing;
        const rot = facing === undefined && op.arrange === "around" ? yawToward(p, center) : facingYaw(s, v, p, facing);
        const o = newObj(s, op.asset, p, rot);
        s.objects.push(o);
        changed.push(o.id);
      }
      return;
    }
    case "duplicate": {
      const src = targets(s, op.target);
      const n = op.count ?? 1;
      for (const t of src) {
        const w = width(t);
        let pts: [number, number][];
        if (op.place) pts = layout(v, placePoint(s, v, op.place, w), n, op.arrange, op.spacing ?? w + 0.4);
        else {
          // extend a row to the user's right of the original
          const r = right(v);
          const sp = op.spacing ?? w + 0.4;
          pts = Array.from({ length: n }, (_, i) => [t.x + r[0] * sp * (i + 1), t.z + r[1] * sp * (i + 1)] as [number, number]);
        }
        for (const p of pts) {
          const o = newObj(s, t.asset, p, op.facing ? facingYaw(s, v, p, op.facing) : t.rot, t.scale);
          s.objects.push(o);
          changed.push(o.id);
        }
      }
      return;
    }
    case "move": {
      const objs = targets(s, op.target);
      if (!op.place) throw new ExecError("move without a place");
      const center = placePoint(s, v, op.place, Math.max(...objs.map(width)));
      const pts = objs.length === 1 ? [center] : layout(v, center, objs.length, op.arrange ?? "row", op.spacing ?? Math.max(...objs.map(width)) + 0.4);
      objs.forEach((o, i) => {
        o.x = pts[i][0];
        o.z = pts[i][1];
        if (op.facing) o.rot = norm(facingYaw(s, v, pts[i], op.facing));
        changed.push(o.id);
      });
      return;
    }
    case "rotate": {
      const objs = targets(s, op.target);
      for (const o of objs) {
        if (op.facing) o.rot = norm(facingYaw(s, v, [o.x, o.z], op.facing));
        else if (typeof op.degrees === "number") o.rot = norm(o.rot + op.degrees);
        else throw new ExecError("rotate without facing or degrees");
        changed.push(o.id);
      }
      return;
    }
    case "scale": {
      const objs = targets(s, op.target);
      const f = op.factor ?? 1;
      if (!(f > 0.1 && f < 10)) throw new ExecError("scale factor out of range");
      for (const o of objs) {
        o.scale *= f;
        changed.push(o.id);
      }
      return;
    }
    case "delete": {
      const ids = new Set(targets(s, op.target).map((o) => o.id));
      s.objects = s.objects.filter((o) => !ids.has(o.id));
      if (s.selected && ids.has(s.selected)) s.selected = null;
      return;
    }
  }
}

function execCoord(s: State, op: CoordOp, changed: string[]) {
  const pos = op.positions?.map((p) => [Number(p[0]), Number(p[1])] as [number, number]);
  switch (op.op) {
    case "add": {
      if (!op.asset || !pos?.length) throw new ExecError("add needs an asset and positions");
      for (const p of pos) {
        const o = newObj(s, op.asset, p, op.rotation ?? 0);
        s.objects.push(o);
        changed.push(o.id);
      }
      return;
    }
    case "duplicate": {
      const src = targets(s, op.target)[0];
      if (!pos?.length) throw new ExecError("duplicate needs positions");
      for (const p of pos) {
        const o = newObj(s, src.asset, p, op.rotation ?? src.rot, src.scale);
        s.objects.push(o);
        changed.push(o.id);
      }
      return;
    }
    case "move": {
      const objs = targets(s, op.target);
      if (!pos || pos.length < objs.length) throw new ExecError("move needs one position per object");
      objs.forEach((o, i) => {
        o.x = pos[i][0];
        o.z = pos[i][1];
        if (typeof op.rotation === "number") o.rot = norm(op.rotation);
        changed.push(o.id);
      });
      return;
    }
    case "rotate": {
      if (typeof op.rotation !== "number") throw new ExecError("rotate needs a rotation");
      for (const o of targets(s, op.target)) {
        o.rot = norm(op.rotation);
        changed.push(o.id);
      }
      return;
    }
    case "scale": {
      const f = op.factor ?? 1;
      if (!(f > 0.1 && f < 10)) throw new ExecError("scale factor out of range");
      for (const o of targets(s, op.target)) {
        o.scale *= f;
        changed.push(o.id);
      }
      return;
    }
    case "delete": {
      const ids = new Set(targets(s, op.target).map((o) => o.id));
      s.objects = s.objects.filter((o) => !ids.has(o.id));
      if (s.selected && ids.has(s.selected)) s.selected = null;
      return;
    }
  }
}

// ---------------- comparison (evaluation) ----------------

export const TOL = { pos: 0.6, rot: 30, scale: 0.15 };
/** Assets whose facing does not matter visually (round or symmetric). */
const NO_FACING = new Set<AssetId>(["lamp", "bin", "tree", "parasol"]);

export interface Compare { ok: boolean; count_ok: boolean; pos_ok: boolean; rot_ok: boolean; worstPos: number; worstRot: number; why: string }

/** Does the model's resulting scene match the expected one? Objects are matched per asset by nearest position. */
export function compare(got: State, want: State): Compare {
  const res: Compare = { ok: true, count_ok: true, pos_ok: true, rot_ok: true, worstPos: 0, worstRot: 0, why: "" };
  const assets = new Set([...got.objects, ...want.objects].map((o) => o.asset));
  for (const a of assets) {
    const g = got.objects.filter((o) => o.asset === a);
    const w = want.objects.filter((o) => o.asset === a);
    if (g.length !== w.length) {
      res.count_ok = false;
      res.why ||= `${a}: ${g.length} instead of ${w.length}`;
      continue;
    }
    // greedy nearest matching (small numbers of objects)
    const left = [...g];
    for (const wo of w) {
      left.sort((p, q) => Math.hypot(p.x - wo.x, p.z - wo.z) - Math.hypot(q.x - wo.x, q.z - wo.z));
      const go = left.shift()!;
      const d = Math.hypot(go.x - wo.x, go.z - wo.z);
      res.worstPos = Math.max(res.worstPos, d);
      if (d > TOL.pos) {
        res.pos_ok = false;
        res.why ||= `${a} ${wo.id} off by ${d.toFixed(2)}`;
      }
      if (!NO_FACING.has(a)) {
        const r = angleDiff(go.rot, wo.rot);
        res.worstRot = Math.max(res.worstRot, r);
        if (r > TOL.rot) {
          res.rot_ok = false;
          res.why ||= `${a} ${wo.id} turned ${r.toFixed(0)}° off`;
        }
      }
      if (Math.abs(go.scale / wo.scale - 1) > TOL.scale) {
        res.pos_ok = false;
        res.why ||= `${a} ${wo.id} scale ${go.scale.toFixed(2)} vs ${wo.scale.toFixed(2)}`;
      }
    }
  }
  res.ok = res.count_ok && res.pos_ok && res.rot_ok;
  return res;
}
