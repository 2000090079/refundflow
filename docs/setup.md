# Cloud setup

How the RefundFlow backend is hosted, and how to rebuild it. Secrets live only in the git-ignored `.env` file and in each host's own settings.

| Part | Service | Plan | Region |
|---|---|---|---|
| Backend | Render web service `refundflow-watsonx-api` | Free | Singapore |
| Database | Neon PostgreSQL project `refundflow` | Free | AWS Singapore |
| Model | IBM watsonx.ai project `refundflow` | Lite | Frankfurt (`eu-de`) |

Live API: https://refundflow-watsonx-api.onrender.com

## 1. Local secrets

Copy `.env.example` to `.env`, then run `chmod 600 .env`. Fill in the two API keys and `SESSION_SECRET` with a different `openssl rand -hex 32` value each, and choose two demo passwords of 12 characters or more.

## 2. Neon database

```bash
npm install -g neonctl
neonctl auth
neonctl projects create --name refundflow --region-id aws-ap-southeast-1 --no-secrets
```

Save the pooled address to `.env` without printing it. Replace `PROJECT_ID` with the ID shown by the last command:

```bash
url=$(neonctl connection-string --project-id PROJECT_ID --pooled --ssl require) node -e 'const fs=require("fs");fs.writeFileSync(".env",fs.readFileSync(".env","utf8").replace(/^DATABASE_URL=.*$/m,()=>"DATABASE_URL="+process.env.url))'
```

Create the tables and add the fictional data:

```bash
cd backend && npm install && npm run seed
```

## 3. Render backend

1. Open [Apply the Blueprint](https://render.com/deploy?repo=https://github.com/2000090079/refundflow) and allow access to this repository.
2. Set `PUBLIC_BASE_URL` to the service's own address. Check that the address really is yours: names on `onrender.com` are shared, and IBM sends API keys to this address.
3. Enter `DATABASE_URL`, `ORCHESTRATOR_API_KEY`, `ASSISTANT_API_KEY` and `SESSION_SECRET`. The three `WATSONX` values are optional; without them the AI steps are off. To paste everything at once, run the command below, then use **Environment > Edit > Add variable > Import from .env**.

```bash
grep -E '^(DATABASE_URL|ORCHESTRATOR_API_KEY|ASSISTANT_API_KEY|SESSION_SECRET|WATSONX_API_KEY|WATSONX_PROJECT_ID)=' .env | pbcopy
```

4. Choose **Save and deploy**. Each push to `main` deploys again, and database migrations run at startup.

If the app stops with `Invalid configuration`, the log names the setting to fix.

## 4. Keep-alive

Render's free service sleeps after 15 idle minutes and takes about a minute to wake. watsonx Assistant extensions time out after 48 seconds and Orchestrate tools after 40, so a sleeping service would break them.

Set an uptime monitor to request `/health` every 5 to 10 minutes. That path never touches the database, so Neon can still sleep. One service running all month uses at most 744 of Render's 750 free hours, so keep other free services out of the same workspace. Render can still restart a free service at any time.

## 5. Check it

| Request | Expected |
|---|---|
| `GET /health` | 200 |
| `GET /health/db` | 200 |
| `GET /orders/RF-1001` without a key | 401 |
| `GET /orders/RF-1001` with the orchestrator key | 200 |
| `GET /openapi/orchestrate.json` | The five skills for Orchestrate |
| `GET /openapi/assistant.json` | The three customer chat tools |
| `GET /` | The customer demo page |

## If a secret is exposed

Replace it straight away in both `.env` and Render. For the database, reset the role's password in the Neon console.

## IBM watsonx.ai

Frankfurt is used because creating the Runtime service in Dallas failed repeatedly with an IBM server error (29 December 2026). Runtime, Studio and the project must be in the same region.

```bash
ibmcloud login --sso -r eu-de
ibmcloud target -g Default
ibmcloud resource service-instance-create refundflow-runtime pm-20 lite eu-de
ibmcloud resource service-instance-create refundflow-studio data-science-experience free-v1 eu-de
ibmcloud resource service-instance-create refundflow-storage cloud-object-storage lite global -d lite-global-deployment-iam
```

Then:

1. Sign in once at [watsonx in Frankfurt](https://eu-de.dataplatform.cloud.ibm.com/wx/home?context=wx). This creates the profile that projects need.
2. Create a project named `refundflow` with `refundflow-storage`, and associate `refundflow-runtime` under **Manage > Services & integrations**.
3. Create an API key named `refundflow-dev`, and set `WATSONX_API_KEY`, `WATSONX_PROJECT_ID` and `WATSONX_URL` in `.env`.

More detail on accounts and later phases is in [IBM Cloud setup](ibm-setup.md).
