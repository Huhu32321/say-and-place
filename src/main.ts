/** Say and Place: page. Splat scene + placed objects, pointing, commands, undo / redo, replay. */
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { SparkRenderer, SplatMesh } from "@sparkjsdev/spark";
import { chat } from "../core/llm/chat.ts";
import { getMode, transportFor } from "../core/replay/mode.ts";
import { initDemoMode } from "../core/record/demo-mode.ts";
import { mountModeBar } from "../core/ui-kit/components.ts";
import { buildAsset, ASSET_BY_ID } from "./assets.ts";
import { commandRequest, type Mode } from "./llm.ts";
import { emptyState, execute, ExecError, type Reply, type State, type View } from "./ops.ts";
import { afterCommand, applyClick, type Click } from "./session.ts";
import { TOUR, TOUR_CAMERA, TOUR_VIEW } from "./tour.ts";

const params = new URLSearchParams(location.search);
const mode = getMode();
const transport = transportFor(mode, { recordingsBase: "recordings" });
const opsMode: Mode = params.get("ops") === "coords" ? "coords" : "symbolic";
const demo = initDemoMode();
if (params.get("demo") !== "1") mountModeBar(mode);
const $ = <T extends HTMLElement>(s: string) => document.querySelector(s) as T;

// ---------------- three + spark ----------------
const host = $("#view");
const renderer = new THREE.WebGLRenderer({ antialias: false, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
host.append(renderer.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color("#c9d2da");
const camera = new THREE.PerspectiveCamera(60, 1, 0.05, 200);
camera.position.set(...TOUR_CAMERA.pos);
const controls = new OrbitControls(camera, renderer.domElement);
controls.target.set(...TOUR_CAMERA.target);
controls.maxPolarAngle = Math.PI * 0.49;
controls.minDistance = 1;
controls.maxDistance = 14;
controls.enableDamping = true;
controls.update();
scene.add(new SparkRenderer({ renderer }));
scene.add(new THREE.HemisphereLight("#ffffff", "#6b6255", 2.2));
const sun = new THREE.DirectionalLight("#fff6e8", 1.4);
sun.position.set(4, 8, 3);
scene.add(sun);
const splat = new SplatMesh({ url: "scene/scene.splat" });
scene.add(splat);
splat.initialized.then(() => {
  $("#loading").hidden = true;
  (window as any).__sp.ready = true;
});

const objectsRoot = new THREE.Group();
scene.add(objectsRoot);
const pointerMark = new THREE.Mesh(new THREE.RingGeometry(0.18, 0.28, 32), new THREE.MeshBasicMaterial({ color: "#ff7a2f", depthTest: false, transparent: true, opacity: 0.95 }));
pointerMark.rotation.x = -Math.PI / 2;
pointerMark.renderOrder = 10;
pointerMark.visible = false;
scene.add(pointerMark);
const selBox = new THREE.Box3Helper(new THREE.Box3(), new THREE.Color("#ffcf33"));
selBox.visible = false;
scene.add(selBox);

function resize() {
  const w = host.clientWidth, h = host.clientHeight;
  renderer.setSize(w, h);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
addEventListener("resize", resize);
resize();
renderer.setAnimationLoop(() => {
  controls.update();
  renderer.render(scene, camera);
});

// ---------------- state ----------------
let state: State = emptyState();
interface Entry { command: string; reply: string; ops: unknown; before: State; after: State; error?: boolean }
const history: Entry[] = [];
let cursor = 0; // entries [0, cursor) are applied
const commands = () => history.slice(0, cursor).filter((e) => !e.error).map((e) => e.command);

function currentView(): View {
  const d = new THREE.Vector3();
  camera.getWorldDirection(d);
  const l = Math.hypot(d.x, d.z) || 1;
  return { pos: [camera.position.x, camera.position.z], fwd: [d.x / l, d.z / l] };
}

function syncScene() {
  objectsRoot.clear();
  for (const o of state.objects) {
    const g = buildAsset(o.asset);
    g.position.set(o.x, 0, o.z);
    g.rotation.y = THREE.MathUtils.degToRad(o.rot);
    g.scale.setScalar(o.scale);
    g.userData.id = o.id;
    g.traverse((m) => (m.userData.id = o.id));
    objectsRoot.add(g);
  }
  pointerMark.visible = !!state.pointer;
  if (state.pointer) pointerMark.position.set(state.pointer[0], 0.02, state.pointer[1]);
  const sel = objectsRoot.children.find((g) => g.userData.id === state.selected);
  selBox.visible = !!sel && state.focus === "selected";
  if (sel) selBox.box.setFromObject(sel).expandByScalar(0.05);
  const p = state.focus === "pointer" ? "Pointing at the ground (orange ring)." : state.focus === "selected" && state.selected ? `Pointing at ${state.selected} (${ASSET_BY_ID.get(state.objects.find((o) => o.id === state.selected)?.asset ?? "bench")?.name}).` : "Click the ground or an object to point.";
  $("#pointing").textContent = p;
  renderHistory();
}

function renderHistory() {
  const ol = $("#history");
  ol.replaceChildren(
    ...history.map((e, i) => {
      const li = document.createElement("li");
      li.className = `${i < cursor ? "" : "undone"} ${e.error ? "err" : ""}`;
      li.innerHTML = `<span class="c"></span><span class="r"></span>`;
      li.querySelector(".c")!.textContent = e.command;
      li.querySelector(".r")!.textContent = e.reply;
      return li;
    }),
  );
  ($("#undo") as HTMLButtonElement).disabled = cursor === 0;
  ($("#redo") as HTMLButtonElement).disabled = cursor >= history.length;
  ol.scrollTop = ol.scrollHeight;
}

function undo() {
  if (!cursor) return;
  cursor--;
  state = { ...history[cursor].before, focus: null };
  syncScene();
}
function redo() {
  if (cursor >= history.length) return;
  state = history[cursor].after;
  cursor++;
  syncScene();
}
$("#undo").onclick = undo;
$("#redo").onclick = redo;
addEventListener("keydown", (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") (e.preventDefault(), undo());
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y") (e.preventDefault(), redo());
});

// ---------------- pointing ----------------
const ray = new THREE.Raycaster();
const ground = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
function pick(clientX: number, clientY: number): Click | null {
  const r = renderer.domElement.getBoundingClientRect();
  ray.setFromCamera(new THREE.Vector2(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1), camera);
  const hit = ray.intersectObjects(objectsRoot.children, true)[0];
  if (hit) return { object: hit.object.userData.id };
  const p = new THREE.Vector3();
  if (!ray.ray.intersectPlane(ground, p) || Math.hypot(p.x, p.z) > 9) return null;
  return { ground: [Math.round(p.x * 100) / 100, Math.round(p.z * 100) / 100] };
}
export function click(c: Click) {
  state = applyClick(state, c);
  syncScene();
}
let down: [number, number] | null = null;
renderer.domElement.addEventListener("pointerdown", (e) => (down = [e.clientX, e.clientY]));
renderer.domElement.addEventListener("pointerup", (e) => {
  if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 5) return;
  if (mode === "replay") return; // the recorded session sets the clicks
  const c = pick(e.clientX, e.clientY);
  if (c) click(c);
});

// ---------------- commands ----------------
async function run(command: string, view = currentView()) {
  command = command.trim();
  if (!command) return;
  const box = $("#reply");
  box.hidden = false;
  box.className = "reply busy";
  box.textContent = "Thinking…";
  const before = state;
  const r = await chat(transport, commandRequest(command, before, view, opsMode, commands()));
  $("#ops").textContent = r.json ? JSON.stringify((r.json as Reply).ops, null, 1) : r.text || "";
  let entry: Entry;
  if (r.error || !r.json) {
    const msg = r.error?.code === "replay_miss" ? "Online this page only replays the recorded session. Run it locally to try your own commands." : `The model call failed: ${r.error?.message ?? "no reply"}`;
    entry = { command, reply: msg, ops: null, before, after: before, error: true };
  } else {
    const reply = r.json as Reply;
    try {
      const after = afterCommand(execute(before, view, reply.ops, opsMode));
      entry = { command, reply: reply.reply, ops: reply.ops, before, after };
    } catch (e) {
      if (!(e instanceof ExecError)) throw e;
      entry = { command, reply: `${reply.reply} (Could not do it: ${e.message}.)`, ops: reply.ops, before, after: before, error: true };
    }
  }
  history.splice(cursor);
  history.push(entry);
  cursor = history.length;
  state = entry.after;
  box.className = `reply ${entry.error ? "bad" : ""}`;
  box.textContent = entry.reply;
  syncScene();
  return entry;
}

$("#cmdForm").addEventListener("submit", (e) => {
  e.preventDefault();
  const input = $("#cmd") as HTMLInputElement;
  const v = input.value;
  input.value = "";
  void run(v);
});

// speech (Chrome / Edge); text input always works
const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
const mic = $("#mic") as HTMLButtonElement;
if (!SR || mode === "replay") mic.hidden = true;
else
  mic.onclick = () => {
    const rec = new SR();
    rec.lang = "en-GB";
    rec.interimResults = false;
    mic.classList.add("on");
    rec.onresult = (ev: any) => {
      const t = ev.results[0][0].transcript as string;
      ($("#cmd") as HTMLInputElement).value = t;
      void run(t);
    };
    rec.onend = () => mic.classList.remove("on");
    rec.start();
  };

// chips (local mode)
const CHIPS = ["Put a bench here.", "Turn it to face the arch.", "Add two more in a row.", "Put a lamp post to the left of it.", "Remove that."];
if (mode !== "replay")
  $("#chips").append(
    ...CHIPS.map((c) => {
      const b = document.createElement("button");
      b.className = "chip";
      b.textContent = c;
      b.onclick = () => void run(c);
      return b;
    }),
  );

// ---------------- replay of the recorded session ----------------
let tourStep = 0;
function setTourCamera() {
  camera.position.set(...TOUR_CAMERA.pos);
  controls.target.set(...TOUR_CAMERA.target);
  controls.update();
}
function renderTour() {
  $("#tour").replaceChildren(
    ...TOUR.map((t, i) => {
      const li = document.createElement("li");
      li.textContent = t.command;
      li.className = i < tourStep ? "done" : i === tourStep ? "next" : "";
      return li;
    }),
  );
  ($("#next") as HTMLButtonElement).disabled = tourStep >= TOUR.length;
}
async function nextStep() {
  if (tourStep >= TOUR.length) return;
  const t = TOUR[tourStep++];
  renderTour();
  if (t.click) {
    click(t.click);
    await new Promise((r) => setTimeout(r, 700));
  }
  ($("#cmd") as HTMLInputElement).value = t.command;
  demo.caption(t.caption, 4000);
  await new Promise((r) => setTimeout(r, 500));
  ($("#cmd") as HTMLInputElement).value = "";
  await run(t.command, TOUR_VIEW);
}
function restart() {
  history.length = 0;
  cursor = 0;
  state = emptyState();
  tourStep = 0;
  setTourCamera();
  renderTour();
  syncScene();
  $("#reply").hidden = true;
}
if (mode === "replay" || params.has("tour")) {
  $("#replayBox").hidden = false;
  ($("#cmd") as HTMLInputElement).disabled = mode === "replay";
  ($("#send") as HTMLButtonElement).disabled = mode === "replay";
  $("#next").onclick = () => void nextStep();
  $("#restart").onclick = restart;
  $("#playAll").onclick = async () => {
    while (tourStep < TOUR.length) {
      await nextStep();
      await new Promise((r) => setTimeout(r, 1500));
    }
  };
  renderTour();
}
syncScene();

(window as any).__sp = { ready: false, get state() { return state; }, run, click, nextStep, restart, camera, controls };
if (params.has("autoplay")) splat.initialized.then(() => setTimeout(() => $("#playAll").click(), 1200));
