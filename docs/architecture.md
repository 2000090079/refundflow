# Architecture

> The company, its customers and its orders are fictional demo data. No real money moves: a "refund" is a database record.

## Overview

```mermaid
flowchart LR
    Customer([Customer]) --> Chat[Customer demo page<br/>embedded Orchestrate agent]
    Staff([Support agent<br/>and manager]) --> Dash[Agent Assist dashboard<br/>React]

    subgraph IBM[IBM watsonx]
        Chat
        WXO[watsonx Orchestrate<br/>Refund Ops Agent]
        WXAI[watsonx.ai<br/>Granite]
    end

    subgraph Backend[RefundFlow backend: Node.js and Express]
        API[REST API<br/>OpenAPI 3.0]
        Rules[Policy rules<br/>plain code]
        Gate[Human approval gate]
        Audit[Audit log]
    end

    DB[(PostgreSQL)]

    Chat -- imported tools --> API
    WXO -- imported skills --> API
    Dash --> API
    API -- extract, classify, draft --> WXAI
    API --> Rules
    API --> Gate
    API --> Audit
    Backend --> DB
```

## What each part does

| Part | Role | What it must not do |
|---|---|---|
| **Customer chat agent** in watsonx Orchestrate (User Assist) | Customer chat: collects the request, answers policy questions, shows case status | Promise or decide a refund |
| **watsonx.ai with Granite** | Extracts fields, classifies the reason, drafts replies | Decide eligibility |
| **watsonx Orchestrate** | Refund Ops Agent: calls the skills in order and hands the prepared case to a person | Approve a case |
| **Agent Assist dashboard** (React) | Shows the case, extracted data, policy result, recommendation and draft; records the decision | Hide the deciding rule |
| **Backend** | Orders, cases, policy rules, approval gate, audit log | Trust input from any model |

"Agent Assist" here is a custom dashboard, not a separate IBM product. See [Agent Assist dashboard](dashboard.md).

## One case, end to end

This is the full design. Today a person asks the Orchestrate agent to prepare or finish a case; the backend's "Start case" and "Continue case" calls are not built. See [Refund Ops Agent](orchestrate.md).

```mermaid
sequenceDiagram
    actor C as Customer
    participant W as Customer chat
    participant B as Backend
    participant G as Granite
    participant O as Orchestrate agent
    actor H as Support agent

    C->>W: Describes the problem
    W->>B: POST /cases
    B->>G: Extract and classify
    G-->>B: JSON, validated with zod
    B->>O: Start case
    O->>B: lookupOrder
    O->>B: checkRefundPolicy
    B-->>O: Result and deciding rule
    O-->>B: Case prepared
    B->>G: Draft reply from the policy result
    B-->>H: Case awaits approval
    H->>B: Approve, edit, reject or escalate
    B->>B: Record decision, open the gate
    B->>O: Continue case
    O->>B: createRefund (if approved), notifyCustomer
    B-->>C: Reply shown in the demo page
```

## Keeping a human in control

Prompt instructions alone cannot guarantee this, so the backend enforces it:

1. **Separate credentials.** Orchestrate and the chat each have their own API key. Neither can record a decision; that needs a signed-in person.
2. **Approval gate.** `POST /refunds` and `POST /notifications` return `409` unless the case has a matching human decision. A model that is talked into calling `createRefund` gets an error.
3. **Personal access to the staff agent.** Each person adds the Orchestrate key to their own account, so a public chat token cannot use the staff skills.
4. **Manager limit.** Above ₹5,000 only a manager's decision opens the gate.
5. **Amount comes from the order.** Callers cannot choose the refund amount.
6. **One refund per case**, enforced by a database constraint.
7. **Draft check.** Code rejects a draft that promises a refund when the policy result does not allow one, and a fixed template is used instead.

## API and skills

| Skill (`operationId`) | Endpoint | Allowed callers |
|---|---|---|
| `lookupOrder` | `GET /orders/{id}` | Orchestrator, staff |
| `checkRefundPolicy` | `POST /policy/check` | Orchestrator, staff |
| `createRefund` | `POST /refunds` | Orchestrator, staff; gated |
| `escalateToManager` | `POST /escalations` | Orchestrator, staff |
| `notifyCustomer` | `POST /notifications` | Orchestrator, staff; gated |
| `createCase` | `POST /cases` | Chat |
| `getCaseStatus` | `GET /cases/{id}/status` | Chat, with matching email |
| `listCases` | `GET /cases` | Staff |
| `getCase` | `GET /cases/{id}` | Staff |
| `updateCase` | `PATCH /cases/{id}` | Staff; records decisions |
| `analyseCase` | `POST /cases/{id}/analysis` | Staff; also runs by itself for new cases |
| `draftReply` | `POST /cases/{id}/draft` | Staff |
| `askCustomer` | `POST /cases/{id}/question` | Staff |
| `getMetrics` | `GET /metrics` | Staff |
| `login` | `POST /auth/login` | Anyone; limited to 10 attempts per 15 minutes |

`GET /cases/{id}/status` is added to the original endpoint list so the "Check refund status" action never exposes the full case. The chat asks for the order email as well as the ID, because an order ID alone is easy to guess.

Orchestrate's import rules shape the spec: OpenAPI **3.0** (not 3.1), exactly one fixed server URL, JSON in and out, and an `operationId` and description on every endpoint. Synchronous tools time out at 40 seconds. The backend serves a separate spec for each caller, holding only its own skills: `/openapi/orchestrate.json` and `/openapi/assistant.json`.

A customer answers a question through `POST /public/cases/{id}/details`, which works only while a question is waiting.

`notifyCustomer` stores the message and shows it on the demo page. It sends no real email.

## Policy rules

The rules are written in [policy.md](../policy.md) and stored as data in `backend/src/policy/rules.json`. They run in order and the first match decides. A missing reason or item condition returns "needs information" instead of a guess.

A refund needs both the rules and a person: nobody, including a manager, can approve a case the rules refuse.

## watsonx.ai details

- **Model:** `ibm/granite-4-h-small`, the only Granite chat model IBM currently lists as pay-per-token. Older Granite 3 instruct models were withdrawn from that tier in February 2026, so the model ID stays in configuration.
- **Region:** Frankfurt. The model was not in the Mumbai, Tokyo or Toronto catalogues when checked.
- **API:** the chat endpoint. The older text generation endpoint is scheduled for removal in March 2027.
- **Confidence:** the model's own confidence is unreliable, and IBM no longer returns token probabilities for shared models. The dashboard shows high, medium or low from checks in code: does the value appear in the message, does the order exist, did the first response pass validation?
- **Blanks only:** extracted values fill empty fields. They never replace what the customer chose or staff corrected. An order ID, or the condition "unopened", is used only if the customer's own words support it.
- **Drafts:** the draft prompt never contains the customer's message, so a message cannot steer the reply. If a draft fails the safety check twice, or watsonx.ai is down, fixed text is used.
- **Languages:** Hindi and Telugu are not on IBM's supported list for this model. Mixed-language requests got the expected policy result in 6 of 8 tests. See [Evaluation](../EVALUATION.md).
- **Photos:** shown to the human reviewer only. No model analyses them.

## Data and privacy

Tables: `orders`, `cases`, `case_photos`, `policy_rules`, `ai_suggestions`, `decisions`, `refunds`, `escalations`, `notifications`, `audit_log`, `staff_users`.

- `audit_log` is append-only and stores who acted, what happened, when, and the prompt version.
- Application logs hold case IDs and message lengths, never the message text.
- Customer text is passed to the model as marked data, separate from instructions. The approval gate is the real protection against prompt injection.

## Fallback plan

Each IBM service sits behind a small interface chosen by an environment variable, so a missing service does not block the rest.

### Orchestrate: `ORCHESTRATION_MODE`

| Mode | What runs the case |
|---|---|
| `orchestrate` | The Refund Ops Agent in watsonx Orchestrate, using skills imported from the OpenAPI spec |
| `local` | A Node.js loop that sends Granite the same skills as tools, runs the calls it asks for, and stops at the approval gate |

The demo uses `orchestrate`. The local loop is **not built yet**, and nothing reads this setting so far. It will build its tool list from the same OpenAPI file, call the same endpoints with the same key, and have a step limit.

### Customer chat: `CUSTOMER_CHAT_MODE`

IBM's release notes of 20 September 2026 say creating new watsonx Assistant instances is "now limited" and point new users to Orchestrate. They do not say who can still create one. This project's account is offered only an enterprise plan, so option 2 is the one in use:

| Order | Mode | Used when |
|---|---|---|
| 1 | `assistant` | An account can create a watsonx Assistant instance. Not built, because this one cannot |
| 2 | `orchestrate_chat` | An Orchestrate agent is embedded as the web chat instead |
| 3 | `local` | Neither is available; a plain form, with Granite reading the request after it is sent |

There is therefore no Assistant JSON to export. `/watsonx-assistant` holds a note explaining why, and the agent definition is in `/watsonx-orchestrate`.

### Honesty rule

The README will state which mode the live demo and video use, and which services were tried and did not work. The metrics page shows the model and the customer chat mode in use. watsonx Assistant or Orchestrate is not claimed as used unless it was.

## Risks

| Risk | Plan |
|---|---|
| Assistant cannot be created | Check the catalogue now; fall back as above |
| Orchestrate trial lasts 30 days | Start it only when Phases 1 and 2 work, and do Phases 3 and 4 inside the window. Save screenshots, exports and video |
| IBM's cloud cannot reach `localhost` | Deploy the backend at the end of Phase 1 instead of waiting for Phase 7 |
| Render's free service sleeps after 15 idle minutes and takes about a minute to wake, longer than the 40-second Orchestrate and 48-second Assistant limits | An uptime monitor keeps it awake; use a paid plan if that proves unreliable |
| Render deletes free databases about 30 days after creation, plus a 14-day grace period | Host PostgreSQL on Neon's free plan instead |
| Free tier: 300,000 tokens a month, 2 requests a second | Queue requests, cache evaluation responses, log token use |
| Orchestrate's command-line kit needs Python 3.11 | Use the web interface for import. If it cannot do the import, installing the kit is your decision; no Python enters the repo |
| Assistant or Orchestrate cannot take photo uploads | Upload on the demo page and link the photo to the case |

## Sources

Checked 29 December 2026.

- [watsonx Assistant release notes](https://cloud.ibm.com/docs/watson-assistant?topic=watson-assistant-watson-assistant-release-notes)
- [Orchestrate OpenAPI tools](https://developer.watson-orchestrate.ibm.com/tools/create_openapi_tool.md)
- [Orchestrate installation](https://developer.watson-orchestrate.ibm.com/getting_started/installing.md)
- [watsonx.ai models](https://www.ibm.com/docs/en/SSYOK8/wsj/analyze-data/fm-models.html) and [model lifecycle](https://www.ibm.com/docs/en/SSYOK8/wsj/analyze-data/fm-model-lifecycle.html)
- [watsonx.ai Runtime plans](https://www.ibm.com/docs/en/SSYOK8/wsj/getting-started/wml-plans.html)
- [Render free plan](https://render.com/docs/free) and [Neon free plan](https://neon.com/faqs/free-plan-limits-and-quotas)
- [What's new in watsonx](https://www.ibm.com/docs/en/watsonx/saas?topic=watsonx-whats-new)
