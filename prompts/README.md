# Prompts

Each file is one version of one prompt: `<name>.v<number>.md`, with a `## System` and a `## User` section. `{{name}}` marks a value filled in by the backend.

Never edit a version that has been used. Add the next version and change the active one in `backend/src/ai/prompts.js`. The version used is stored with every AI suggestion and in the audit log.

| Prompt | Job | Sees the customer's message |
|---|---|---|
| `extract` | Pull structured fields out of a request | Yes |
| `classify` | Choose one reason category | Yes |
| `draft` | Write the reply for the agent to review | No, so text in a message cannot steer the reply |
