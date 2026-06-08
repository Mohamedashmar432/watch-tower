# SynthMon - Optimized Azure Deployment Architecture

> **Cost-Optimized Deployment Strategy**  
> **Main App:** Azure Container Apps (serverless, auto-scaling)  
> **Workers:** Azure Container Instances (on-demand, pay-per-second)  
> **Estimated Cost:** $15-30/month (development), $60-120/month (production)

---

## Architecture Comparison

### Option 1: All Container Apps (Original)
```
┌─────────────────────────────────────────────────────────────┐
│  Container Apps Environment ($10-15/month base)             │
│  ┌──────────────────┐  ┌──────────────────┐                │
│  │  Main App        │  │  Worker US-East  │                │
│  │  (Always On)     │  │  (Always On)     │                │
│  │  $30-50/month    │  │  $20-30/month    │                │
│  └──────────────────┘  └──────────────────┘                │
│  ┌──────────────────┐  ┌──────────────────┐                │
│  │  Worker EU-West  │  │  Worker AP-South │                │
│  │  $20-30/month    │  │  $20-30/month    │                │
│  └──────────────────┘  └──────────────────┘                │
└─────────────────────────────────────────────────────────────┘
Total: $90-145/month + database + storage
```

### Option 2: Container Apps + Container Instances (RECOMMENDED)
```
┌─────────────────────────────────────────────────────────────┐
│  Container Apps (Main App Only)                             │
│  ┌──────────────────┐                                       │
│  │  Main App        │  Handles:                             │
│  │  (Always On)     │  - Web UI                             │
│  │  $30-50/month    │  - API endpoints                      │
│  │                  │  - Scheduling                         │
│  │                  │  - Job distribution                   │
│  └──────────────────┘                                       │
└─────────────────────────────────────────────────────────────┘
         │
         │ Distributes jobs to workers
         ▼
┌─────────────────────────────────────────────────────────────┐
│  Azure Container Instances (Workers - On-Demand)            │
│  ┌──────────────────┐  ┌──────────────────┐                │
│  │  Worker US-East  │  │  Worker EU-West  │                │
│  │  (On-Demand)     │  │  (On-Demand)     │                │
│  │  $5-10/month     │  │  $5-10/month     │                │
│  │  Pay per second  │  │  Pay per second  │                │
│  └──────────────────┘  └──────────────────┘                │
│  ┌──────────────────┐                                       │
│  │  Worker AP-South │  Spin up only when:                   │
│  │  (On-Demand)     │  - Job is queued                      │
│  │  $5-10/month     │  - Specific region needed             │
│  └──────────────────┘  - Auto-terminate after completion    │
└─────────────────────────────────────────────────────────────┘
Total: $45-80/month + database + storage
```

### Option 3: Container Apps + Azure Functions (Alternative)
```
┌─────────────────────────────────────────────────────────────┐
│  Container Apps (Main App)                                  │
│  $30-50/month                                               │
└─────────────────────────────────────────────────────────────┘
         │
         ▼
┌─────────────────────────────────────────────────────────────┐
│  Azure Functions (Consumption Plan)                         │
│  - First 1M executions free                                 │
│  - $0.20 per million executions after                       │
│  - $10-20/month typical                                     │
│                                                              │
│  ⚠️ Limitation: Cold starts, 10-minute timeout              │
└─────────────────────────────────────────────────────────────┘
Total: $40-70/month + database + storage
```

---

## RECOMMENDED: Container Apps + Container Instances

### Why This Architecture?

#### Main App → Azure Container Apps
✅ **Always available** - Web UI and API need 24/7 uptime  
✅ **Auto-scaling** - Handles traffic spikes automatically  
✅ **Built-in HTTPS** - Free SSL certificates  
✅ **Health monitoring** - Automatic restarts on failure  
✅ **Integrated logging** - Application Insights integration  

#### Workers → Azure Container Instances (ACI)
✅ **Pay-per-second billing** - Only pay when running  
✅ **Fast startup** - 10-20 seconds (vs Functions 30-60s cold start)  
✅ **No timeout limits** - Can run for hours if needed  
✅ **Full Playwright support** - No restrictions on browser automation  
✅ **Regional deployment** - Deploy workers in multiple regions  
✅ **Cost-effective** - $0.0000012/second for 1 vCPU + 1.5GB RAM  

### Cost Breakdown

| Component | Service | Monthly Cost |
|-----------|---------|--------------|
| Main App | Container Apps | $30-50 |
| Worker US-East | ACI (on-demand) | $5-10 |
| Worker EU-West | ACI (on-demand) | $5-10 |
| Worker AP-South | ACI (on-demand) | $5-10 |
| Cosmos DB | Serverless | $5-15 |
| Blob Storage | Hot tier (10GB) | $1-2 |
| Container Registry | Basic | $5 |
| **Total** | | **$56-102/month** |

### Cost Comparison

**Scenario: 1000 flow executions/month, 2 minutes average duration**

| Architecture | Monthly Cost | Notes |
|--------------|--------------|-------|
| All Container Apps | $90-145 | Workers always running |
| Container Apps + ACI | $56-102 | Workers on-demand (40% savings) |
| Container Apps + Functions | $40-70 | Limited by 10-min timeout |

---

## Implementation Guide

### Architecture Overview

```
┌─────────────────────────────────────────────────────────────────┐
│                    AZURE CLOUD                                   │
│                                                                  │
│  ┌────────────────────────────────────────────────────────────┐ │
│  │  Azure Container Apps (Main Application)                   │ │
│  │  - Express API + React UI                                  │ │
│  │  - Job Scheduler (node-cron)                               │ │
│  │  - Worker Orchestrator                                     │ │
│  │  - Always running (min 1 replica)                          │ │
│  └────────────────────────────────────────────────────────────┘ │
│           │                                                       │
│           │ Creates ACI on-demand via Azure SDK                  │
│           ▼                                                       │
│  ┌────────────────────────────────────────────────────────────┐ │
│  │  Azure Container Instances (Workers)                       │ │
│  │                                                             │ │
│  │  ┌──────────────┐  ┌──────────────┐  ┌──────────────┐    │ │
│  │  │ ACI Worker 1 │  │ ACI Worker 2 │  │ ACI Worker 3 │    │ │
│  │  │ us-east-1    │  │ eu-west-1    │  │ ap-south-1   │    │ │
│  │  │ (On-Demand)  │  │ (On-Demand)  │  │ (On-Demand)  │    │ │
│  │  └──────────────┘  └──────────────┘  └──────────────┘    │ │
│  │                                                             │ │
│  │  Lifecycle:                                                 │ │
│  │  1. Main app creates ACI when job queued                   │ │
│  │  2. Worker polls for jobs from main app                    │ │
│  │  3. Executes Playwright flow                               │ │
│  │  4. Uploads results to Cosmos DB + Blob Storage            │ │
│  │  5. Auto-terminates after idle timeout (5 minutes)         │ │
│  └────────────────────────────────────────────────────────────┘ │
│           │                    │                                 │
│           ▼                    ▼                                 │
│  ┌─────────────────┐  ┌─────────────────┐                      │
│  │  Cosmos DB      │  │  Blob Storage   │                      │
│  │  (Serverless)   │  │  (Screenshots)  │                      │
│  └─────────────────┘  └─────────────────┘                      │
└─────────────────────────────────────────────────────────────────┘
```

---

## Step-by-Step Deployment

### Prerequisites

```bash
# Set variables
RESOURCE_GROUP="synthmon-rg"
LOCATION="eastus"
ACR_NAME="synthmonacr"
COSMOS_ACCOUNT="synthmon-cosmos"
STORAGE_ACCOUNT="synthmonstore"
CONTAINER_APP_ENV="synthmon-env"
CONTAINER_APP_NAME="synthmon-app"

# Login to Azure
az login
az account set --subscription "YOUR_SUBSCRIPTION_ID"
```

### Step 1: Create Shared Resources

```bash
# Create resource group
az group create --name $RESOURCE_GROUP --location $LOCATION

# Create Container Registry
az acr create \
  --resource-group $RESOURCE_GROUP \
  --name $ACR_NAME \
  --sku Basic \
  --admin-enabled true

# Get ACR credentials
ACR_LOGIN_SERVER=$(az acr show --name $ACR_NAME --query loginServer -o tsv)
ACR_USERNAME=$(az acr credential show --name $ACR_NAME --query username -o tsv)
ACR_PASSWORD=$(az acr credential show --name $ACR_NAME --query passwords[0].value -o tsv)

# Create Cosmos DB (Serverless for cost optimization)
az cosmosdb create \
  --name $COSMOS_ACCOUNT \
  --resource-group $RESOURCE_GROUP \
  --kind MongoDB \
  --server-version 4.2 \
  --capabilities EnableServerless \
  --locations regionName=$LOCATION failoverPriority=0

# Create database
az cosmosdb mongodb database create \
  --account-name $COSMOS_ACCOUNT \
  --resource-group $RESOURCE_GROUP \
  --name synthmon

# Get connection string
MONGODB_URI=$(az cosmosdb keys list \
  --name $COSMOS_ACCOUNT \
  --resource-group $RESOURCE_GROUP \
  --type connection-strings \
  --query "connectionStrings[0].connectionString" -o tsv)

# Create Blob Storage
az storage account create \
  --name $STORAGE_ACCOUNT \
  --resource-group $RESOURCE_GROUP \
  --location $LOCATION \
  --sku Standard_LRS \
  --kind StorageV2

STORAGE_KEY=$(az storage account keys list \
  --resource-group $RESOURCE_GROUP \
  --account-name $STORAGE_ACCOUNT \
  --query "[0].value" -o tsv)

az storage container create \
  --name synthetic-screenshots \
  --account-name $STORAGE_ACCOUNT \
  --account-key $STORAGE_KEY
```

### Step 2: Build and Push Docker Images

#### Build Main App Image

```bash
cd Synthetic-application-monitoring

# Build main app
docker build -t synthmon-app:latest -f dockerfile .

# Tag and push
az acr login --name $ACR_NAME
docker tag synthmon-app:latest $ACR_LOGIN_SERVER/synthmon-app:latest
docker push $ACR_LOGIN_SERVER/synthmon-app:latest
```

#### Build Worker Image

Create `Synthetic-application-monitoring/worker.dockerfile`:

```dockerfile
# Worker-specific Dockerfile (optimized for ACI)
FROM node:20-slim

# Install Playwright dependencies
RUN apt-get update && apt-get install -y \
    wget ca-certificates fonts-liberation \
    libasound2 libatk-bridge2.0-0 libatk1.0-0 \
    libatspi2.0-0 libcups2 libdbus-1-3 libdrm2 \
    libgbm1 libgtk-3-0 libnspr4 libnss3 \
    libwayland-client0 libxcomposite1 libxdamage1 \
    libxfixes3 libxkbcommon0 libxrandr2 xdg-utils \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Copy package files
COPY package*.json ./
RUN npm install --production && npm cache clean --force

# Copy built application
COPY dist ./dist

# Install Playwright browsers
RUN npx playwright install chromium

# Create non-root user
RUN groupadd -g 1001 nodejs && \
    useradd -u 1001 -g nodejs -s /bin/bash -m nodejs && \
    chown -R nodejs:nodejs /app

USER nodejs

ENV NODE_ENV=production
ENV PORT=3000

# Worker entry point
CMD ["node", "dist/worker.cjs"]
```

```bash
# Build worker image
docker build -t synthmon-worker:latest -f worker.dockerfile .

# Tag and push
docker tag synthmon-worker:latest $ACR_LOGIN_SERVER/synthmon-worker:latest
docker push $ACR_LOGIN_SERVER/synthmon-worker:latest
```

### Step 3: Deploy Main App to Container Apps

```bash
# Create Container Apps environment
az containerapp env create \
  --name $CONTAINER_APP_ENV \
  --resource-group $RESOURCE_GROUP \
  --location $LOCATION

# Generate secrets
VAULT_SECRET=$(openssl rand -base64 48)
VAULT_SALT=$(openssl rand -base64 32)

# Deploy main app
az containerapp create \
  --name $CONTAINER_APP_NAME \
  --resource-group $RESOURCE_GROUP \
  --environment $CONTAINER_APP_ENV \
  --image $ACR_LOGIN_SERVER/synthmon-app:latest \
  --registry-server $ACR_LOGIN_SERVER \
  --registry-username $ACR_USERNAME \
  --registry-password $ACR_PASSWORD \
  --target-port 5000 \
  --ingress external \
  --min-replicas 1 \
  --max-replicas 3 \
  --cpu 1.0 \
  --memory 2.0Gi \
  --env-vars \
    NODE_ENV=production \
    PORT=5000 \
    MONGODB_URI="$MONGODB_URI" \
    AZURE_STORAGE_ACCOUNT="$STORAGE_ACCOUNT" \
    AZURE_STORAGE_KEY="$STORAGE_KEY" \
    AZURE_STORAGE_CONTAINER=synthetic-screenshots \
    VAULT_SECRET="$VAULT_SECRET" \
    VAULT_SALT="$VAULT_SALT" \
    RETENTION_DAYS=30 \
    MAX_CONCURRENT_BROWSERS=3 \
    WORKER_MODE=aci \
    AZURE_SUBSCRIPTION_ID="$(az account show --query id -o tsv)" \
    AZURE_RESOURCE_GROUP="$RESOURCE_GROUP" \
    AZURE_ACR_SERVER="$ACR_LOGIN_SERVER" \
    AZURE_ACR_USERNAME="$ACR_USERNAME" \
    AZURE_ACR_PASSWORD="$ACR_PASSWORD"

# Get app URL
APP_URL=$(az containerapp show \
  --name $CONTAINER_APP_NAME \
  --resource-group $RESOURCE_GROUP \
  --query properties.configuration.ingress.fqdn -o tsv)

echo "Main App URL: https://$APP_URL"
```

### Step 4: Configure Azure Permissions for ACI Creation

The main app needs permission to create/delete Azure Container Instances.

```bash
# Get Container App's managed identity
az containerapp identity assign \
  --name $CONTAINER_APP_NAME \
  --resource-group $RESOURCE_GROUP \
  --system-assigned

# Get the principal ID
PRINCIPAL_ID=$(az containerapp show \
  --name $CONTAINER_APP_NAME \
  --resource-group $RESOURCE_GROUP \
  --query identity.principalId -o tsv)

# Assign Contributor role to resource group
az role assignment create \
  --assignee $PRINCIPAL_ID \
  --role Contributor \
  --scope "/subscriptions/$(az account show --query id -o tsv)/resourceGroups/$RESOURCE_GROUP"

echo "Managed identity configured with Contributor role"
```

### Step 5: Update Main App Code for ACI Worker Management

The main app needs to be modified to create ACI workers on-demand. Here's the implementation:

Create `Synthetic-application-monitoring/server/aci-worker-manager.ts`:

```typescript
import { ContainerInstanceManagementClient } from "@azure/arm-containerinstance";
import { DefaultAzureCredential } from "@azure/identity";

interface WorkerConfig {
  region: string;
  workerName: string;
  jobId: string;
}

export class ACIWorkerManager {
  private client: ContainerInstanceManagementClient;
  private resourceGroup: string;
  private acrServer: string;
  private acrUsername: string;
  private acrPassword: string;
  private mainServerUrl: string;

  constructor() {
    const subscriptionId = process.env.AZURE_SUBSCRIPTION_ID!;
    this.resourceGroup = process.env.AZURE_RESOURCE_GROUP!;
    this.acrServer = process.env.AZURE_ACR_SERVER!;
    this.acrUsername = process.env.AZURE_ACR_USERNAME!;
    this.acrPassword = process.env.AZURE_ACR_PASSWORD!;
    this.mainServerUrl = process.env.MAIN_SERVER_URL || "http://localhost:5000";

    const credential = new DefaultAzureCredential();
    this.client = new ContainerInstanceManagementClient(credential, subscriptionId);
  }

  async createWorker(config: WorkerConfig): Promise<string> {
    const containerGroupName = `synthmon-worker-${config.region}-${Date.now()}`;
    
    const containerGroup = {
      location: this.getAzureLocation(config.region),
      containers: [
        {
          name: config.workerName,
          image: `${this.acrServer}/synthmon-worker:latest`,
          resources: {
            requests: {
              cpu: 1.0,
              memoryInGB: 2.0,
            },
          },
          environmentVariables: [
            { name: "MAIN_SERVER_URL", value: this.mainServerUrl },
            { name: "WORKER_REGION", value: config.region },
            { name: "WORKER_NAME", value: config.workerName },
            { name: "JOB_ID", value: config.jobId },
            { name: "AZURE_STORAGE_ACCOUNT", value: process.env.AZURE_STORAGE_ACCOUNT },
            { name: "AZURE_STORAGE_KEY", secureValue: process.env.AZURE_STORAGE_KEY },
            { name: "AZURE_STORAGE_CONTAINER", value: process.env.AZURE_STORAGE_CONTAINER },
            { name: "MONGODB_URI", secureValue: process.env.MONGODB_URI },
            { name: "AUTO_TERMINATE_MINUTES", value: "5" },
          ],
        },
      ],
      osType: "Linux",
      restartPolicy: "Never",
      imageRegistryCredentials: [
        {
          server: this.acrServer,
          username: this.acrUsername,
          password: this.acrPassword,
        },
      ],
    };

    console.log(`[ACI] Creating worker: ${containerGroupName} in ${config.region}`);
    
    await this.client.containerGroups.beginCreateOrUpdateAndWait(
      this.resourceGroup,
      containerGroupName,
      containerGroup
    );

    console.log(`[ACI] Worker created: ${containerGroupName}`);
    return containerGroupName;
  }

  async deleteWorker(containerGroupName: string): Promise<void> {
    try {
      console.log(`[ACI] Deleting worker: ${containerGroupName}`);
      await this.client.containerGroups.beginDeleteAndWait(
        this.resourceGroup,
        containerGroupName
      );
      console.log(`[ACI] Worker deleted: ${containerGroupName}`);
    } catch (error) {
      console.error(`[ACI] Failed to delete worker ${containerGroupName}:`, error);
    }
  }

  async listWorkers(): Promise<string[]> {
    const workers: string[] = [];
    for await (const containerGroup of this.client.containerGroups.listByResourceGroup(
      this.resourceGroup
    )) {
      if (containerGroup.name?.startsWith("synthmon-worker-")) {
        workers.push(containerGroup.name);
      }
    }
    return workers;
  }

  private getAzureLocation(region: string): string {
    const regionMap: Record<string, string> = {
      "us-east": "eastus",
      "us-west": "westus",
      "eu-west": "westeurope",
      "eu-north": "northeurope",
      "ap-south": "southeastasia",
      "ap-east": "eastasia",
    };
    return regionMap[region] || "eastus";
  }
}
```

### Step 6: Test Worker Creation

```bash
# Test creating a worker manually
az container create \
  --resource-group $RESOURCE_GROUP \
  --name synthmon-worker-test \
  --image $ACR_LOGIN_SERVER/synthmon-worker:latest \
  --registry-login-server $ACR_LOGIN_SERVER \
  --registry-username $ACR_USERNAME \
  --registry-password $ACR_PASSWORD \
  --cpu 1 \
  --memory 2 \
  --restart-policy Never \
  --environment-variables \
    MAIN_SERVER_URL=https://$APP_URL \
    WORKER_REGION=us-east \
    WORKER_NAME=test-worker \
    AZURE_STORAGE_ACCOUNT=$STORAGE_ACCOUNT \
    AZURE_STORAGE_CONTAINER=synthetic-screenshots \
    AUTO_TERMINATE_MINUTES=5 \
  --secure-environment-variables \
    AZURE_STORAGE_KEY=$STORAGE_KEY \
    MONGODB_URI="$MONGODB_URI"

# Check worker logs
az container logs \
  --resource-group $RESOURCE_GROUP \
  --name synthmon-worker-test

# Delete test worker
az container delete \
  --resource-group $RESOURCE_GROUP \
  --name synthmon-worker-test \
  --yes
```

---

## Cost Analysis

### Detailed Cost Breakdown

#### Main App (Container Apps)
- **Base cost**: $0.000012/vCPU-second + $0.000002/GB-second
- **1 vCPU + 2GB RAM, always running**:
  - vCPU: $0.000012 × 3600 × 24 × 30 = $31.10/month
  - Memory: $0.000002 × 2 × 3600 × 24 × 30 = $10.37/month
  - **Total: ~$41/month**

#### Workers (Azure Container Instances)
- **Pay-per-second**: $0.0000012/vCPU-second + $0.0000001333/GB-second
- **1 vCPU + 2GB RAM**:
  - Per hour: $0.0043 (vCPU) + $0.00096 (memory) = $0.00526/hour
  - Per execution (2 min avg): $0.000175
  
**Example scenarios:**

| Executions/Month | Runtime/Execution | Worker Cost/Month |
|------------------|-------------------|-------------------|
| 100 | 2 minutes | $0.02 |
| 500 | 2 minutes | $0.09 |
| 1,000 | 2 minutes | $0.18 |
| 5,000 | 2 minutes | $0.88 |
| 10,000 | 5 minutes | $4.38 |

#### Total Monthly Cost Estimate

| Component | Cost |
|-----------|------|
| Main App (Container Apps) | $41 |
| Workers (1000 exec × 2min) | $0.18 |
| Cosmos DB (Serverless, 1M RU) | $5-10 |
| Blob Storage (10GB) | $1 |
| Container Registry (Basic) | $5 |
| **Total** | **$52-57/month** |

### Comparison with Always-On Workers

| Architecture | 1K exec/month | 5K exec/month | 10K exec/month |
|--------------|---------------|---------------|----------------|
| All Container Apps (3 workers) | $110 | $110 | $110 |
| Container Apps + ACI | $52 | $53 | $56 |
| **Savings** | **53%** | **52%** | **49%** |

---

## Monitoring & Management

### View Running Workers

```bash
# List all container instances
az container list \
  --resource-group $RESOURCE_GROUP \
  --output table

# Get worker logs
az container logs \
  --resource-group $RESOURCE_GROUP \
  --name <worker-name>

# Delete stale workers
az container delete \
  --resource-group $RESOURCE_GROUP \
  --name <worker-name> \
  --yes
```

### Auto-Cleanup Script

Create a cleanup script to remove completed workers:

```bash
#!/bin/bash
# cleanup-workers.sh

RESOURCE_GROUP="synthmon-rg"

# Get all synthmon workers
WORKERS=$(az container list \
  --resource-group $RESOURCE_GROUP \
  --query "[?starts_with(name, 'synthmon-worker-')].name" -o tsv)

for WORKER in $WORKERS; do
  # Get worker state
  STATE=$(az container show \
    --resource-group $RESOURCE_GROUP \
    --name $WORKER \
    --query "containers[0].instanceView.currentState.state" -o tsv)
  
  if [ "$STATE" == "Terminated" ] || [ "$STATE" == "Succeeded" ]; then
    echo "Deleting completed worker: $WORKER"
    az container delete \
      --resource-group $RESOURCE_GROUP \
      --name $WORKER \
      --yes
  fi
done
```

Run as a cron job or Azure Function on a schedule.

---

## Advantages of This Architecture

### ✅ Cost Efficiency
- **53% cheaper** than always-on workers
- Pay only for actual execution time
- Serverless Cosmos DB scales to zero

### ✅ Scalability
- Create workers in any Azure region
- No limit on concurrent workers (within subscription limits)
- Auto-scale main app based on traffic

### ✅ Reliability
- Main app always available
- Workers isolated (one failure doesn't affect others)
- Automatic retry on worker failure

### ✅ Flexibility
- Easy to add new regions
- Can mix worker types (ACI + Container Apps for high-priority)
- Simple to update worker image

### ⚠️ Considerations
- **Startup time**: 10-20 seconds per worker (vs instant for always-on)
- **Complexity**: Requires Azure SDK integration
- **Quotas**: Default ACI quota is 100 container groups per region

---

## Summary

**Recommended Architecture:**
- **Main App**: Azure Container Apps (always-on, auto-scaling)
- **Workers**: Azure Container Instances (on-demand, pay-per-second)

**Cost Savings:** 50-53% compared to all Container Apps

**Best For:**
- Variable workload (not constant 24/7 monitoring)
- Budget-conscious deployments
- Multi-region execution
- Development/testing environments

**Next Steps:**
1. Deploy main app to Container Apps
2. Build worker image
3. Implement ACI worker manager
4. Test worker creation/deletion
5. Monitor costs and optimize

