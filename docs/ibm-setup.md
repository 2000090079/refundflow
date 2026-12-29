# IBM Cloud setup

You create every account and key yourself. Put values in `.env` only. Checked 29 December 2026; confirm the terms on the sign-up screen, including whether a card is required, since IBM's pages did not state it.

## What to sign up for, and when

| Order | Service | Plan | When | Link |
|---|---|---|---|---|
| 1 | IBM Cloud account | Free to create | Now | [Register](https://cloud.ibm.com/registration) |
| 2 | watsonx Assistant | Lite, if offered | Now: only check whether it can be created | [Catalogue](https://cloud.ibm.com/catalog/services/watsonx-assistant) |
| 3 | watsonx.ai Studio and Runtime | Lite: 300,000 tokens a month, 2 requests a second | Before Phase 2 | [watsonx](https://dataplatform.cloud.ibm.com/registration/stepone?context=wx) |
| 4 | watsonx Orchestrate | 30-day trial | **Not yet.** After Phase 2, just before Phase 3 | [Trial](https://www.ibm.com/account/reg/signup?formid=urx-54418), from the [pricing page](https://www.ibm.com/products/watsonx-orchestrate/pricing) |

Avoid the paid Orchestrate plans: the cheapest, Essentials, is listed from US$578 a month.

## 1. Check watsonx Assistant

Open the catalogue link while signed in and note:

- Can you create an instance?
- Which plans are offered, and is Lite one of them?

If only paid plans appear, stop there. The design has a fallback.

**Result, 29 December 2026:** this account is offered only the enterprise plan, so the customer chat will use an Orchestrate agent instead (`CUSTOMER_CHAT_MODE=orchestrate_chat`).

## 2. watsonx.ai

1. Choose **Frankfurt** as the region. Granite 4 was not available in Mumbai, and creating the Runtime service in Dallas failed.
2. Create a project. If asked for storage, choose a free Cloud Object Storage plan.
3. In the project, open **Manage > Services & integrations** and associate the watsonx.ai Runtime instance.
4. Copy the project ID from **Manage > General**.
5. Create an API key at [IBM Cloud API keys](https://cloud.ibm.com/iam/apikeys).

| Variable | Value |
|---|---|
| `WATSONX_API_KEY` | Your IBM Cloud API key |
| `WATSONX_PROJECT_ID` | Your project ID |
| `WATSONX_URL` | `https://eu-de.ml.cloud.ibm.com` for Frankfurt |
| `WATSONX_MODEL_ID` | `ibm/granite-4-h-small` |

## 3. Customer chat

Only if step 1 worked. The values come from the web chat embed snippet. They are visible in the browser by design, so they are not secrets.

| Variable | Value |
|---|---|
| `CUSTOMER_CHAT_MODE` | `assistant`, `orchestrate_chat` or `local` |
| `WATSONX_ASSISTANT_INTEGRATION_ID` | From the embed snippet |
| `WATSONX_ASSISTANT_REGION` | From the embed snippet |
| `WATSONX_ASSISTANT_SERVICE_INSTANCE_ID` | From the embed snippet |
| `ASSISTANT_API_KEY` | A random key you generate; also entered in the custom extension |

## 4. watsonx Orchestrate

In Orchestrate, open the user icon, then **Settings > API details**.

| Variable | Value |
|---|---|
| `ORCHESTRATION_MODE` | `orchestrate` or `local` |
| `WXO_INSTANCE_URL` | Service instance URL |
| `WXO_API_KEY` | Key generated on the same page |
| `ORCHESTRATOR_API_KEY` | A random key you generate; also entered in the Orchestrate connection |

## 5. No IBM account needed

| Variable | Value |
|---|---|
| `DATABASE_URL` | Local or hosted PostgreSQL |
| `PUBLIC_BASE_URL` | Public HTTPS address of the backend |
| `SESSION_SECRET` | A random value you generate |

Generate each random value with:

```bash
openssl rand -hex 32
```

## Token budget

Planning estimate, to be replaced by measured use in Phase 2: about 2,000 tokens a case across extraction, classification and drafting. A 40-case evaluation would then use about 80,000 tokens, so the free allowance covers roughly three full runs a month with some left for the demo.
