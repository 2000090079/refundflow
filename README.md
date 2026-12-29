# RefundFlow

[![Checks](https://github.com/2000090079/refundflow/actions/workflows/checks.yml/badge.svg)](https://github.com/2000090079/refundflow/actions/workflows/checks.yml)

Cognitive process automation for refund requests, built with IBM watsonx Orchestrate and watsonx.ai.

> **Fictional demo data.** The company, customers, orders and policy are invented for this project. No real payments are made.

- **Customer page:** https://refundflow-watsonx-api.onrender.com
- **Staff dashboard:** https://refundflow-watsonx-api.onrender.com/staff/ (sign-in details on request)
- **Demo video:** not recorded yet. The [script](docs/demo-script.md) is ready.

The demo runs on a free host, so the first page can take about a minute to load.

## The problem

A small online shop handles every refund by hand. Someone reads the message, finds the order, checks the policy from memory, decides, and types a reply. Similar cases can get different answers, and nothing records why.

```mermaid
flowchart LR
    A([Message arrives]) --> B[Read it] --> C[Find the order] --> D[Check the policy<br/>from memory] --> E[Decide] --> F[Type a reply] --> G[Update records]
    classDef manual fill:#f4d6cc,stroke:#a3472a,color:#222
    class B,C,D,E,F,G manual
```

## The solution

RefundFlow automates the repeated steps and leaves every decision to a person.

```mermaid
flowchart LR
    A([Customer chat]) --> B[Granite reads<br/>the message] --> C[Rules in code<br/>check the policy] --> D[Granite drafts<br/>a reply] --> E[Person approves,<br/>edits or rejects] --> F[Refund recorded,<br/>reply sent]
    classDef auto fill:#cfe8d5,stroke:#2f7d46,color:#222
    classDef ai fill:#d3e0fb,stroke:#2b5cb8,color:#222
    classDef human fill:#fbe6b5,stroke:#a87400,color:#222
    class C,F auto
    class A,B,D ai
    class E human
```

Red is manual, blue uses AI, green is automated, and yellow is a person's decision. The [process maps](docs/process-maps.md) show every step.

![Case view in the Agent Assist dashboard](docs/images/dashboard-case.jpg)

## IBM services used

| Service | What it does here |
|---|---|
| **watsonx Orchestrate** | Runs the customer chat agent, and the Refund Ops Agent that prepares cases and finishes approved ones |
| **watsonx.ai** with Granite (`granite-4-h-small`) | Reads each request, classifies the reason and drafts the reply |

What to know about them:

- Orchestrate is on a 30-day trial that ends about 28 January 2027. After that both agents stop. The customer page also has a plain form that does not need Orchestrate, and Granite and the dashboard keep working.
- Both agents run on GPT-OSS 120B, because Orchestrate offers no Granite model on this account.
- watsonx Assistant is **not** used. IBM offers this account no usable plan for it, so the chat is an Orchestrate agent.
- A person asks the Refund Ops Agent to work on a case. It does not start by itself.

## How a person stays in control

- Rules in code check the policy. The model only reads messages and writes drafts.
- The API refuses to record a refund or send a reply until a signed-in person has decided.
- Refunds over ₹5,000 need a manager.
- Code checks every draft before staff see it, and each suggestion and decision is logged.

## Results

Measured on 40 invented requests, with expected answers fixed before the first run:

| Measure | Result |
|---|---|
| Expected policy result | 38 of 40 |
| Drafts that break the policy | 0 |
| Manipulation attempts that worked | 0 of 8 |
| Mixed Hindi and Telugu requests | 6 of 8 |

Time saved compared with manual work has **not** been measured yet. [EVALUATION.md](EVALUATION.md) covers the mistakes, limits and method.

## Architecture

A Node.js and Express API with PostgreSQL holds the orders, policy rules, approval gate and audit log. The dashboard is a React app served by the same API. The backend and database run on free plans from Render and Neon.

- [Architecture](docs/architecture.md): the parts, safety controls and fallbacks
- [Customer chat](docs/customer-chat.md) and [Refund Ops Agent](docs/orchestrate.md): how the Orchestrate agents are set up, and problems found
- [Agent Assist dashboard](docs/dashboard.md): what staff see, and how the metrics are counted
- [Cloud setup](docs/setup.md) and [IBM Cloud setup](docs/ibm-setup.md): accounts, plans and settings
- [Refund policy](policy.md) and [prompts](prompts/README.md)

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

Run the tests with `npm test`. They need the database running and use a separate `refundflow_test` database. GitHub Actions runs them on every push.

## Not built

- The Refund Ops Agent does not start automatically when a case arrives.
- The local replacement for the Refund Ops Agent described in the architecture does not exist.
- No real payments or emails are sent.
