# RefundFlow

Cognitive process automation for refund requests, designed for IBM watsonx.

> **Fictional demo data.** The company, customers, orders and policy are invented for this project. No real payments are made.

A small e-commerce company handles refund requests by hand. RefundFlow is designed to automate the repetitive steps, use AI to read requests and draft replies, and leave every decision to a person.

## Status

| Phase | State |
|---|---|
| 0. Design | Done |
| 1. Backend API, policy rules, approval gate | Done, [live](https://refundflow-watsonx-api.onrender.com/health) |
| 2. watsonx.ai (Granite): extraction, classification, drafts | Done |
| 3. Customer chat | **Live**: [demo page](https://refundflow-watsonx-api.onrender.com) with an embedded Orchestrate agent ([details](docs/customer-chat.md)) |
| 4. watsonx Orchestrate | **Live**: the Refund Ops Agent prepares cases and finishes approved ones ([details](docs/orchestrate.md)) |
| 5. Agent Assist dashboard | **Live** at [/staff](https://refundflow-watsonx-api.onrender.com/staff/), staff sign-in needed ([details](docs/dashboard.md)) |
| 6. Evaluation | AI steps [measured on 40 requests](EVALUATION.md). Manual comparison not done yet |

IBM services connected so far: watsonx.ai and watsonx Orchestrate (30-day trial). IBM offers this account no usable watsonx Assistant plan, so the customer chat is a watsonx Orchestrate agent instead.

**What runs the demo today:** both agents run in watsonx Orchestrate, on GPT-OSS 120B because no Granite model is offered there. Granite, through watsonx.ai, reads each request and drafts the reply. A person asks the Refund Ops Agent to work on a case; it does not start by itself. The planned local fallback is not built, so both agents stop when the trial ends, about 28 January 2027.

## Run it locally

You need Node.js 24.9 or later and Docker.

1. Copy `.env.example` to `.env`. Fill in the two API keys, `SESSION_SECRET` and the two demo passwords. Without the IBM values the API still runs, with its AI steps switched off.
2. Start the database, install, seed and run:

```bash
docker compose up -d --wait
cd backend
npm install
npm run seed
npm --prefix ../dashboard install
npm --prefix ../dashboard run build
npm start
```

The customer page is at http://localhost:3000, with the API spec at `/openapi.json`. The staff dashboard is at http://localhost:3000/staff/. Sign in as `agent` or `manager` with the passwords you chose.

Order dates are set relative to the day you seed, so they age. To start again with fresh dates, deleting all data: `ALLOW_DB_RESET=true npm run seed -- --reset`.

With the IBM values set, `npm run ai:check` sends a few invented messages to Granite.

Run the tests with `npm test`. They need the database running and use a separate `refundflow_test` database.

![Case view in the Agent Assist dashboard](docs/images/dashboard-case.jpg)

## Design

- [Process maps](docs/process-maps.md): how refunds work today and how they will work
- [Architecture](docs/architecture.md): which IBM service does what, safety controls, and fallbacks
- [Customer chat](docs/customer-chat.md): the demo page and the Orchestrate agent
- [Refund Ops Agent](docs/orchestrate.md): the staff agent, its test results and problems found
- [Agent Assist dashboard](docs/dashboard.md): what staff see, and how the metrics are counted
- [Cloud setup](docs/setup.md): hosting the backend and database
- [IBM Cloud setup](docs/ibm-setup.md): accounts, plans and environment variables
- [Refund policy](policy.md): the rules the backend applies

## Evaluation

On 40 invented requests, 38 got the expected policy result, no draft broke the policy, and none of 8 manipulation attempts worked. Mixed Hindi and Telugu requests were weakest, at 6 of 8. See [EVALUATION.md](EVALUATION.md) for the mistakes and limits.

## Principles

- Rules in code check the policy. The language model only recommends.
- Prompts are versioned in [`/prompts`](prompts/README.md), and code checks every draft before a person sees it.
- A person approves or rejects every case.
- Each AI suggestion and human decision is logged.
- This README states which IBM services the demo actually uses.
