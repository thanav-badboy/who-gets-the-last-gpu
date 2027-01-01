# Who Gets the Last GPU?

HackOrbit'27, PS05. Three research agents share one **simulated** GPU for six one-hour slots. After slot 1, slot 4 goes offline and the agents renegotiate what is left without revealing their private notes.

No real GPU is provisioned, no workload runs, and no API key or external service is needed.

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
Atlas worker    Boreal worker    Cobalt worker     private state stays here
      └────── disclosure gate (both ends) ──────┘
                      coordinator
             ┌────────────┴────────────┐
      fairness engine         independent validator
```

| Path | Role |
|---|---|
| `src/agents/` | One module and one Web Worker per agent, plus the shared turn policy |
| `src/protocol/messages.ts` | Message types and the disclosure gate |
| `src/coordinator/` | Turn-taking, offer checks and the append-only log |
| `src/engine/` | Feasibility, scoring and exhaustive search |
| `src/validator/` | Separate rules and search, with zero imports |
| `src/ui/` | Interface and playback of the log |

**Negotiation.** An agent opens with the schedule that is best for itself. A counteroffer must be better for its author and strictly fairer by the public score, so talks always end. Messages are computed when you run them, not stored. Changing who speaks first changes the conversation. If agents settle below the optimum, the engine reopens talks with a fairer schedule.

**Validator.** It imports nothing, holds its own copy of the rules, and searches all 256 raw assignments with bitmasks. The engine searches 54 feasible schedules by combining agent bundles. Tests check that both agree on every feasible schedule.

**Privacy.** Messages are rebuilt from an allowlist of fields, and no field accepts free text. Tests search all traffic for private markers. The deployed page's security policy also blocks outgoing connections from scripts.

## Limitations

- Privacy here means data minimisation and isolation, not cryptography. The fictional notes ship in the worker files, so anyone can read them in the page source.
- Agents are assumed to disclose needs truthfully. The validator catches a false claim about this fixed scenario, but not strategic behaviour in general.
- Agents use deterministic policies, not a language model.
- It covers this scenario only: three agents, six slots, slot 4 failing after slot 1.

## Demo script (about 2.5 minutes)

| Time | Show |
|---|---|
| 0:00 | The derived baseline: everyone gets a full result |
| 0:20 | **Run the failure**: slot 4 goes offline and Boreal now needs consecutive slots |
| 0:45 | Atlas asks for 1–2, Boreal counters with 2–3, Atlas concedes |
| 1:10 | The fairness table: two ties, then past shortfalls decide |
| 1:35 | **Call Atlas full** and **Replay the original plan**: both rejected |
| 1:55 | The checkpoint what-if |
| 2:15 | The blocked note, limitations and close |

## Deploy

```
npx vercel login
npx vercel deploy --prod
```

`vercel.json` holds the build settings and security headers.
