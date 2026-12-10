![Animated 3D illustration of the RUET entrance gate on a glowing platform, with a turning gear and cycling status cards](https://raw.githubusercontent.com/SamaunRezvi/crack-ruet-mission-01-api/main/docs/readme-hero.svg)

<div align="center">

# RUET Mission 01 API

[![Live API](https://img.shields.io/badge/Live_API-2563EB?style=for-the-badge&logo=render&logoColor=white)](https://crack-ruet-mission-01-api.onrender.com/health)
[![Repository](https://img.shields.io/badge/Repository-0F172A?style=for-the-badge&logo=github&logoColor=white)](https://github.com/SamaunRezvi/crack-ruet-mission-01-api)
[![Overview](https://img.shields.io/badge/Overview-1E3A8A?style=for-the-badge)](#overview)
[![API Reference](https://img.shields.io/badge/API_Reference-1E3A8A?style=for-the-badge)](#api-reference)
[![Get Started locally](https://img.shields.io/badge/Get_Started_locally-F59E0B?style=for-the-badge&logoColor=0F172A)](#get-started-locally)

## Built in four hours. Checked against the spec.

Night Watch, the real time fraud rule engine of Byte City Bank, built for the online preliminary round of RUET Mission 01.

**SPOKEN RULES COMPILED** | **EXACT LEDGER** | **OUT OF ORDER SAFE** | **AUTO DEPLOY ON PUSH**

</div>

## Overview

Every event of a simulated banking night passes through `POST /decide`. The service puts the events of each night back in order, keeps the balances, holds and freezes, turns the risk desk's spoken English rules into exact rules, and returns the one correct decision in the HTTP response. Nights are isolated from each other and several run at the same time.

| | |
|---|---|
| Live API | https://crack-ruet-mission-01-api.onrender.com |
| Health check | `GET /health` returns HTTP 200 |
| Decisions | `POST /decide` |
| Repository | https://github.com/SamaunRezvi/crack-ruet-mission-01-api |
| Hosting | Render, redeployed on every push to `main` |

## Tech Stack

[![JavaScript, Node.js, GitHub](https://skillicons.dev/icons?i=js,nodejs,github&theme=dark)](https://skillicons.dev)

| Layer | Technology | Responsibility |
|---|---|---|
| Language | JavaScript (CommonJS) | All application code |
| Runtime | Node.js 20 or newer, developed on 22 | Event loop runs one night's events one at a time, so balances never race |
| HTTP | Built in `node:http` | Server, routing, timeouts, security headers |
| Dependencies | None | No third party package to audit or break |
| Rule compiler | Hand written parser | Spoken English rules to exact rules, no model or network call |
| Rule engine | Custom evaluator | Built-in facts, 49 history features, all comparison operators |
| State | In memory, one object per night | Balances, holds, freezes, history, stored responses |
| Ordering | Per night queue with gap timers | Late, duplicate and lost events |
| Testing | Built in `node:test` | Practice night replay, rule phrasing, ledger, ordering, HTTP errors |
| Source control | Git and GitHub | Small commits, one per change |
| Hosting | Render web service | Public HTTPS URL, health check on `/health`, deploy on push to `main` |
| Monitoring | UptimeRobot | Five minute health pings |

## Key Features

- Rule texts are compiled in process, so a rule update costs microseconds and the answer is repeatable
- 49 history features and 8 built-in facts, all computed from the night so far
- Events are processed strictly in seq order, a missing event is given up after the night's gap timeout
- A duplicate delivery gets exactly the first response, a changed payload gets 409
- Exact ledger: balances, holds, hold capacity per Dhaka hour, freezes and analyst verdicts
- Every documented error code, and an invalid event never takes its seq's turn
- Automated tests replay the practice night and check bursts, ordering and validation

## Security

- No runtime dependencies, so no third party package can introduce a vulnerability
- Security headers on every response (`nosniff`, frame denial, a locked down CSP, HSTS, `no-store`)
- Request bodies are read with a hard size cap and strict JSON parsing, giving 413 and the documented 400 errors instead of crashes
- Header and request timeouts against slow-connection attacks
- Unknown paths return 404 and wrong methods return 405 with an `Allow` header
- Unexpected errors return a generic 500, stack traces and internals never reach the client
- Malformed raw HTTP is answered with 400 and the server keeps running
- Secrets stay in environment variables, `.env` files are git-ignored

## Request Flow

```mermaid
sequenceDiagram
    participant Grader
    participant API
    participant Night

    Grader->>API: POST /decide with one event
    API->>API: Validate envelope and fields
    alt invalid input
        API-->>Grader: 400 with error code
    else valid input
        API->>Night: Queue by seq, give up lost slots
        Night->>Night: Frozen, funds, rules, hold capacity, freeze
        Night-->>API: Decision and new balance
        API-->>Grader: 200 with decision, facts, explanation
    end
```

## Decision Pipeline

```mermaid
flowchart TD
    A[Valid event in seq order] --> B{Money in?}
    B -- yes --> C[Credit the amount, APPROVE]
    B -- no --> D{Account frozen?}
    D -- yes --> E[DECLINE, ACCOUNT_FROZEN]
    D -- no --> F{Enough balance?}
    F -- no --> G[DECLINE, INSUFFICIENT_FUNDS]
    F -- yes --> H[Evaluate the live rules]
    H --> I{HOLD and hour capacity used up?}
    I -- yes --> J[APPROVE, HOLD_CAPACITY_EXCEEDED]
    I -- no --> K[Keep the rule decision]
    J --> L[Freeze if a matched DECLINE rule says so]
    K --> L
    L --> M[Apply the money effect, store the response]
```

## Rule Compiler

The risk desk sends every rule as spoken English. A small hand written compiler in `src/compile.js` and `src/lexicon.js` turns each text into an exact rule before the next event is processed. It uses no model and no network call, so the same text always gives the same rule.

| Spoken part | Compiled to |
|---|---|
| "decline it", "hold it for the analysts", "approve it" | the decision |
| "as an account takeover", "with no fraud reason" | the reason code |
| "and freeze the account" | the freeze flag |
| "don't check any further rules", "keep checking the rest" | the stop flag |
| "both ... and ...", "either ... or ...", "all of these: ...", "it is not the case that ..." | `all`, `any` and `not` groups |
| "50000 Taka or more", "no more than 3", "is one of ...", "contains any of these, ignoring case" | the comparison operator and value |
| "in the 10 minutes before this one", "including this one" | the window and the feature of the keyword table |

Anything the keyword table does not define reads a missing fact, so such a clause is false and never guessed.

## Project Layout

| Path | Purpose |
|---|---|
| `app.js`, `index.js` | HTTP server, routing, security headers, graceful shutdown |
| `src/decide.js` | Request handling, ordered queue per night, duplicates, lost events |
| `src/validate.js` | Field checks and the documented error codes |
| `src/session.js` | Ledger, holds, freezes, verdicts and the decision pipeline |
| `src/features.js` | History features of the keyword table |
| `src/evaluate.js` | Built-in facts, operators and rule evaluation |
| `src/compile.js`, `src/lexicon.js` | Spoken rules to exact rules |
| `*.test.js`, `test/fixtures` | Tests and the practice night |
| `scripts/replay.js` | Replays the practice night against any base URL |

## API Reference

| Endpoint | Notes |
|---|---|
| `GET /health` | Returns `{"status":"ok"}` with HTTP 200 |
| `POST /decide` | Takes one event and returns one decision as JSON |

`POST /decide` answers `200` with `decision` (`APPROVE`, `HOLD`, `DECLINE` or `ACK`), `reason_codes`, `matched_rules` and `actions`. Money events add `balance_after` and `explanation`, and events that reached the rule engine add `facts`.

| Status | Error | When |
|---|---|---|
| 400 | `MALFORMED_JSON` | The body is not a JSON object |
| 400 | `MISSING_FIELD` | A required field is absent or null |
| 400 | `INVALID_FIELD` | A field has the wrong type or an impossible value |
| 400 | `UNKNOWN_TYPE` | The event type is not known |
| 400 | `UNKNOWN_SESSION` | The session has no `SESSION_START` |
| 400 | `UNKNOWN_ACCOUNT` | The account is not in the night's accounts |
| 409 | `PAYLOAD_MISMATCH` | A seq arrives again with a different payload |
| 409 | `STALE_SEQ` | The night already moved past that seq |

## Get Started Locally

```bash
git clone https://github.com/SamaunRezvi/crack-ruet-mission-01-api.git
cd crack-ruet-mission-01-api
npm install
npm start
```

The server listens on `PORT` (default 3000).

```bash
npm test
node scripts/replay.js http://localhost:3000
```

`npm test` runs the rule phrasing, ledger, ordering and HTTP tests. The replay script sends the practice night to a running server and compares every answer with the expected one.

Try your own cases:

```bash
# what a spoken rule compiles to, and which parts are not in the keyword table
node scripts/compile.js "Hold it for the analysts as mule activity when the amount is 5000 Taka or more, and keep checking the rest."

# send a night of events in order and print every answer
node scripts/send.js http://localhost:3000 examples/edge-night.json
```

`examples/edge-night.json` covers a hold, a used up hold capacity, a freeze, a frozen account, money in to a frozen account, a duplicate, a changed payload and the 400 errors. Copy it and change any event to test another case.

### Environment Variables

| Variable | Description |
|---|---|
| `PORT` | Port to listen on, set by the host |

## License

Released under the MIT License. See [LICENSE](LICENSE).

## AI tools used

Claude Code - Employed for implementation support, automated testing and code review.

<div align="center">

**RUET MISSION 01 API**

Spec driven backend, tested and deployed in one evening

[Open the live API](https://crack-ruet-mission-01-api.onrender.com/health) | [Back to top](#ruet-mission-01-api)

</div>
