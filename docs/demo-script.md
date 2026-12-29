# Demo video script

About 2 minutes. Record the screen at a normal window size with the browser zoom at 110%.

**Before recording**

1. Open the customer page and wait until the chat appears.
2. Open the dashboard in a second tab and sign in as `agent`.
3. Do not show `.env`, any password, or the Orchestrate connection settings.

| Time | Show | Say |
|---|---|---|
| 0:00 | Customer page | "RefundFlow handles refund requests for a fictional shop. All the data is invented. By hand, someone reads each message, finds the order, checks the policy and types a reply." |
| 0:15 | In the chat, type: *My sunglasses, order RF-1023, arrived cracked. I want a refund.* Use the email `kabir.shah@example.com`, then confirm | "The customer chat is a watsonx Orchestrate agent. It collects the details and opens a case, but it cannot promise a refund." |
| 0:40 | Dashboard, **Cases**, open the new case | "Granite on watsonx.ai has read the message. Each value shows how confident the checks are, and staff can correct it." |
| 0:55 | Point to the suggestion and rule | "The suggestion comes from policy rules in code, not from the model, and it always quotes the rule." |
| 1:10 | Change a few words of the reply, then click **Approve, edit and send** | "Granite drafted this reply. A person edits it and decides. Without that decision, the system refuses to record a refund." |
| 1:25 | Customer page, **Check a request** | "The customer sees the reply straight away." |
| 1:35 | Dashboard, **Metrics** | "The dashboard counts how often people accept, edit or reject the suggestions." |
| 1:45 | `EVALUATION.md` on GitHub | "On 40 test requests, 38 got the expected policy result, no draft broke the policy, and none of 8 manipulation attempts worked. Mixed Hindi and Telugu requests were weakest." |

Order RF-1023 can be refunded once. For a second take, use RF-1034 (`ishita.bose@example.com`, curtains) or RF-1044 (`meera.iyer@example.com`, photo frame).

The order dates are fixed, so damaged items stop being refundable 30 days after delivery. Record before 20 January 2027, or load fresh orders first.
