# Process maps

> The company, its customers and its orders are fictional demo data.

## As-is: everything by hand

```mermaid
flowchart TD
    A([Customer emails or chats a request]) --> B[Agent reads the message]
    B --> C{Order ID given?}
    C -- No --> D[Agent asks the customer and waits]
    D --> B
    C -- Yes --> E[Agent looks up the order]
    E --> F[Agent reads the policy:<br/>time window, condition, amount]
    F --> G{Agent decides}
    G -- Within policy --> H[Approve]
    G -- Outside policy --> I[Reject]
    G -- Over ₹5,000 --> J[Escalate to manager]
    J --> K{Manager decides}
    K -- Approve --> H
    K -- Reject --> I
    H --> L[Agent writes a reply]
    I --> L
    L --> M[Agent updates the order status]
    M --> N([Closed])

    classDef manual fill:#f4d6cc,stroke:#a3472a,color:#222
    class B,D,E,F,G,H,I,J,K,L,M manual
```

Where the time and errors are expected to go (to be tested against the timed baseline in Phase 6):

| Step | Problem |
|---|---|
| Reading and finding the order | Repetitive; stalls when the order ID is missing |
| Checking policy | Depends on memory, so similar cases can get different answers |
| Writing replies | Retyped each time; tone varies |
| Record keeping | No record of which rule decided a case |

## To-be: automated checks, human decision

```mermaid
flowchart TD
    A([Customer opens the chat]) --> B[Chat collects order ID,<br/>reason and photos]
    B --> C[Case created]
    C --> D[Granite extracts fields<br/>and classifies the reason]
    D --> E{Valid data and<br/>order found?}
    E -- No --> F[Flag missing or invalid fields]
    F --> G[Agent corrects fields<br/>or contacts the customer]
    G --> H
    E -- Yes --> H[Look up order and<br/>run policy rules in code]
    H --> I[Recommendation built<br/>from the policy result]
    I --> J[Granite drafts a reply]
    J --> K{Over ₹5,000?}
    K -- No --> L[Support agent reviews:<br/>Approve, Edit, Reject or Escalate]
    K -- Yes --> M[Manager reviews:<br/>Approve, Edit or Reject]
    L -- Escalate --> M
    L -- Decision --> N[Record refund if approved,<br/>send reply, update order]
    M -- Decision --> N
    N --> O([Closed, with full audit log])

    classDef auto fill:#cfe8d5,stroke:#2f7d46,color:#222
    classDef ai fill:#d3e0fb,stroke:#2b5cb8,color:#222
    classDef human fill:#fbe6b5,stroke:#a87400,color:#222
    class B,C,E,F,H,I,K,N auto
    class D,J ai
    class G,L,M human
```

Green is automated, blue is AI-assisted, yellow is done by a person.

## What changes at each step

| Step | As-is | To-be | Type |
|---|---|---|---|
| Collect the request | Agent asks follow-up questions | Chat asks for the order ID, reason and photos | Automated |
| Understand the request | Agent reads it | Granite extracts fields; the agent can correct them | AI-assisted |
| Find the order | Agent searches | `lookupOrder` | Automated |
| Check policy | Agent's judgement | Rules in code, returning the deciding rule | Automated |
| Recommend | Not done | Mapped from the policy result, not chosen by the model | Automated |
| Write the reply | Agent types it | Granite drafts; the agent edits | AI-assisted |
| Decide | Agent or manager | Agent or manager | Human |
| Refund, notify, update order | Agent, by hand | Runs only after a recorded human decision | Automated |

No case is approved or rejected without a person, including cases the rules clearly allow or clearly refuse.

## Measures

| Measure | Before | After |
|---|---|---|
| Handling time per case | Timed manual run of 10 cases | The same 10 cases, timed by the dashboard |
| AI suggestions accepted, edited or rejected | Not applicable | From stored suggestions and decisions |
| Policy-violating drafts | Not applicable | Evaluation set, target 0 |

Timing the same person on the same 10 cases twice favours the second run. `EVALUATION.md` will state this, and the two runs will use different case orders on different days.
