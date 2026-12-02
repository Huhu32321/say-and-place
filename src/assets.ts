/**
 * The asset library: ten low-poly objects built from three.js primitives in code (no third-party
 * models). Sizes are in scene units, which prepare_scene.py scales so the camera height is about
 * 1.6, i.e. roughly metres. Each asset has keywords for the LLM's asset list.
 */
import * as THREE from "three";

export const ASSETS = [
  { id: "bench", name: "bench", keywords: "bench, seat, seating for two or three", footprint: [1.6, 0.5] },
  { id: "picnic_table", name: "picnic table", keywords: "picnic table with attached benches, table for eating", footprint: [1.8, 1.5] },
  { id: "lamp", name: "lamp post", keywords: "lamp post, street light, lighting", footprint: [0.3, 0.3] },
  { id: "planter", name: "planter", keywords: "planter box with flowers, flower bed, plants", footprint: [1.0, 0.5] },
  { id: "sign", name: "sign board", keywords: "information sign, notice board, signpost", footprint: [0.8, 0.2] },
  { id: "bin", name: "litter bin", keywords: "bin, rubbish bin, trash can, waste", footprint: [0.45, 0.45] },
  { id: "tree", name: "small tree in a pot", keywords: "potted tree, small tree, shrub", footprint: [0.8, 0.8] },
  { id: "parasol", name: "parasol", keywords: "parasol, umbrella, sunshade, shade", footprint: [2.0, 2.0] },
  { id: "stage", name: "small stage", keywords: "small stage, platform, podium for performers", footprint: [3.0, 2.0] },
  { id: "bike_rack", name: "bike rack", keywords: "bike rack, bicycle stand, cycle parking", footprint: [1.6, 0.4] },
] as const;
export type AssetId = (typeof ASSETS)[number]["id"];
export const ASSET_IDS = ASSETS.map((a) => a.id) as [AssetId, ...AssetId[]];
export const ASSET_BY_ID = new Map(ASSETS.map((a) => [a.id, a]));

const mat = (color: string, rough = 0.8) => new THREE.MeshStandardMaterial({ color, roughness: rough, flatShading: true });
const WOOD = mat("#9a6b3f"), DARK = mat("#3b4046", 0.5), GREEN = mat("#4f8a3a"), WHITE = mat("#efece4"), RED = mat("#c8553d"), SOIL = mat("#5b4636");

function box(w: number, h: number, d: number, m: THREE.Material, x = 0, y = 0, z = 0) {
  const g = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
  g.position.set(x, y + h / 2, z);
  return g;
}
function cyl(r: number, h: number, m: THREE.Material, x = 0, y = 0, z = 0, seg = 10) {
  const g = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, seg), m);
  g.position.set(x, y + h / 2, z);
  return g;
}

/** Build the mesh for an asset. Local frame: origin on the ground, front of the object faces +z. */
export function buildAsset(id: AssetId): THREE.Group {
  const g = new THREE.Group();
  switch (id) {
    case "bench":
      g.add(box(1.6, 0.06, 0.42, WOOD, 0, 0.42), box(1.6, 0.4, 0.05, WOOD, 0, 0.5, -0.19));
      for (const x of [-0.7, 0.7]) g.add(box(0.06, 0.42, 0.4, DARK, x, 0));
      break;
    case "picnic_table":
      g.add(box(1.8, 0.06, 0.8, WOOD, 0, 0.72));
      for (const z of [-0.6, 0.6]) g.add(box(1.8, 0.05, 0.3, WOOD, 0, 0.42, z));
      for (const x of [-0.75, 0.75]) g.add(box(0.08, 0.72, 1.4, DARK, x, 0));
      break;
    case "lamp":
      g.add(cyl(0.05, 3.2, DARK), box(0.5, 0.05, 0.12, DARK, 0.2, 3.1), cyl(0.12, 0.12, mat("#fff3c4", 0.2), 0.42, 2.98));
      break;
    case "planter":
      g.add(box(1.0, 0.45, 0.5, mat("#8c8a84")), box(0.92, 0.05, 0.42, SOIL, 0, 0.42));
      for (const [x, c] of [[-0.3, "#d9485f"], [0, "#f2c14e"], [0.3, "#d9485f"]] as const) g.add(new THREE.Mesh(new THREE.IcosahedronGeometry(0.16, 0), mat(c)).translateX(x).translateY(0.6));
      break;
    case "sign":
      g.add(cyl(0.04, 1.2, DARK, -0.3), cyl(0.04, 1.2, DARK, 0.3), box(0.8, 0.55, 0.05, mat("#2f6f9f"), 0, 1.0));
      break;
    case "bin":
      g.add(cyl(0.22, 0.85, mat("#2e5e3e"), 0, 0, 0, 12), cyl(0.24, 0.05, DARK, 0, 0.85, 0, 12));
      break;
    case "tree":
      g.add(cyl(0.3, 0.45, mat("#a0522d"), 0, 0, 0, 10), cyl(0.05, 0.6, WOOD, 0, 0.45));
      g.add(new THREE.Mesh(new THREE.IcosahedronGeometry(0.55, 0), GREEN).translateY(1.4));
      break;
    case "parasol":
      g.add(cyl(0.04, 2.3, WHITE), cyl(0.3, 0.08, DARK));
      g.add(new THREE.Mesh(new THREE.ConeGeometry(1.0, 0.5, 8), RED).translateY(2.35));
      break;
    case "stage":
      g.add(box(3.0, 0.4, 2.0, mat("#5a5550")), box(3.0, 0.03, 2.0, WOOD, 0, 0.4));
      break;
    case "bike_rack":
      for (const x of [-0.6, -0.2, 0.2, 0.6]) g.add(new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.025, 6, 12, Math.PI), DARK).translateX(x).rotateY(Math.PI / 2));
      g.add(box(1.6, 0.04, 0.08, DARK, 0, 0));
      break;
  }
  g.traverse((o) => ((o as THREE.Mesh).castShadow = true));
  return g;
}
