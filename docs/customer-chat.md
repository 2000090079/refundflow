# Customer chat

The customer page is served by the backend at `/`. It has two modes, set by `CUSTOMER_CHAT_MODE`:

| Mode | What the customer sees |
|---|---|
| `local` (default) | A plain request form. Granite still reads the request after it is sent |
| `orchestrate_chat` | A watsonx Orchestrate agent embedded in the page |

Checking a request, adding photos and reading the policy work the same way in both.

**State on 29 December 2026:** the page runs in `local` mode. The Orchestrate steps below come from IBM's documentation and have not been tried yet.

## How it is protected

- The page holds no API key. Its few public endpoints can open a case, check one with the matching email, and add a photo.
- Requests are limited per visitor, and the page can open at most 50 cases a day, which protects the free model allowance. Cases opened by the Orchestrate agent do not count towards that limit.
- Photos are JPEG, PNG or WebP, up to 2 MB each and 3 per case. The type is read from the file itself. Only signed-in staff can view them.
- The embedded chat keeps Orchestrate's security switched on. The backend signs a one-hour token for each visitor, and the private key stays on the server.

## Set up the Orchestrate agent

Start the 30-day trial only when ready to do this and Phase 4 together.

1. **Create the agent.** Copy the name, description, instructions, welcome message and starter prompts from [`refund-chat-agent.yaml`](../watsonx-orchestrate/refund-chat-agent.yaml).
2. **Add the tools.** Under **Tools > Add tool > OpenAPI**, upload the file from `/openapi/assistant.json` on the live service. Select `createCase`, `getCaseStatus` and `getRefundPolicy`.
3. **Add the connection.** Choose **Add new connection**, with an API key sent in the `X-API-Key` header. The value is `ASSISTANT_API_KEY`.
4. **Test in draft**, then deploy the agent.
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

If the chat stays blank, look in the browser console for an address blocked by the content policy. IBM does not document which addresses the chat uses, so the list in `backend/src/public.js` may need one more.

## Sources

- [Embedded chat security](https://www.ibm.com/docs/SSAVQO/deploy/web_chat_agent/web_chat_configuring_security.html)
- [Embedding the chat](https://www.ibm.com/docs/SSAVQO/deploy/web_chat_agent/web_chat_how_embed.html)
- [Web chat developer guide](https://developer.watson-orchestrate.ibm.com/webchat/get_started.md)
- [Importing tools from an OpenAPI file](https://www.ibm.com/docs/en/watsonx/watson-orchestrate/base?topic=tools-importing-from-openapi)
