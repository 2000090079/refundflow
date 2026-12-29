# Customer chat

The customer page is served by the backend at `/`. It has two modes, set by `CUSTOMER_CHAT_MODE`:

| Mode | What the customer sees |
|---|---|
| `local` (default) | A plain request form. Granite still reads the request after it is sent |
| `orchestrate_chat` | A watsonx Orchestrate agent embedded in the page |

If the chat has not appeared after 25 seconds, the page shows the plain form instead. If it appears with an error, which happens when Orchestrate refuses the connection, a button under the chat opens the form.

Checking a request, adding photos and reading the policy work the same way in both.

**State on 29 December 2026:** the Orchestrate agent is deployed (version 1.0.0, 30-day trial) and embedded in the public page. A policy question and a request that opened a case after confirmation were tested with the page running locally. A status check and an attempt to force an approval were tested on the public page at phone size.

![The customer page with the embedded chat](images/customer-chat.jpg)

![The agent confirming that a case was opened](images/customer-chat-case.jpg)

The chat agent runs on GPT-OSS 120B, because Orchestrate offers no Granite model on this account. Granite reads, classifies and drafts replies for each case in the backend.

## How it is protected

- The page holds no API key. Its few public endpoints can open a case, check one with the matching email, and add a photo.
- Requests are limited per visitor, and the form and the chat together can open at most 50 cases a day, which protects the free model allowance.
- Photos are JPEG, PNG or WebP, up to 2 MB each and 3 per case. The type is read from the file itself. Only signed-in staff can view them.
- The embedded chat keeps Orchestrate's security switched on. The backend signs a one-hour token for each visitor, and the private key stays on the server.

## Set up the Orchestrate agent

The trial started on 29 December 2026 and lasts 30 days. Phase 4 has to fit in the same window.

1. **Create the agent.** Copy the name, description, instructions, welcome message and starter prompts from [`refund-chat-agent.yaml`](../watsonx-orchestrate/refund-chat-agent.yaml).
   The form saves a field only when the cursor leaves it, so reload and check each change.
2. **Add the tools.** Under **Tools > Add tool > OpenAPI**, upload the file from `/openapi/assistant.json` on the live service. Select `createCase`, `getCaseStatus` and `getRefundPolicy`, then check that all three are listed on the agent.
3. **Add the connection.** Choose **Add new connection**, with an API key sent in the `X-API-Key` header. The value is `ASSISTANT_API_KEY`. Set it for both draft and live, with **Team credentials**, because customers have no Orchestrate account.
4. **Test in draft.** Turn **Chat with documents** off under **Advanced settings**. Then create a version and deploy it.
5. **Create the signing key** on your own computer. This adds it to `.env` without showing it:

   ```bash
   openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:4096 -out chat-private.pem
   openssl rsa -in chat-private.pem -pubout -out chat-public.pem
   echo "WXO_EMBED_PRIVATE_KEY=$(base64 < chat-private.pem | tr -d '\n')" >> .env
   ```

   Remove the empty `WXO_EMBED_PRIVATE_KEY=` line first. Git ignores `.pem` files.
6. **Register the public key.** In **Administration > Settings > Embed Security**, switch security on and paste the contents of `chat-public.pem`.
7. **Copy the embed values.** The snippet is under **Channels > Embedded agent**, in the Live tab. Put its values in `.env` and in Render:

   | Variable | Value in the snippet |
   |---|---|
   | `WXO_ORCHESTRATION_ID` | `orchestrationID` |
   | `WXO_HOST_URL` | `hostURL` |
   | `WXO_CRN` | `crn` |
   | `WXO_CHAT_AGENT_ID` | `agentId` |
   | `WXO_CHAT_AGENT_ENV_ID` | `agentEnvironmentId` |

8. Set `CUSTOMER_CHAT_MODE=orchestrate_chat` and restart. The app refuses to start if a value is missing.

## Problems found

| Problem | Cause and fix |
|---|---|
| The agent invented a refund policy | Its tools were not attached. They are now, and the instructions forbid answering from general knowledge |
| Changes to the agent were rejected | The welcome message was over 100 characters. The form allows 1,000, but the server does not |
| "Not found" was reported as a fault | Orchestrate wraps the API's 404 in its own error. The instructions explain how to read it |
| "3 tools have errors" when creating a version | An old check, made before the live key was saved. Reloading the page cleared it |
| The chat covered the page | It floats by default. The page now uses the `custom` layout |

Known limits: the agent sometimes asks a question the customer has already answered, and customers can open **Show Reasoning** to see which tool was called.

## Sources

- [Embedded chat security](https://www.ibm.com/docs/SSAVQO/deploy/web_chat_agent/web_chat_configuring_security.html)
- [Embedding the chat](https://www.ibm.com/docs/SSAVQO/deploy/web_chat_agent/web_chat_how_embed.html)
- [Web chat developer guide](https://developer.watson-orchestrate.ibm.com/webchat/get_started.md)
- [Importing tools from an OpenAPI file](https://www.ibm.com/docs/en/watsonx/watson-orchestrate/base?topic=tools-importing-from-openapi)
