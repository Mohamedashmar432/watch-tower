# SynthMon — Azure Container Apps Production Deployment (A to Z)

> **Stack**: Azure Container Registry + Azure Container Apps + Azure Cosmos DB (MongoDB) + Azure Blob Storage
> **Estimated monthly cost (dev/staging)**: ~$11–40 USD

---

## Architecture Overview

```
GitHub / local machine
        │
        │  docker build + push
        ▼
Azure Container Registry (ACR)
        │
        │  pulls image
        ▼
Azure Container Apps
  └─ synthmon-app (Node 20, port 5000)
        │               │
        │               │
        ▼               ▼
Azure Cosmos DB    Azure Blob Storage
(MongoDB API)      (screenshots)
```

---

## Prerequisites

- Azure CLI installed: `az --version` (≥ 2.57)
- Docker installed and running
- Node 20 on your machine (for the build)

```bash
# Install Azure CLI (Windows)
winget install Microsoft.AzureCLI

# Login
az login
```

---

## Part 1 — Create a Resource Group

All resources go in one group — makes cleanup easy.

```bash
az group create \
  --name synthmon-rg \
  --location eastus
```

> Pick the region closest to your users. `eastus` is cheapest in the US.

---

## Part 2 — Azure Container Registry (ACR)

ACR stores your Docker image. Container Apps pulls from it.

```bash
# Create registry (name must be globally unique, lowercase, no hyphens)
az acr create \
  --resource-group synthmon-rg \
  --name synthmonacr \
  --sku Basic \
  --admin-enabled true

# Get login credentials (save these)
az acr credential show --name synthmonacr
# Note the username and one of the passwords
```

### Build and push the image

```bash
# From the repo root on your local machine:
cd "C:\Users\MohamedAshmar\playground\synthetic monitor extension\Synthetic-application-monitoring"

# Login to ACR
az acr login --name synthmonacr

# Build and tag
docker build -t synthmonacr.azurecr.io/synthmon:latest .

# Push
docker push synthmonacr.azurecr.io/synthmon:latest
```

> First build takes 5–8 min (Playwright Chromium install inside Docker).
> Subsequent builds: ~2 min (layer cache).

---

## Part 3 — Azure Cosmos DB for MongoDB

Cosmos DB is fully managed MongoDB-compatible, no VM required.

### 3.1 Create the account

```bash
az cosmosdb create \
  --resource-group synthmon-rg \
  --name synthmon-cosmos \
  --kind MongoDB \
  --server-version 7.0 \
  --capabilities EnableServerless \
  --default-consistency-level Session
```

> `EnableServerless` = pay per operation (~$0.25/million RU). Perfect for dev/staging.
> For production with steady traffic, use provisioned throughput instead.

### 3.2 Create the database

```bash
az cosmosdb mongodb database create \
  --account-name synthmon-cosmos \
  --resource-group synthmon-rg \
  --name synthmon
```

### 3.3 Get the connection string

```bash
az cosmosdb keys list \
  --name synthmon-cosmos \
  --resource-group synthmon-rg \
  --type connection-strings \
  --query "connectionStrings[0].connectionString" \
  --output tsv
```

This outputs something like:
```
mongodb://synthmon-cosmos:LONGKEY==@synthmon-cosmos.mongo.cosmos.azure.com:10255/?ssl=true&replicaSet=globaldb&retrywrites=false&maxIdleTimeMS=120000&appName=@synthmon-cosmos@
```

**Important**: append `/synthmon?` before the `?ssl=true` part:
```
mongodb://synthmon-cosmos:LONGKEY==@synthmon-cosmos.mongo.cosmos.azure.com:10255/synthmon?ssl=true&replicaSet=globaldb&retrywrites=false&maxIdleTimeMS=120000&appName=@synthmon-cosmos@
```

Save this full URI — you need it in Part 5.

---

## Part 4 — Azure Blob Storage

### 4.1 Create storage account

```bash
az storage account create \
  --name synthmonblob \
  --resource-group synthmon-rg \
  --location eastus \
  --sku Standard_LRS \
  --kind StorageV2 \
  --access-tier Hot
```

### 4.2 Get the access key

```bash
az storage account keys list \
  --account-name synthmonblob \
  --resource-group synthmon-rg \
  --query "[0].value" \
  --output tsv
```

Save this key — you need it in Part 5.

### 4.3 Create the container (optional — app auto-creates it on first start)

```bash
az storage container create \
  --account-name synthmonblob \
  --name synthetic-screenshots \
  --auth-mode key
```

---

## Part 5 — Azure Container Apps

### 5.1 Create the Container Apps environment

```bash
az containerapp env create \
  --name synthmon-env \
  --resource-group synthmon-rg \
  --location eastus
```

### 5.2 Deploy the app

Replace the placeholder values below with your real credentials:

```bash
az containerapp create \
  --name synthmon-app \
  --resource-group synthmon-rg \
  --environment synthmon-env \
  --image synthmonacr.azurecr.io/synthmon:latest \
  --registry-server synthmonacr.azurecr.io \
  --registry-username synthmonacr \
  --registry-password "<ACR_PASSWORD_FROM_PART_2>" \
  --target-port 5000 \
  --ingress external \
  --min-replicas 1 \
  --max-replicas 3 \
  --cpu 1.0 \
  --memory 2.0Gi \
  --env-vars \
    NODE_ENV=production \
    APP_PORT=5000 \
    "MONGODB_URI=<COSMOS_DB_CONNECTION_STRING_FROM_PART_3>" \
    "AZURE_STORAGE_ACCOUNT=synthmonblob" \
    "AZURE_STORAGE_KEY=<STORAGE_KEY_FROM_PART_4>" \
    "AZURE_STORAGE_CONTAINER=synthetic-screenshots" \
    SCREENSHOT_URL_EXPIRY=3600 \
    "VAULT_SECRET=$(openssl rand -hex 32)" \
    RETENTION_DAYS=30 \
    CLEANUP_INTERVAL_HOURS=24 \
    MAX_CONCURRENT_BROWSERS=2
```

> **Playwright note**: Chromium is memory-hungry. `2.0Gi` is the minimum. Use `4.0Gi` for production.

### 5.3 Get the public URL

```bash
az containerapp show \
  --name synthmon-app \
  --resource-group synthmon-rg \
  --query "properties.configuration.ingress.fqdn" \
  --output tsv
```

Output example: `synthmon-app.livelyhill-abc123.eastus.azurecontainerapps.io`

Open `https://<FQDN>` in your browser — dashboard loads over HTTPS automatically (free cert).

### 5.4 Verify health

```bash
curl https://<FQDN>/api/extension/ping
# Expected: {"ok":true}
```

---

## Part 6 — Update the Watcher CLI on Windows

```powershell
watcher init --server https://<FQDN> --force
watcher status
watcher sync --filter user
```

---

## Part 7 — Updating the app (redeploy)

Every time you push code changes:

```bash
# 1. Build and push new image
docker build -t synthmonacr.azurecr.io/synthmon:latest .
docker push synthmonacr.azurecr.io/synthmon:latest

# 2. Force Container Apps to pull the new image
az containerapp update \
  --name synthmon-app \
  --resource-group synthmon-rg \
  --image synthmonacr.azurecr.io/synthmon:latest
```

Or use a versioned tag for zero-downtime:
```bash
docker build -t synthmonacr.azurecr.io/synthmon:v1.2.0 .
docker push synthmonacr.azurecr.io/synthmon:v1.2.0

az containerapp update \
  --name synthmon-app \
  --resource-group synthmon-rg \
  --image synthmonacr.azurecr.io/synthmon:v1.2.0
```

---

## Part 8 — Updating environment variables

```bash
az containerapp update \
  --name synthmon-app \
  --resource-group synthmon-rg \
  --set-env-vars "SMTP_HOST=smtp.gmail.com" "SMTP_PORT=587" "SMTP_USER=you@gmail.com" "SMTP_PASS=app-password"
```

---

## Part 9 — Custom domain + HTTPS

Container Apps issues a free `*.azurecontainerapps.io` HTTPS cert automatically.
For a custom domain:

```bash
# Add custom domain (Azure issues a managed cert automatically)
az containerapp hostname add \
  --name synthmon-app \
  --resource-group synthmon-rg \
  --hostname synthmon.yourdomain.com

# Bind the managed certificate
az containerapp ssl upload \
  --name synthmon-app \
  --resource-group synthmon-rg \
  --hostname synthmon.yourdomain.com \
  --certificate-file "" \
  --password ""
```

Alternatively use the Azure Portal: Container App → Custom domains → Add → Managed certificate.

---

## Part 10 — Cost breakdown

| Service | Tier | Estimated monthly cost |
|---------|------|------------------------|
| Azure Container Registry (Basic) | 10 GB included | ~$5 |
| Azure Container Apps | 1 vCPU / 2 GiB × ~720 hrs | ~$15–25 |
| Azure Cosmos DB (Serverless) | Dev traffic | ~$1–5 |
| Azure Blob Storage (LRS Hot) | 10 GB + ops | ~$1–2 |
| **Total** | | **~$22–37/month** |

> **Save money**: Scale `--min-replicas 0` for non-critical dev environments. App cold-starts in ~20s.

---

## Part 11 — Scaling for production

```bash
# Scale up CPU/memory
az containerapp update \
  --name synthmon-app \
  --resource-group synthmon-rg \
  --cpu 2.0 \
  --memory 4.0Gi \
  --min-replicas 2 \
  --max-replicas 10

# Switch Cosmos DB to provisioned throughput (for steady traffic)
az cosmosdb mongodb database throughput update \
  --account-name synthmon-cosmos \
  --resource-group synthmon-rg \
  --name synthmon \
  --throughput 400
```

---

## Troubleshooting

### View live logs
```bash
az containerapp logs show \
  --name synthmon-app \
  --resource-group synthmon-rg \
  --follow
```

### App crashes on start
```bash
# Check last 100 log lines
az containerapp logs show \
  --name synthmon-app \
  --resource-group synthmon-rg \
  --tail 100
```

Common causes:
- `MONGODB_URI` missing or wrong → `MongoServerError: ...`
- `AZURE_STORAGE_ACCOUNT` / `AZURE_STORAGE_KEY` wrong → `[Azure Storage] ✗ Initialization failed`
- Out of memory → increase `--memory 4.0Gi`

### MongoDB connection refused
- Cosmos DB serverless has cold-start latency — first connection may take 5–10s
- Ensure connection string has `retrywrites=false` (Cosmos DB requirement)
- Check connection string includes the database name: `.../synthmon?ssl=true&...`

### Screenshots not uploading
```bash
# Verify storage account exists
az storage account show --name synthmonblob --resource-group synthmon-rg

# Test access key
az storage blob list \
  --account-name synthmonblob \
  --container-name synthetic-screenshots \
  --auth-mode key
```

### Watcher CLI can't connect
- Confirm `https://<FQDN>/api/watcher/ping` returns `{"ok":true}`
- Re-run `watcher init --server https://<FQDN> --force`

---

## Quick reference — all resource names

| Resource | Name |
|----------|------|
| Resource group | `synthmon-rg` |
| Container Registry | `synthmonacr` |
| Container Apps env | `synthmon-env` |
| Container App | `synthmon-app` |
| Cosmos DB account | `synthmon-cosmos` |
| Storage account | `synthmonblob` |
| Blob container | `synthetic-screenshots` |

---

## Cleanup (delete everything)

```bash
az group delete --name synthmon-rg --yes --no-wait
```

This deletes all resources in the group in one command.
