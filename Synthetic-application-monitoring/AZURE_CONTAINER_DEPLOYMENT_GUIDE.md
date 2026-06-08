# SynthMon - Complete Azure Container Deployment Guide

> **Last Updated:** April 1, 2026  
> **Deployment Target:** Azure Container Apps + Azure Cosmos DB + Azure Blob Storage  
> **Estimated Monthly Cost:** $22-40 USD (development), $100-200 USD (production)

---

## Table of Contents

1. [Prerequisites](#1-prerequisites)
2. [Architecture Overview](#2-architecture-overview)
3. [Azure Resources Setup](#3-azure-resources-setup)
4. [Environment Configuration](#4-environment-configuration)
5. [Build & Push Docker Image](#5-build--push-docker-image)
6. [Deploy to Azure Container Apps](#6-deploy-to-azure-container-apps)
7. [Post-Deployment Configuration](#7-post-deployment-configuration)
8. [Testing & Verification](#8-testing--verification)
9. [Monitoring & Maintenance](#9-monitoring--maintenance)
10. [Troubleshooting](#10-troubleshooting)
11. [Cost Optimization](#11-cost-optimization)

---

## 1. Prerequisites

### Required Tools

```bash
# Install Azure CLI
# Windows (PowerShell)
winget install -e --id Microsoft.AzureCLI

# Verify installation
az --version

# Install Docker Desktop
# Download from: https://www.docker.com/products/docker-desktop

# Verify Docker
docker --version
docker-compose --version
```

### Azure Account Setup

1. **Azure Subscription** - Active subscription with billing enabled
2. **Resource Group** - Create or use existing
3. **Permissions** - Contributor role or higher

### Login to Azure

```bash
# Login to Azure
az login

# Set your subscription (if you have multiple)
az account list --output table
az account set --subscription "YOUR_SUBSCRIPTION_ID"

# Verify current subscription
az account show
```

---

## 2. Architecture Overview

### Deployment Architecture

```
┌─────────────────────────────────────────────────────────────────┐
│                      Azure Cloud                                 │
│                                                                  │
│  ┌────────────────────────────────────────────────────────────┐ │
│  │  Azure Container Apps (SynthMon)                           │ │
│  │  - Port 5000 (HTTP/HTTPS)                                 │ │
│  │  - Auto-scaling: 1-10 replicas                            │ │
│  │  - CPU: 0.5-2.0 cores                                     │ │
│  │  - Memory: 1-4 GB                                         │ │
│  └────────────────────────────────────────────────────────────┘ │
│           │                    │                    │            │
│           ▼                    ▼                    ▼            │
│  ┌─────────────────┐  ┌─────────────────┐  ┌─────────────────┐ │
│  │  Cosmos DB      │  │  Blob Storage   │  │  Container      │ │
│  │  (MongoDB API)  │  │  (Screenshots)  │  │  Registry       │ │
│  │  - 400 RU/s     │  │  - Hot tier     │  │  (ACR)          │ │
│  └─────────────────┘  └─────────────────┘  └─────────────────┘ │
│                                                                  │
│  ┌────────────────────────────────────────────────────────────┐ │
│  │  Application Insights (Optional)                           │ │
│  │  - Logs, Metrics, Traces                                  │ │
│  └────────────────────────────────────────────────────────────┘ │
└─────────────────────────────────────────────────────────────────┘
```

### Components

- **Azure Container Apps** - Serverless container hosting
- **Azure Cosmos DB** - MongoDB-compatible database
- **Azure Blob Storage** - Screenshot storage
- **Azure Container Registry** - Private Docker registry
- **Application Insights** - Monitoring (optional)

---

## 3. Azure Resources Setup

### Step 3.1: Set Environment Variables

```bash
# Configuration variables
RESOURCE_GROUP="synthmon-rg"
LOCATION="eastus"
ACR_NAME="synthmonacr"
COSMOS_ACCOUNT="synthmon-cosmos"
STORAGE_ACCOUNT="synthmonstore"
CONTAINER_APP_ENV="synthmon-env"
CONTAINER_APP_NAME="synthmon-app"
```

### Step 3.2: Create Resource Group

```bash
# Create resource group
az group create \
  --name $RESOURCE_GROUP \
  --location $LOCATION

# Verify creation
az group show --name $RESOURCE_GROUP
```

### Step 3.3: Create Azure Container Registry (ACR)

```bash
# Create ACR (Basic tier for development, Standard/Premium for production)
az acr create \
  --resource-group $RESOURCE_GROUP \
  --name $ACR_NAME \
  --sku Basic \
  --admin-enabled true

# Get ACR credentials
az acr credential show --name $ACR_NAME

# Save these values:
ACR_USERNAME=$(az acr credential show --name $ACR_NAME --query username -o tsv)
ACR_PASSWORD=$(az acr credential show --name $ACR_NAME --query passwords[0].value -o tsv)
ACR_LOGIN_SERVER=$(az acr show --name $ACR_NAME --query loginServer -o tsv)

echo "ACR Login Server: $ACR_LOGIN_SERVER"
echo "ACR Username: $ACR_USERNAME"
```

### Step 3.4: Create Azure Cosmos DB (MongoDB API)

```bash
# Create Cosmos DB account with MongoDB API
az cosmosdb create \
  --name $COSMOS_ACCOUNT \
  --resource-group $RESOURCE_GROUP \
  --kind MongoDB \
  --server-version 4.2 \
  --default-consistency-level Session \
  --locations regionName=$LOCATION failoverPriority=0 isZoneRedundant=False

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

echo "MongoDB URI: $MONGODB_URI"

# IMPORTANT: Add retryWrites=false to the connection string
# Cosmos DB requires: ?ssl=true&replicaSet=globaldb&retrywrites=false&maxIdleTimeMS=120000
```

### Step 3.5: Create Azure Blob Storage

```bash
# Create storage account
az storage account create \
  --name $STORAGE_ACCOUNT \
  --resource-group $RESOURCE_GROUP \
  --location $LOCATION \
  --sku Standard_LRS \
  --kind StorageV2 \
  --access-tier Hot

# Get storage account key
STORAGE_KEY=$(az storage account keys list \
  --resource-group $RESOURCE_GROUP \
  --account-name $STORAGE_ACCOUNT \
  --query "[0].value" -o tsv)

echo "Storage Account: $STORAGE_ACCOUNT"
echo "Storage Key: $STORAGE_KEY"

# Create blob container
az storage container create \
  --name synthetic-screenshots \
  --account-name $STORAGE_ACCOUNT \
  --account-key $STORAGE_KEY \
  --public-access off
```

### Step 3.6: Create Container Apps Environment

```bash
# Create Container Apps environment
az containerapp env create \
  --name $CONTAINER_APP_ENV \
  --resource-group $RESOURCE_GROUP \
  --location $LOCATION

# Verify creation
az containerapp env show \
  --name $CONTAINER_APP_ENV \
  --resource-group $RESOURCE_GROUP
```

---

## 4. Environment Configuration

### Step 4.1: Create Production .env File

Create a file named `.env.production` in the `Synthetic-application-monitoring` directory:

```bash
# Navigate to project directory
cd Synthetic-application-monitoring

# Create .env.production file
cat > .env.production << 'EOF'
# ============================================
# Application Configuration
# ============================================
NODE_ENV=production
PORT=5000

# ============================================
# Database Configuration (Cosmos DB)
# ============================================
# IMPORTANT: Replace with your actual Cosmos DB connection string
# Format: mongodb://<account>:<key>@<account>.mongo.cosmos.azure.com:10255/synthmon?ssl=true&replicaSet=globaldb&retrywrites=false&maxIdleTimeMS=120000
MONGODB_URI=YOUR_COSMOS_DB_CONNECTION_STRING

# ============================================
# Azure Blob Storage (Screenshot Storage)
# ============================================
AZURE_STORAGE_ACCOUNT=YOUR_STORAGE_ACCOUNT_NAME
AZURE_STORAGE_KEY=YOUR_STORAGE_ACCOUNT_KEY
AZURE_STORAGE_CONTAINER=synthetic-screenshots
SCREENSHOT_URL_EXPIRY=3600

# ============================================
# Security Configuration
# ============================================
# CRITICAL: Generate a strong 32+ character secret
VAULT_SECRET=YOUR_SUPER_SECRET_ENCRYPTION_KEY_MIN_32_CHARS_CHANGE_THIS
VAULT_SALT=YOUR_UNIQUE_SALT_VALUE_CHANGE_THIS

# ============================================
# Data Retention Configuration
# ============================================
RETENTION_DAYS=30
CLEANUP_INTERVAL_HOURS=24

# ============================================
# Browser Pool Configuration
# ============================================
MAX_CONCURRENT_BROWSERS=3

# ============================================
# SendGrid Email Alerts (Recommended)
# ============================================
# Get API key from: https://app.sendgrid.com/settings/api_keys
SENDGRID_API_KEY=SG.your_sendgrid_api_key_here
SENDGRID_FROM_EMAIL=alerts@yourdomain.com

# Optional: Global alert recipients
# SENDGRID_ALERT_RECIPIENTS=ops@company.com,dev@company.com

# Optional: Dashboard URL for email links
# DASHBOARD_URL=https://synthmon.yourdomain.com

# ============================================
# SMTP Email Alerts (Fallback)
# ============================================
# SMTP_HOST=smtp.gmail.com
# SMTP_PORT=587
# SMTP_USER=your-email@gmail.com
# SMTP_PASS=your-app-password
# SMTP_FROM=noreply@synthmon.local

# ============================================
# CORS Configuration
# ============================================
# CORS_ORIGIN=https://yourdomain.com
# EXTENSION_ORIGIN=chrome-extension://your-extension-id
EOF

echo ".env.production file created. Please edit it with your actual values."
```

### Step 4.2: Update .env.production with Actual Values

```bash
# Replace placeholders with actual values from previous steps
# Use a text editor or sed commands:

# Update MongoDB URI
sed -i "s|YOUR_COSMOS_DB_CONNECTION_STRING|$MONGODB_URI|g" .env.production

# Update Storage Account
sed -i "s|YOUR_STORAGE_ACCOUNT_NAME|$STORAGE_ACCOUNT|g" .env.production
sed -i "s|YOUR_STORAGE_ACCOUNT_KEY|$STORAGE_KEY|g" .env.production

# Generate secure secrets
VAULT_SECRET=$(openssl rand -base64 48)
VAULT_SALT=$(openssl rand -base64 32)

sed -i "s|YOUR_SUPER_SECRET_ENCRYPTION_KEY_MIN_32_CHARS_CHANGE_THIS|$VAULT_SECRET|g" .env.production
sed -i "s|YOUR_UNIQUE_SALT_VALUE_CHANGE_THIS|$VAULT_SALT|g" .env.production

# Manually add SendGrid API key (get from SendGrid dashboard)
# Edit .env.production and replace: SG.your_sendgrid_api_key_here
```

---

## 5. Build & Push Docker Image

### Step 5.1: Build Docker Image Locally

```bash
# Navigate to project directory
cd Synthetic-application-monitoring

# Build the Docker image
docker build -t synthmon:latest -f dockerfile .

# Verify image was created
docker images | grep synthmon

# Optional: Test locally before pushing
docker run -p 5000:5000 --env-file .env.production synthmon:latest
# Press Ctrl+C to stop after verification
```

### Step 5.2: Tag and Push to ACR

```bash
# Login to ACR
az acr login --name $ACR_NAME

# Tag the image for ACR
docker tag synthmon:latest $ACR_LOGIN_SERVER/synthmon:latest
docker tag synthmon:latest $ACR_LOGIN_SERVER/synthmon:v1.0.0

# Push to ACR
docker push $ACR_LOGIN_SERVER/synthmon:latest
docker push $ACR_LOGIN_SERVER/synthmon:v1.0.0

# Verify images in ACR
az acr repository list --name $ACR_NAME --output table
az acr repository show-tags --name $ACR_NAME --repository synthmon --output table
```

---

## 6. Deploy to Azure Container Apps

### Step 6.1: Create Container App with Environment Variables

```bash
# Read environment variables from .env.production
# Note: This is a simplified approach. For production, use Azure Key Vault

# Create the container app
az containerapp create \
  --name $CONTAINER_APP_NAME \
  --resource-group $RESOURCE_GROUP \
  --environment $CONTAINER_APP_ENV \
  --image $ACR_LOGIN_SERVER/synthmon:latest \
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
    SCREENSHOT_URL_EXPIRY=3600 \
    VAULT_SECRET="$VAULT_SECRET" \
    VAULT_SALT="$VAULT_SALT" \
    RETENTION_DAYS=30 \
    CLEANUP_INTERVAL_HOURS=24 \
    MAX_CONCURRENT_BROWSERS=3

# Get the application URL
APP_URL=$(az containerapp show \
  --name $CONTAINER_APP_NAME \
  --resource-group $RESOURCE_GROUP \
  --query properties.configuration.ingress.fqdn -o tsv)

echo "Application URL: https://$APP_URL"
```

### Step 6.2: Add SendGrid Configuration (Separate Command)

```bash
# Add SendGrid environment variables
# Replace with your actual SendGrid API key
SENDGRID_API_KEY="SG.your_actual_sendgrid_api_key"
SENDGRID_FROM_EMAIL="alerts@yourdomain.com"

az containerapp update \
  --name $CONTAINER_APP_NAME \
  --resource-group $RESOURCE_GROUP \
  --set-env-vars \
    SENDGRID_API_KEY="$SENDGRID_API_KEY" \
    SENDGRID_FROM_EMAIL="$SENDGRID_FROM_EMAIL"
```

### Step 6.3: Configure Auto-Scaling Rules

```bash
# Add HTTP scaling rule
az containerapp update \
  --name $CONTAINER_APP_NAME \
  --resource-group $RESOURCE_GROUP \
  --min-replicas 1 \
  --max-replicas 10 \
  --scale-rule-name http-rule \
  --scale-rule-type http \
  --scale-rule-http-concurrency 50

# Add CPU scaling rule
az containerapp update \
  --name $CONTAINER_APP_NAME \
  --resource-group $RESOURCE_GROUP \
  --scale-rule-name cpu-rule \
  --scale-rule-type cpu \
  --scale-rule-metadata type=Utilization value=70
```

---

## 7. Post-Deployment Configuration

### Step 7.1: Configure Custom Domain (Optional)

```bash
# Add custom domain
az containerapp hostname add \
  --name $CONTAINER_APP_NAME \
  --resource-group $RESOURCE_GROUP \
  --hostname synthmon.yourdomain.com

# Bind SSL certificate (managed certificate)
az containerapp hostname bind \
  --name $CONTAINER_APP_NAME \
  --resource-group $RESOURCE_GROUP \
  --hostname synthmon.yourdomain.com \
  --environment $CONTAINER_APP_ENV \
  --validation-method CNAME
```

### Step 7.2: Enable Application Insights (Optional)

```bash
# Create Application Insights
az monitor app-insights component create \
  --app synthmon-insights \
  --location $LOCATION \
  --resource-group $RESOURCE_GROUP \
  --application-type web

# Get instrumentation key
APPINSIGHTS_KEY=$(az monitor app-insights component show \
  --app synthmon-insights \
  --resource-group $RESOURCE_GROUP \
  --query instrumentationKey -o tsv)

# Add to container app
az containerapp update \
  --name $CONTAINER_APP_NAME \
  --resource-group $RESOURCE_GROUP \
  --set-env-vars \
    APPLICATIONINSIGHTS_CONNECTION_STRING="InstrumentationKey=$APPINSIGHTS_KEY"
```

### Step 7.3: Configure Continuous Deployment (Optional)

```bash
# Enable continuous deployment from ACR
az containerapp update \
  --name $CONTAINER_APP_NAME \
  --resource-group $RESOURCE_GROUP \
  --enable-dapr false

# Create webhook for automatic updates
az acr webhook create \
  --name synthmonwebhook \
  --registry $ACR_NAME \
  --resource-group $RESOURCE_GROUP \
  --actions push \
  --uri "https://management.azure.com/subscriptions/$(az account show --query id -o tsv)/resourceGroups/$RESOURCE_GROUP/providers/Microsoft.App/containerApps/$CONTAINER_APP_NAME/revisions?api-version=2022-03-01" \
  --scope synthmon:latest
```

---

## 8. Testing & Verification

### Step 8.1: Health Check

```bash
# Get application URL
APP_URL=$(az containerapp show \
  --name $CONTAINER_APP_NAME \
  --resource-group $RESOURCE_GROUP \
  --query properties.configuration.ingress.fqdn -o tsv)

# Test health endpoint
curl -I https://$APP_URL/api/dashboard/summary

# Expected: HTTP/1.1 200 OK
```

### Step 8.2: View Logs

```bash
# Stream container logs
az containerapp logs show \
  --name $CONTAINER_APP_NAME \
  --resource-group $RESOURCE_GROUP \
  --follow

# View recent logs
az containerapp logs show \
  --name $CONTAINER_APP_NAME \
  --resource-group $RESOURCE_GROUP \
  --tail 100
```

### Step 8.3: Access Application

```bash
# Open in browser
echo "Application URL: https://$APP_URL"

# Test endpoints
curl https://$APP_URL/api/dashboard/summary
curl https://$APP_URL/api/flows
```

### Step 8.4: Verify Database Connection

```bash
# Check container app status
az containerapp show \
  --name $CONTAINER_APP_NAME \
  --resource-group $RESOURCE_GROUP \
  --query properties.runningStatus

# Check replica status
az containerapp replica list \
  --name $CONTAINER_APP_NAME \
  --resource-group $RESOURCE_GROUP \
  --output table
```

---

## 9. Monitoring & Maintenance

### Step 9.1: Monitor Application Metrics

```bash
# View metrics in Azure Portal
az containerapp show \
  --name $CONTAINER_APP_NAME \
  --resource-group $RESOURCE_GROUP \
  --query properties.configuration.ingress

# Monitor resource usage
az monitor metrics list \
  --resource "/subscriptions/$(az account show --query id -o tsv)/resourceGroups/$RESOURCE_GROUP/providers/Microsoft.App/containerApps/$CONTAINER_APP_NAME" \
  --metric "Requests" \
  --start-time $(date -u -d '1 hour ago' '+%Y-%m-%dT%H:%M:%SZ') \
  --end-time $(date -u '+%Y-%m-%dT%H:%M:%SZ')
```

### Step 9.2: Update Application

```bash
# Build new version
docker build -t synthmon:v1.0.1 -f dockerfile .

# Tag and push
docker tag synthmon:v1.0.1 $ACR_LOGIN_SERVER/synthmon:v1.0.1
docker push $ACR_LOGIN_SERVER/synthmon:v1.0.1

# Update container app
az containerapp update \
  --name $CONTAINER_APP_NAME \
  --resource-group $RESOURCE_GROUP \
  --image $ACR_LOGIN_SERVER/synthmon:v1.0.1

# Monitor revision deployment
az containerapp revision list \
  --name $CONTAINER_APP_NAME \
  --resource-group $RESOURCE_GROUP \
  --output table
```

### Step 9.3: Backup Database

```bash
# Cosmos DB automatic backups are enabled by default
# Verify backup policy
az cosmosdb show \
  --name $COSMOS_ACCOUNT \
  --resource-group $RESOURCE_GROUP \
  --query backupPolicy

# Request point-in-time restore (if needed)
# Contact Azure support or use Azure Portal
```

---

## 10. Troubleshooting

### Common Issues

#### Issue 1: Container App Not Starting

```bash
# Check logs for errors
az containerapp logs show \
  --name $CONTAINER_APP_NAME \
  --resource-group $RESOURCE_GROUP \
  --tail 200

# Common causes:
# - Invalid MongoDB connection string
# - Missing environment variables
# - Insufficient memory/CPU
```

#### Issue 2: Database Connection Failures

```bash
# Verify Cosmos DB connection string format
# Must include: ?ssl=true&replicaSet=globaldb&retrywrites=false

# Test connection from local machine
mongosh "$MONGODB_URI"

# Check Cosmos DB firewall rules
az cosmosdb show \
  --name $COSMOS_ACCOUNT \
  --resource-group $RESOURCE_GROUP \
  --query ipRules
```

#### Issue 3: Screenshot Upload Failures

```bash
# Verify storage account access
az storage account show \
  --name $STORAGE_ACCOUNT \
  --resource-group $RESOURCE_GROUP

# Test blob upload
echo "test" > test.txt
az storage blob upload \
  --account-name $STORAGE_ACCOUNT \
  --account-key $STORAGE_KEY \
  --container-name synthetic-screenshots \
  --name test.txt \
  --file test.txt

# Check container app has correct storage credentials
az containerapp show \
  --name $CONTAINER_APP_NAME \
  --resource-group $RESOURCE_GROUP \
  --query properties.template.containers[0].env
```

#### Issue 4: High Memory Usage

```bash
# Increase memory allocation
az containerapp update \
  --name $CONTAINER_APP_NAME \
  --resource-group $RESOURCE_GROUP \
  --memory 4.0Gi

# Reduce concurrent browsers
az containerapp update \
  --name $CONTAINER_APP_NAME \
  --resource-group $RESOURCE_GROUP \
  --set-env-vars MAX_CONCURRENT_BROWSERS=2
```

### Debug Commands

```bash
# Execute command in running container
az containerapp exec \
  --name $CONTAINER_APP_NAME \
  --resource-group $RESOURCE_GROUP \
  --command /bin/bash

# View environment variables
az containerapp show \
  --name $CONTAINER_APP_NAME \
  --resource-group $RESOURCE_GROUP \
  --query properties.template.containers[0].env

# Restart container app
az containerapp revision restart \
  --name $CONTAINER_APP_NAME \
  --resource-group $RESOURCE_GROUP
```

---

## 11. Cost Optimization

### Estimated Monthly Costs (USD)

| Resource | Development | Production |
|----------|-------------|------------|
| Container Apps | $10-15 | $50-100 |
| Cosmos DB (400 RU/s) | $5-10 | $25-50 |
| Blob Storage (10GB) | $0.50-1 | $2-5 |
| Container Registry | $5 | $20 |
| Application Insights | $0-2 | $5-10 |
| **Total** | **$22-40** | **$100-200** |

### Cost Reduction Tips

```bash
# 1. Use serverless Cosmos DB for development
az cosmosdb create \
  --name $COSMOS_ACCOUNT \
  --resource-group $RESOURCE_GROUP \
  --kind MongoDB \
  --capabilities EnableServerless

# 2. Reduce minimum replicas during off-hours
az containerapp update \
  --name $CONTAINER_APP_NAME \
  --resource-group $RESOURCE_GROUP \
  --min-replicas 0  # Scale to zero when idle

# 3. Use cool tier for old screenshots
az storage account update \
  --name $STORAGE_ACCOUNT \
  --resource-group $RESOURCE_GROUP \
  --access-tier Cool

# 4. Enable lifecycle management for blob storage
az storage account management-policy create \
  --account-name $STORAGE_ACCOUNT \
  --resource-group $RESOURCE_GROUP \
  --policy @lifecycle-policy.json
```

Create `lifecycle-policy.json`:

```json
{
  "rules": [
    {
      "enabled": true,
      "name": "move-old-screenshots-to-cool",
      "type": "Lifecycle",
      "definition": {
        "actions": {
          "baseBlob": {
            "tierToCool": {
              "daysAfterModificationGreaterThan": 30
            },
            "delete": {
              "daysAfterModificationGreaterThan": 90
            }
          }
        },
        "filters": {
          "blobTypes": ["blockBlob"],
          "prefixMatch": ["synthetic-screenshots/"]
        }
      }
    }
  ]
}
```

---

## Summary

You've successfully deployed SynthMon to Azure! Here's what you've accomplished:

✅ Created Azure resources (ACR, Cosmos DB, Blob Storage, Container Apps)  
✅ Built and pushed Docker image to Azure Container Registry  
✅ Deployed application with auto-scaling and health checks  
✅ Configured environment variables and secrets  
✅ Set up monitoring and logging  

### Next Steps

1. **Configure SendGrid** - Add your SendGrid API key for email alerts
2. **Set up custom domain** - Point your domain to the container app
3. **Create monitoring flows** - Add your first synthetic monitoring flows
4. **Install Watcher CLI** - Deploy agents to monitor cron jobs
5. **Configure alerts** - Set up alert channels for failures

### Quick Access

```bash
# Application URL
echo "https://$APP_URL"

# View logs
az containerapp logs show --name $CONTAINER_APP_NAME --resource-group $RESOURCE_GROUP --follow

# Update application
docker build -t synthmon:latest -f dockerfile .
docker tag synthmon:latest $ACR_LOGIN_SERVER/synthmon:latest
docker push $ACR_LOGIN_SERVER/synthmon:latest
az containerapp update --name $CONTAINER_APP_NAME --resource-group $RESOURCE_GROUP --image $ACR_LOGIN_SERVER/synthmon:latest
```

### Support

- **Documentation**: See `ARCHITECTURE.md` for detailed architecture
- **Issues**: Check logs with `az containerapp logs show`
- **Updates**: Push new images to ACR and update container app

---

**Deployment Complete! 🎉**
