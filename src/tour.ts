/** The recorded demo session (replayed online; recorded locally with tools/record-tour.ts). */
import type { Click } from "./session.ts";
import type { View } from "./ops.ts";

export const TOUR_VIEW: View = { pos: [4.5, 8.0], fwd: [-0.6402, -0.7682] };
export const TOUR_CAMERA = { pos: [4.5, 3.0, 8.0] as const, target: [0, 0.4, 2.6] as const };

export const TOUR: { click?: Click; command: string; caption: string }[] = [
  { click: { ground: [-1.1, 3.6] }, command: "Put a small stage here, facing the arch.", caption: "Point at the ground, say what goes there" },
  { command: "Add a parasol on its left and another on its right.", caption: "\"its\" = what the last command made" },
  { click: { ground: [-0.1, 6.0] }, command: "Put three benches in a row here, facing the stage.", caption: "Counts, rows and facing are resolved by code" },
  { command: "Put a lamp post to the left of the first bench.", caption: "Left / right are as the user sees the scene" },
  { click: { ground: [2.0, 1.6] }, command: "Put a picnic table here.", caption: "Point again for the next thing" },
  { command: "Add a parasol over it.", caption: "\"it\" = the table just placed" },
  { click: { object: "o2" }, command: "Remove that one.", caption: "Click an object to refer to it" },
  { click: { ground: [3.9, 2.6] }, command: "Put a bike rack here.", caption: "" },
  { command: "Add a litter bin next to it.", caption: "A small event area in a real park, by pointing and talking" },
];
