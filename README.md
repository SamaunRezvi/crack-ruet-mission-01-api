![Animated 3D illustration of the RUET entrance gate on a glowing platform, with a turning gear and cycling status cards](https://raw.githubusercontent.com/SamaunRezvi/crack-ruet-mission-01-api/main/docs/readme-hero.svg)

<div align="center">

# RUET Mission 01 API

[![Live API](https://img.shields.io/badge/Live_API-2563EB?style=for-the-badge&logo=render&logoColor=white)](https://ruet-mission-01-api.onrender.com/health)
[![Repository](https://img.shields.io/badge/Repository-0F172A?style=for-the-badge&logo=github&logoColor=white)](https://github.com/SamaunRezvi/crack-ruet-mission-01-api)
[![Overview](https://img.shields.io/badge/Overview-1E3A8A?style=for-the-badge)](#overview)
[![API Reference](https://img.shields.io/badge/API_Reference-1E3A8A?style=for-the-badge)](#api-reference)
[![Get Started locally](https://img.shields.io/badge/Get_Started_locally-F59E0B?style=for-the-badge&logoColor=0F172A)](#get-started-locally)

## Built in four hours. Checked against the spec.

Backend API for the online preliminary round of the RUET Mission 01 competition.

**EXACT SPEC CONTRACT** | **EDGE CASE HANDLING** | **FAST RESPONSES** | **AUTO DEPLOY ON PUSH**

</div>

## Overview

The round gives every team an API specification at 6:00 PM. This service implements it, runs on a public HTTPS URL, and is graded by an automated suite of public and hidden test cases that check correctness, edge cases, error handling and response time.

| | |
|---|---|
| Live API | https://ruet-mission-01-api.onrender.com |
| Health check | `GET /health` returns HTTP 200 |
| Repository | https://github.com/SamaunRezvi/crack-ruet-mission-01-api |
| Hosting | Render, redeployed on every push to `main` |

## Tech Stack

[![Node.js, GitHub](https://skillicons.dev/icons?i=nodejs,github&theme=dark)](https://skillicons.dev)

| Layer | Technology | Responsibility |
|---|---|---|
| Runtime | Node.js | HTTP server and routing |
| Testing | `node:test` | Contract and edge case tests |
| Hosting | Render | Public HTTPS URL, deploy on push |
| Monitoring | UptimeRobot | Five minute health pings |

## Key Features

- Field names and status codes follow the specification exactly
- Consistent JSON error body for every failure, including unknown routes
- Input validation on every endpoint before any work is done
- Automated tests run against the local server and the live URL
- Every push to `main` goes live in about thirty seconds

## Security

- No runtime dependencies, so no third party package can introduce a vulnerability
- Security headers on every response (`nosniff`, frame denial, a locked down CSP, HSTS, `no-store`)
- Request bodies are read with a hard size cap, a content type check and strict JSON parsing, giving 413, 415 and 400 instead of crashes
- Header and request timeouts against slow-connection attacks
- Unknown paths return 404 and wrong methods return 405 with an `Allow` header
- Unexpected errors return a generic 500, stack traces and internals never reach the client
- Malformed raw HTTP is answered with 400 and the server keeps running
- Secrets stay in environment variables, `.env` files are git-ignored

## Request Flow

```mermaid
sequenceDiagram
    participant Client
    participant API
    participant Store

    Client->>API: HTTPS request with JSON body
    API->>API: Validate fields, types and rules
    alt invalid input
        API-->>Client: 4xx with JSON error
    else valid input
        API->>Store: Read or write
        Store-->>API: Result
        API-->>Client: 2xx with JSON body
    end
```

## API Reference

| Endpoint | Notes |
|---|---|
| `GET /` | Service name and status |
| `GET /health` | Returns `{"status":"ok"}` with HTTP 200 |

The full endpoint list is added here once the problem statement is released.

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
```

### Environment Variables

| Variable | Description |
|---|---|
| `PORT` | Port to listen on, set by the host |

## AI tools used

Claude Code - Employed for implementation support, automated testing and code review.

<div align="center">

**RUET MISSION 01 API**

Spec driven backend, tested and deployed in one evening

[Open the live API](https://ruet-mission-01-api.onrender.com/health) | [Back to top](#ruet-mission-01-api)

</div>
