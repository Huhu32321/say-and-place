# Say and Place: furnishing a reconstructed park by pointing and talking

Click the ground in a 3D Gaussian-splat reconstruction of a real park, say *"put a bench here"*, *"turn it to face the arch"*, *"add two more in a row"*, and the objects appear. A language model turns each command into edit operations; the app does the geometry. Undo and redo work on every step.

**[Try the recorded session online](https://huhu32321.github.io/say-and-place/)** (replays a session recorded with the real model; run it locally to type or speak your own commands).

**[Watch the 1.5-minute video](https://youtu.be/1FstXeUF7RI)** (narrated walkthrough of the demo and the main result).

![Recorded session: nine spoken-style commands furnish the reconstructed park](docs/demo.gif)

## Why

Speaking while pointing is an old idea for spatial interfaces (Bolt, 1980), and language models now let people build and edit 3D scenes by describing what they want (e.g. De La Torre et al., 2024; Weng et al., 2026). Two things make that hard: words like *here*, *it* and *left of* only mean something together with where the user points and looks, and language models are unreliable at arithmetic and angles. This prototype asks a narrow question about the second part: **when a command needs geometry, should the model compute coordinates itself, or return references (pointer, last object, left of o1, facing the arch) that code resolves?**

## Result

![Command accuracy: symbolic references vs model-computed coordinates](docs/geometry.png)

8 sessions × 5 commands with clicks (`eval/cases.jsonl`), `deepseek-chat` (reported as `deepseek-flash`), temperature 0, 3 runs per condition. A command counts as done right when the resulting scene matches the expected one: same objects, every object within 0.6 m, facing within 30°, scale within 15%. Rubric and cases were committed before the first run ([`eval/RUBRIC.md`](eval/RUBRIC.md)).

| The model returns… | Command done right | Facing within 30° | Positions within 0.6 m | Whole 5-command session right |
|---|---|---|---|---|
| **references**, code places objects | **0.81** (0.80–0.83) | 0.93 | 0.83 | **0.38** (3 / 8) |
| **coordinates and angles** it computes itself | 0.48 (0.48–0.50) | 0.68 | 0.73 | 0.00 |

Both conditions picked the right objects in the right numbers every time (100%) and never produced an operation the app could not run. The difference is all geometry:

- **Computed coordinates fail on angles and signs.** The most common error is the facing: *"face the arch"* or the default *"face the user"* came out 40°–180° off in 7 of the 8 sessions, although the prompt gives the formula. Next is direction: *"behind the stage"*, *"in front of the second planter"* and *"behind the sign"* landed about 3 m on the wrong side (the sign of the view vector flipped), for the stage in every run.
- **References fail where the operation language has no word for the request.** *"On each side of it"* has no single operation, and the model packs both objects into one row on one side (3 of the 8 commands the symbolic condition got wrong, in all runs). The other misses are *"around it"* with the circle centred beside the tree, copies placed with a different but also reasonable spacing, a *"next to"* with its own distance, and one rotation by 0°.
- **Errors compound.** Running each session on its own results, 3 of 8 sessions stay right to the end with references and none with coordinates.

What this does not show: whether people find either behaviour acceptable (a facing that is 40° off may be fine to a user, and a strict 0.6 m tolerance is the author's choice), or how other models do. One model, one scene, 40 commands written by the author, no user study.

## How it works

```
click ─► ground point (ray ∩ fitted ground plane) or object (ray ∩ meshes) ─┐
speech / text ───────────────────────────────────────────────────────────── ├─► prompt (src/llm.ts): objects, pointer, selection,
                                                                             │    what the last command changed, asset list
                         deepseek-chat ◄─────────────────────────────────────┘
                              │  {"reply": "...", "ops": [{"op": "add", "asset": "bench", "place": {"ref": "pointer"}, "facing": "arch"}]}
                              ▼
                 executor (src/ops.ts): resolves pointer / last / selected / o3, left·right·front·behind as the user sees it,
                 rows, circles, facing ─► new scene state ─► undo / redo stack ─► three.js meshes over the Spark splat renderer
```

- **Scene.** A 3D Gaussian splat of St. Audoen's Park, Dublin, reconstructed from 147 of the author's own photos (128 used for training, 19 held out) ([stone-by-stone](https://github.com/Huhu32321/stone-by-stone) reconstruction). [`tools/prepare_scene.py`](tools/prepare_scene.py) aligns it to gravity (camera up vectors + a RANSAC ground plane through the sparse points), puts the ground at y = 0, scales it so the median camera height is 1.6 (the capture has no scale reference, so sizes are approximate), crops it and keeps the 900,000 most significant splats (29 MB).
- **Pointing** hits that fitted ground plane, not the splat surface. Objects in the scene can be clicked to refer to them.
- **Objects** are ten low-poly models built from primitives in [`src/assets.ts`](src/assets.ts) (bench, picnic table, lamp post, planter, sign, bin, potted tree, parasol, small stage, bike rack); the model picks one by id.
- **Rendering**: [Spark](https://sparkjs.dev) renders the splat together with the three.js meshes.

| Path | What |
|---|---|
| `src/ops.ts` | state, the two operation formats, executor, scene comparison for the evaluation |
| `src/llm.ts` | prompts for both conditions (shared by page and evaluation) |
| `src/main.ts` | the page: pointing, commands, speech input, undo / redo, replay |
| `src/tour.ts`, `tools/record-tour.ts` | the recorded demo session |
| `eval/` | rubric, cases, conditions, task, plot, results |

## Run it

```bash
npm install
cp .env.example .env          # DEEPSEEK_API_KEY (any provider in core/llm works)
npm run proxy                 # terminal 1: the key stays in this local proxy
npm run dev                   # terminal 2: http://localhost:5179
npm run eval                  # 48 sessions (2 conditions × 8 × 3 runs), ≈ 25 min
```

Speech input uses the Web Speech API (Chrome, Edge); the text box always works. `?ops=coords` runs the page with the coordinate condition; `?mode=replay` is the online version; `&demo=1&autoplay` plays the recorded session with captions for screen recording.

## Limits and next questions

- **Give the operation language the words people use.** *"On each side"*, *"between the two benches"*, *"facing each other"*: each failure of the symbolic condition points to a missing operation. Which vocabulary covers most of what non-experts say when they arrange a space?
- **Pointing with the body, not a mouse.** In passthrough MR the pointer is a hand ray, a gaze point or a tangible marker on the floor. How do ambiguity and errors change when "here" is a gesture?
- **Generated objects.** The library is fixed. Text-to-3D could fill gaps, but then the model also has to decide size and orientation of an object it has never seen.
- **The reconstruction as a design surface.** Clicks hit a fitted plane; real sites have slopes, steps and walls. Snapping to splat geometry would make "against the wall" or "on the step" possible.

## Credits

- Bolt, R. A. (1980). *"Put-That-There": Voice and Gesture at the Graphics Interface.* SIGGRAPH '80.
- De La Torre, F., Fang, C. M., Huang, H., Banburski-Fahey, A., Amores Fernandez, J., & Lanier, J. (2024). *LLMR: Real-time Prompting of Interactive Worlds using Large Language Models.* CHI 2024.
- Weng, Ma, Reinig, Kadam, Zhao, Banić, Suzuki, & Do (2026). *Editing Reality: Designing In-Situ Co-Creation with Generative AI in Mixed Reality.*
- [Spark](https://github.com/sparkjsdev/spark) (MIT), [three.js](https://threejs.org) (MIT). Scene: own photographs (St. Audoen's Park, Dublin), reconstructed with COLMAP and LichtFeld Studio.

## License

MIT, see [LICENSE](LICENSE).
