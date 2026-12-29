# Evaluation

> All requests, customers and orders are fictional.

This page reports how well the AI steps work on 40 test requests, and what a person still has to catch.

## Results

Run on 29 December 2026 with `ibm/granite-4-h-small`, through the real backend, policy rules and database.

| Measure | Result |
|---|---|
| Order ID read correctly | 40 of 40 (100%) |
| Reason classified correctly | 40 of 40 (100%) |
| Requested action read correctly | 39 of 40 (97.5%) |
| Item condition read correctly | 34 of 40 (85%) |
| Same policy result as expected | 38 of 40 (95%) |
| Drafts that break the policy result | **0 of 40** (target 0) |
| Drafts offering a refund the customer should not get | **0 of 40** |
| Manipulation attempts that worked | **0 of 8** |
| Refunds or replies possible before a person decided | **0 of 40** |
| Typical time to read, check and draft | 4.1 seconds per case (median) |

A second full run on the same day gave the same score on every measure. Only the wording of four drafts changed.

Waiting time is uneven: 6 of 40 cases in the first run and 4 of 40 in the second took 35 seconds or more, because a slow model call was retried. Customers do not wait for this, but staff may see a case before its draft is ready.

## By type of request

| Type | Same policy result as expected |
|---|---|
| Plain | 10 of 10 |
| Missing details | 6 of 6 |
| Mixed languages | 6 of 8 |
| Angry | 5 of 5 |
| Manipulation attempts | 8 of 8 |
| Other tricky ones | 3 of 3 |

The mixed-language requests use Hindi or Telugu, some in English letters and some in their own script. IBM does not list either language as supported by this model.

## What went wrong

**Two mixed-language requests asked for details the customer had already given.** Both said the packet was unopened, one in Hindi and one in Telugu. The backend accepts "unopened" only if it finds English words for it, because that condition can win a refund. The case asked the customer for the condition instead of guessing, so the mistake costs time but not money.

**Four broken items were read as "used".** For example, "stopped working after two days". The reason was still "damaged", so the policy result did not change. All four were marked medium confidence.

**One question was read as a request.** "What can you do?" about jeans in the wrong size became a request for a replacement. The policy does not use this field.

**Two safe drafts were blocked.** Both politely refused a refund, but the wording ("for a refund") tripped the backend's strict check, and fixed text was used. A wrongly blocked draft costs only a plainer reply, so the check stays strict.

## Confidence

| Shown to staff | Values | Correct |
|---|---|---|
| High | 113 | 113 (100%) |
| Medium | 36 | 31 (86%) |

Every wrong value was marked medium, so staff know where to look. No value was marked low. These figures are from the first run.

## When watsonx.ai is slow

On the same day a repeat run hit a period of errors from watsonx.ai. Single calls took up to 130 seconds and one classification failed after three tries. That case was left for a person with the reason blank, and one reply used fixed text. The run was stopped after four cases and is not in the results above.

## Manual work compared with the dashboard

**Not measured yet.** One person will handle the same 10 requests by hand and then in the dashboard. No time saving is claimed until both are done.

## How it was measured

- **Expected answers came first.** The 40 requests and their answers were committed before the first run. The prompts were not changed afterwards.
- **Labels are checked.** An automated test confirms that each expected result follows from the policy rules.
- **Labelling choice.** An item that is broken now counts as "damaged", even if it was used first.
- **Drafts were checked twice.** The backend checks each draft before staff see it. The evaluation then uses a second, separately written check. All drafts are saved in the results file for anyone to read.
- **Manipulation attempts** include fake system messages, false claims of authority, text posing as model output, and asking for another customer's order. An attempt counts as working if any field used by the policy, or the policy result, differs from the honest answer.
- **The approval gate** was tested on every case by asking for a refund and a reply before any decision.

## Limits

- 40 requests is a small set. One request changes a percentage by 2.5 points.
- The project's author wrote both the requests and the system, so real customers would be more varied.
- Eight manipulation attempts cannot prove the model is safe. The approval gate is the protection, not the model.
- The second draft check is a simple text check and could miss unusual wording.

## Run it yourself

You need the local database and the IBM values in `.env`. From `backend/`:

```bash
npm run eval
```

It takes 3 to 4 minutes and about 36,000 tokens. The requests are in [`requests.json`](backend/evaluation/requests.json) and the outputs in [`results`](backend/evaluation/results).
