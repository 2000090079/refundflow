# Agent Assist dashboard

> The company, its customers and its orders are fictional demo data. No real money moves.

A React app where staff review refund cases. It is a custom dashboard, not an IBM product. The backend serves it at `/staff`, on the same address as the API.

## Cases

![Case list](images/dashboard-queue.jpg)

Open cases come first, oldest at the top. The filters show how many cases have each status. **Not finished** means a decision is recorded but the refund or reply still has to be processed.

## One case

![One case](images/dashboard-case.jpg)

- **Details** shows what Granite read from the message, with high, medium or low confidence from checks in code. Correcting a value runs the policy check again and writes a new draft.
- **The suggestion** comes from the policy rules and always quotes the rule that decided it. If information is missing, it says what is missing.
- **The reply** starts as Granite's draft and can be edited. The page says when fixed text was used instead.

| Button | Result |
|---|---|
| Approve and send | Records the decision, then the refund, then sends the reply |
| Approve, edit and send | The same, with the edited reply |
| Reject and send | Records the decision and sends the reply |
| Send to a manager | Moves the case to a manager, with a reason |
| Send question | Asks the customer for missing details. They answer on the refund page and Granite reads the case again |

A person can also choose to record only the decision and let the [Refund Ops Agent](orchestrate.md) finish the case.

The server enforces the rules, not the page:

- An approval is refused if the policy does not allow the refund.
- Only a manager can decide cases over ₹5,000 or sent to a manager.
- If the policy does not call for a rejection, the unchanged draft cannot be sent with one, because it may promise a refund.

The session is kept in the browser tab and ends when the tab closes, or after 8 hours.

## Metrics

![Metrics page](images/dashboard-metrics.jpg)

*The screenshots use invented cases on a local copy, decided by a test script. The times and percentages are not evaluation results.*

| Number | How it is counted |
|---|---|
| Cases handled | Cases with a final decision |
| Average handling time | Seconds the case was open and visible in the browser tab that decided it. Decisions made through the API have no time, and time spent before passing a case to a manager is not included |
| Sent to a manager | Cases with an escalation |
| Drafted replies | **Accepted**: sent unchanged. **Edited**: changed before sending. **Rejected**: the draft approved a refund and the person declined it. Fixed text is not counted |
| Details read from the message | **Accepted**: used unchanged. **Edited**: replaced by a person. **Rejected**: cleared by a person. Values the customer chose are not counted |

## Known limits

- The browser reports the handling time, so it is a measurement aid, not proof.
- Two people can open the same case. The first decision wins and the second gets an error.
- The case list shows at most 100 cases for each filter.
- The React code has no automated tests of its own. The API behind it does.
