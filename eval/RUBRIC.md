# Evaluation rubric

Fixed before the first evaluation run (this file, `cases.jsonl`, `conditions.json` and `task.ts` are committed first).

## Question

When a user says *"put a bench here"*, *"turn it to face the arch"*, *"two more in a row"* while pointing, who should do the geometry: the language model (it returns coordinates and angles) or the application (the model returns references like *pointer*, *last*, *left of o1*, *facing arch*, and code resolves them)?

## Setup

- 8 sessions × 5 commands (`cases.jsonl`), each with the user's clicks (a ground point or an object) and a fixed view. Commands use *here / there / it / this / them*, relations (*left of*, *behind*, *next to*, *on each side*), arrangements (*in a row*, *around it*), rotations, scaling and deletion.
- Each step has gold operations in the symbolic format, written with the cases. Executing them with `src/ops.ts` gives the expected scene after every step.
- Conditions (`conditions.json`): `symbolic` and `coords`, both `deepseek-chat` (reported as `deepseek-flash`), temperature 0, 3 runs. Both prompts state the same placement conventions (gaps, row spacing, circle radius, default facing); in `symbolic` the code applies them, in `coords` the model must.
- The prompts were checked on one pilot session that is not in `cases.jsonl` (`eval/pilot/`).

## Metrics (per session)

| Metric | Definition |
|---|---|
| `step_ok` | share of the 5 commands whose resulting scene matches the expected one, each command starting from the expected scene before it |
| `count_ok`, `pos_ok`, `rot_ok` | the parts of that check: same number of each asset; every object within 0.6 m and scale within 15%; facing within 30° (round objects: lamp, bin, tree, parasol exempt) |
| `exec_error` | share of commands whose operations could not be executed (unknown id, no place, ...) |
| `chain_ok` | 1 if all 5 commands match when the session runs on the model's own results (errors carry over) |

Objects are matched per asset by nearest position. Reported per condition: mean over runs (each run = mean over sessions), min–max over runs.

## Caveats fixed in advance

- The gold operations use the app's own conventions, which the `symbolic` condition gets for free. The `coords` prompt states the same conventions in words, so a `coords` error is a failure to apply them, not ignorance of them.
- 40 commands written by the author; one scene; one model.
