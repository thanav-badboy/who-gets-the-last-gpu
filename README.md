# Who Gets the Last GPU?

HackOrbit'27, PS05. Three rule-based agents share one **simulated** GPU for six one-hour slots. After slot 1, slot 4 goes offline and Boreal's checkpoint is corrupted. The agents renegotiate what is left without showing each other their private notes.

**Live demo:** https://who-gets-the-last-gpu.vercel.app

![The final result: Atlas keeps slot 1, Boreal gets slots 2 and 3, slot 4 is offline and Cobalt gets slots 5 and 6, with the negotiation messages beside the timeline](docs/screenshot.png)

No real GPU is provisioned, no workload runs, and no API key or external service is needed. By default the agents follow fixed rules and **no AI model is used**. An optional mode lets NVIDIA Nemotron pick between an agent's legal moves. It never decides the allocation, and it has so far been tested only with simulated replies.

## Outcome

| Slot | 1 | 2 | 3 | 4 | 5 | 6 |
|---|---|---|---|---|---|---|
| Derived baseline | Atlas | Atlas | Boreal | Boreal | Cobalt | Cobalt |
| After the failure | Atlas | Boreal | Boreal | Offline | Cobalt | Cobalt |

Atlas receives a **limited** result. Boreal and Cobalt receive **full** results.

The baseline is **derived**, not officially supplied: it is the only optimum when the same fairness rule is applied to the original constraints.

## Why this allocation

Priorities are compared strictly in order:

1. Most groups with any result
2. Most groups with a full result
3. Highest sum of past shortfalls among the groups with full results

| Option | Any | Full | Shortfalls |
|---|---|---|---|
| **Atlas 1, Boreal 2–3, Cobalt 5–6** | 3 | 2 | **2 + 0 = 2** |
| Atlas 1–2, Boreal 3, Cobalt 5–6 | 3 | 2 | 1 + 0 = 1 |

The third priority decides it. Three full results are impossible, because Boreal's only remaining consecutive pair is 2–3 and Atlas would need slot 2.

If Boreal's checkpoint had survived, the best schedule would be Atlas 1–2, Boreal 3 and 5, Cobalt 6, scoring (3, 2, 3). The app includes this as a labelled what-if.

## Run it

```
npm install
npm run dev
npm test
npm run build
```

## How it works

```
Atlas worker    Boreal worker    Cobalt worker     each checks offers itself
      └────── disclosure gate (both ends) ──────┘
                      coordinator                  turns, limits, objections
                           │ talks end
                    fairness engine                confirms or overrules
                           │
                 independent validator             must pass before "settled"
```

| Path | Role |
|---|---|
| `src/agents/` | One module and one Web Worker per agent, each with its own constraints, code and feasibility checks |
| `src/agents/negotiator.ts` | Shared helpers, including the search that completes an offer around wanted slots |
| `src/agents/advisor.ts` | Optional: lists an agent's legal moves and asks the server which to make |
| `api/agent-move.js` | Optional: the server route that holds the NVIDIA key |
| `src/protocol/messages.ts` | Message types and the disclosure gate |
| `src/coordinator/` | Turn-taking, the round limit, checking objections, and the append-only log |
| `src/engine/` | Feasibility, scoring and exhaustive search |
| `src/validator/` | Separate rules and search, with zero imports |
| `src/ui/` | Interface, playback of the log, and the what-if comparison |

**Two disruptions.** Slot 4 goes offline. Boreal could originally pause and resume, so any two of its slots gave a full result. After the corruption, it needs two consecutive slots.

**Negotiation.** Each agent rejects offers that cannot happen, using its own check, and otherwise accepts, concedes or counters. A counteroffer must be better for its author and fairer by the public score. An objection only counts if it is true. The whole conversation is computed by the agents when the page loads, and again whenever you change a setting, start the what-if or press **Run again**. **Run the failure** plays back that finished conversation at a readable speed. Changing who speaks first changes the conversation.

**How independent the agents are.** Each agent runs separately, holds its own constraints and checks offers with its own code. Their bargaining is not meaningfully different: all three ask for the best result their own slots allow, then use the same helper to find the fairest way to share the rest. That helper is a small exhaustive search. One generic agent given the same public constraints would bargain almost identically. Boreal's checkpoint is the only private fact that affects a decision.

**Agreement.** The agents are credited with a result only if all three validly agree to the same offer, by making it, accepting it or conceding to it. Refused and malformed messages never count as agreement.

**Authority.** Within a run, the engine derives the baseline first, and searches for the post-failure answer only after the agents have finished. It then confirms their agreement, overrules it, or decides if there is none. With the supplied agents, this scenario ends in agreement on the best schedule. Talks stop after 24 turns at most.

**What-if comparison.** The page solves both checkpoint scenarios separately from the talks. It does so only once a run has passed validation, and shows them only if the validator accepts both.

**Validator.** It imports nothing, holds its own copy of the rules, and searches all 256 raw assignments with bitmasks. A result is shown as settled only after it passes. If it fails, the page says so, gives the reason, and shows no fairness explanation.

**What tamper detection covers.** The validator rejects schedules that break a rule, misstate a result, or are less fair than the best one. It checks the schedule, not the agents' honesty: a false statement that leaves the schedule and results unchanged is not detected.

**Privacy.** Messages between agents are rebuilt from an allowlist of fields, and no field accepts free text. Agents withhold their notes, the reason a requirement changed, and their fallback preferences from each other. The audience is told about the checkpoint, because the page sets it.

## Optional Nemotron mode

It is off by default. The page offers it only if both variables were set when the site was built, and the server needs the same two when it runs. Only a yes or no reaches the browser, never the values:

| Variable | Value |
|---|---|
| `NVIDIA_API_KEY` | An NVIDIA key with access to `nvidia/nemotron-3.5-decision-8b`, stored as a Secret. Never prefix it with `VITE_`, which would publish it |
| `NEMOTRON_ENABLED` | `true` |

**What it chooses.** The agent's rules always answer first. If they make an offer, the page lists that move with the agent's alternatives. Every alternative offer must pass the agent's own feasibility check, and is left out if another offer beats it. There are three kinds of choice, and the transcript names which one it was:

- **Trade-off:** more for the agent, or a fairer schedule. Atlas has this when it opens the PS05 scenario.
- **Fairness only:** the agent gets the same result either way, but one offer is fairer. Boreal has this when it opens the what-if, where its rule-based move is the less fair one. It is not a trade-off.
- **Giving way:** press a better and fairer counteroffer, or cooperate by accepting the current offer. Giving way gains the agent nothing.

Nemotron returns the id of one listed move, and anything else is refused. Many turns have no real choice, and the model is not asked then.

**What it cannot do.** It writes no text and no schedules. Its pick goes through the same gate and coordinator as any other move, and the engine and validator still decide the result. A poor pick changes the conversation, not the allocation.

**When it fails.** A missing key, error, timeout or unusable answer means the agent's rule-based move is used, and the rules finish that run. The transcript says who picked each move and why the rules took over. It separates a missing setup, an error from NVIDIA, no connection, a timeout, an unusable reply, and a request that was never sent. Waiting is capped at 12 seconds per run.

**When a visitor leaves.** The browser drops its request and ignores any late answer. The server's request to NVIDIA is not cancelled. It ends when NVIDIA replies or after 4 seconds, and may still use quota.

**What NVIDIA receives.** Who is speaking, the offer on the table, the possible moves and their results, the fairness rule, and each group's past shortfalls. Notes, stated needs and the checkpoint are not sent, but the results can hint at whether Boreal needs consecutive slots. Requests go out as soon as Nemotron is selected, before **Run the failure** is pressed.

`npm run dev` does not run the server route. The option is hidden there unless you set both variables, and then it falls back to the rules. The route is public, so add a rate limit for `/api/agent-move` before enabling it.

**NVIDIA's trial terms.** The hosted model is a preview that needs a preview-authorized key. Under the [NVIDIA API Trial Terms of Service](https://assets.ngc.nvidia.com/products/api-catalog/legal/NVIDIA%20API%20Trial%20Terms%20of%20Service.pdf), use without a subscription is for "internal testing and evaluation purposes, not in production" (section 1.4), and the service and its output may not be made available to others beyond that trial access (section 4.2). So do not enable this mode on a public site with a trial key. Terms can change, so check them first.

## Limitations

- The agents are deterministic rules, not AI models. In Nemotron mode a model picks some of their moves, but the rules still define which moves exist. They share the scoring rule and the offer helper, so they are not independent strategists.
- Privacy here means limiting what agents share. It is not cryptography. The research notes are fictional, have no effect on decisions, and can be read by anyone in the worker files and in this repository.
- The engine has the final say, so the agents cannot settle on a less fair schedule.
- Agents are assumed to state their needs truthfully.
- It covers this scenario only: three agents, six slots, slot 4 failing after slot 1.

## Demo script (about 2.5 minutes)

On a desktop-width window the negotiation appears beside the timeline. On narrower screens it is directly below it.

| Time | Show |
|---|---|
| 0:00 | The derived baseline: all three groups get a full result |
| 0:15 | **Run the failure**: slot 1 is spent, slot 4 goes offline, then Boreal's checkpoint is corrupted and its rule changes to two consecutive slots |
| 0:35 | The agents restate their needs. Atlas asks for 1–2, Boreal counters with 2–3, Cobalt accepts, Atlas concedes |
| 1:00 | The engine finds nothing fairer, and the validator passes it: Atlas limited, Boreal and Cobalt full |
| 1:10 | The fairness table: two ties, then past shortfalls decide, 2 against 1 |
| 1:30 | **Call Atlas full** and **Replay the original plan**: both rejected |
| 1:50 | The checkpoint what-if, which appears after the validated run: (3, 2, 3) against (3, 2, 2) |
| 2:10 | **Send it through the gate**: the note is blocked. Then the limitations: rule-based agents, no AI model in use, no real GPU |

Played without pausing, the run takes about 21 seconds. Use **Step** to talk through it.

## Deploy

```
npx vercel login
npx vercel deploy --prod
```

`vercel.json` holds the build settings and security headers. The page may connect only to its own site.

## Credits

| Material | Used for | Licence |
|---|---|---|
| [React and React DOM](https://react.dev/) | Interface | MIT |
| [Archivo](https://github.com/Omnibus-Type/Archivo), by The Archivo Project Authors, packaged by [Fontsource](https://fontsource.org/fonts/archivo) | Main typeface | SIL OFL 1.1 |
| [IBM Plex Mono](https://fontsource.org/fonts/ibm-plex-mono), by IBM, packaged by Fontsource | Code typeface | SIL OFL 1.1 |
| [Vite](https://vite.dev) and its [React plugin](https://github.com/vitejs/vite-plugin-react) | Build tools | MIT |
| [Vitest](https://vitest.dev) | Tests | MIT |
| [TypeScript](https://www.typescriptlang.org/) | Type checking | Apache 2.0 |
| [DefinitelyTyped](https://github.com/DefinitelyTyped/DefinitelyTyped) definitions for Node and React | Type checking | MIT |

The optional mode is written for [NVIDIA Nemotron 3.5 Decision 8B](https://build.nvidia.com/nvidia/nemotron-3.5-decision-8b), a third-party model hosted by NVIDIA. It is not included here, and none of its output is used or shown.
