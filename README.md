# Who Gets the Last GPU?

HackOrbit'27, PS05. Three rule-based agents share one **simulated** GPU for six one-hour slots. After slot 1, slot 4 goes offline and Boreal's checkpoint is corrupted. The agents renegotiate what is left without showing each other their private notes.

No real GPU is provisioned, no workload runs, and no API key or external service is needed. **There is no AI model in this project:** the agents follow fixed rules.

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
| `src/protocol/messages.ts` | Message types and the disclosure gate |
| `src/coordinator/` | Turn-taking, the round limit, checking objections, and the append-only log |
| `src/engine/` | Feasibility, scoring and exhaustive search |
| `src/validator/` | Separate rules and search, with zero imports |
| `src/ui/` | Interface, playback of the log, and the what-if comparison |

**Two disruptions.** Slot 4 goes offline. Boreal could originally pause and resume, so any two of its slots gave a full result. After the corruption, it needs two consecutive slots.

**Negotiation.** Each agent rejects offers that cannot happen, using its own check, and otherwise accepts, concedes or counters. A counteroffer must be better for its author and fairer by the public score. An objection only counts if it is true. Messages are computed when you run them, and changing who speaks first changes the conversation.

**How independent the agents are.** Each agent runs separately, holds its own constraints and checks offers with its own code. Their bargaining is not meaningfully different: all three ask for the best result their own slots allow, then use the same helper to find the fairest way to share the rest. That helper is a small exhaustive search. One generic agent given the same public constraints would bargain almost identically. Boreal's checkpoint is the only private fact that affects a decision.

**Agreement.** The agents are credited with a result only if all three validly agree to the same offer, by making it, accepting it or conceding to it. Refused and malformed messages never count as agreement.

**Authority.** Within a run, the engine derives the baseline first, and searches for the post-failure answer only after the agents have finished. It then confirms their agreement, overrules it, or decides if there is none. With the supplied agents, this scenario ends in agreement on the best schedule. Talks stop after 24 turns at most.

**What-if comparison.** The page solves both checkpoint scenarios separately from the talks. It does so only once a run has passed validation, and shows them only if the validator accepts both.

**Validator.** It imports nothing, holds its own copy of the rules, and searches all 256 raw assignments with bitmasks. A result is shown as settled only after it passes. If it fails, the page says so, gives the reason, and shows no fairness explanation.

**What tamper detection covers.** The validator rejects schedules that break a rule, misstate a result, or are less fair than the best one. It checks the schedule, not the agents' honesty: a false statement that leaves the schedule and results unchanged is not detected.

**Privacy.** Messages between agents are rebuilt from an allowlist of fields, and no field accepts free text. Agents withhold their notes, the reason a requirement changed, and their fallback preferences from each other. The audience is told about the checkpoint, because the page sets it.

## Limitations

- The agents are deterministic rules, not AI models. They share the scoring rule and the offer helper, so they are not independent strategists.
- Privacy here means limiting what agents share. It is not cryptography. The research notes are fictional, have no effect on decisions, and can be read by anyone in the worker files and in this repository.
- The engine has the final say, so the agents cannot settle on a less fair schedule.
- Agents are assumed to state their needs truthfully.
- It covers this scenario only: three agents, six slots, slot 4 failing after slot 1.

## Demo script (about 2.5 minutes)

| Time | Show |
|---|---|
| 0:00 | The derived baseline: everyone gets a full result |
| 0:20 | **Run the failure**: slot 4 goes offline, then Boreal's checkpoint is corrupted and its rule changes |
| 0:45 | Atlas asks for 1–2, Boreal counters with 2–3, Atlas concedes |
| 1:10 | The result passes validation, then the fairness table: two ties, then past shortfalls decide |
| 1:35 | **Call Atlas full** and **Replay the original plan**: both rejected |
| 1:55 | The checkpoint what-if, which appears after the validated run |
| 2:15 | The blocked note, limitations and close |

## Deploy

```
npx vercel login
npx vercel deploy --prod
```

`vercel.json` holds the build settings and security headers.
