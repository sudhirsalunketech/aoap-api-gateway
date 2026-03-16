# Bitbucket Pipeline Setup Guide - API Gateway

## Overview

This pipeline automatically:

1. Downloads the latest `aoap-data-layer` package from Bitbucket Downloads
2. Builds the `aoap-api-gateway` service
3. Publishes Docker images to Docker Hub (on `dev`, `stage`, and `main` branches)

---

## Prerequisites

Before setting up this pipeline, you need an API token with the required permissions.

**If you already created a token for `aoap-data-layer`:**

- ✅ You can reuse the same token! No need to create a new one.
- The token needs: `read:repository:bitbucket` and `read:user:bitbucket` scopes
- Skip to [Step 2: Add Repository Variables](#step-2-add-repository-variables)

**If you haven't created a token yet:**

- Follow the detailed instructions in the [Data Layer Pipeline Setup Guide](../aoap-data-layer/BITBUCKET_PIPELINE_SETUP.md#step-1-create-api-token)
- Required scopes:
  - ✅ `read:repository:bitbucket` - Required to download data-layer package
  - ✅ `read:user:bitbucket` - Required for authentication
- **Note:** You don't need `write:repository:bitbucket` for this service (read-only access is sufficient)

---

## Step 1: Add Repository Variables

1. Go to your repository: **Settings** → **Pipelines** → **Repository variables**

2. Add the following variables:

   | Variable Name          | Value                            | Secured    |
   | ---------------------- | -------------------------------- | ---------- |
   | `BB_AUTH_USER`         | Your Atlassian account email     | No         |
   | `BB_AUTH_TOKEN`        | Your API token (from Step 1)     | **Yes** ✅ |
   | `DATA_LAYER_WORKSPACE` | `aoap`                           | No         |
   | `DATA_LAYER_REPO`      | `aoap-data-layer`                | No         |
   | `DOCKER_USERNAME`      | Your Docker Hub username         | No         |
   | `DOCKER_PASSWORD`      | Your Docker Hub password/token   | **Yes** ✅ |
   | `DOCKER_IMAGE_NAME`    | `aoap/aoap` (or your image name) | No         |

   **Important:**
   - `BB_AUTH_USER` must be your **email address**, not your Bitbucket username
   - `BB_AUTH_TOKEN` is the same token you created for data-layer (or a new one with read permissions)
   - `DATA_LAYER_WORKSPACE` and `DATA_LAYER_REPO` specify where to download the data-layer package from
   - Mark `BB_AUTH_TOKEN` and `DOCKER_PASSWORD` as **Secured**

---

## Step 2: How the Pipeline Works

### Trigger Events

The pipeline runs **only** on these three branches:

- ✅ Push to `dev` branch → Build + Docker Push (dev environment)
- ✅ Push to `stage` branch → Build + Docker Push (stage environment)
- ✅ Push to `main` branch → Build + Docker Push (production)

> [!NOTE]
> No pipeline runs on feature branches or other branches — this saves build minutes.

### Pipeline Steps

1. **Install Dependencies with Data Layer**:
   - Downloads latest `aoap-data-layer` package from `${DATA_LAYER_WORKSPACE}/${DATA_LAYER_REPO}` Downloads
   - Installs the package: `npm install ./aoap-aoap-data-layer-{version}.tgz`
   - Installs other dependencies: `npm install`
   - Shows installed data-layer version

2. **Build** - `npm run build`

3. **Build and Push Docker** (dev / stage / main):
   - Builds Docker image with environment-specific tags:
     - `dev` → `aoap-api-gateway-dev-{commit-hash}` and `aoap-api-gateway-dev-latest`
     - `stage` → `aoap-api-gateway-stage-{commit-hash}` and `aoap-api-gateway-stage-latest`
     - `main` → `aoap-api-gateway-prod-{commit-hash}` and `aoap-api-gateway-prod-latest`
   - Pushes both tags to Docker Hub

---

## Step 3: Data Layer Dependency

This pipeline automatically downloads the appropriate `aoap-data-layer` package based on the branch:

- Repository: `aoap/aoap-data-layer`
- Location: Bitbucket Downloads section

### Package Selection

The pipeline downloads the appropriate `aoap-data-layer` package based on branch:

| Branch  | Package Type                     | Example Filename                               |
| ------- | -------------------------------- | ---------------------------------------------- |
| `dev`   | Dev (contains `-dev.`)           | `aoap-aoap-data-layer-0.0.1-dev.abc1234.tgz`   |
| `stage` | Stage (contains `-stage.`)       | `aoap-aoap-data-layer-0.0.1-stage.xyz9999.tgz` |
| `main`  | Stable (no `-dev.` or `-stage.`) | `aoap-aoap-data-layer-0.0.1-920e4c2.tgz`       |

> [!NOTE]
> **Automatic Package Selection**
>
> The pipeline automatically detects your branch and downloads the appropriate package type. No manual configuration needed!

### Prerequisites

- The `aoap-data-layer` pipeline must have run at least once on the corresponding branch
- At least one package of the required type must exist in the Downloads section

### How It Works

1. Pipeline detects current branch (`$BITBUCKET_BRANCH`)
2. Uses Bitbucket API to filter packages by type (dev, stage, or stable)
3. Downloads the latest matching package
4. Installs it before other dependencies

### Three-Branch Promotion Workflow

Always merge data-layer to a branch **before** the corresponding service branch:

```
1. Merge to dev (data-layer) → Publishes -dev.{hash}.tgz
   Merge to dev (api-gateway) → Builds with dev package, pushes aoap-api-gateway-dev-{hash}

2. Merge dev → stage (data-layer) → Publishes -stage.{hash}.tgz
   Merge dev → stage (api-gateway) → Builds with stage package, pushes aoap-api-gateway-stage-{hash}

3. Merge stage → main (data-layer) → Publishes stable {hash}.tgz
   Merge stage → main (api-gateway) → Builds with stable package, pushes aoap-api-gateway-prod-{hash}
```

---

## Troubleshooting

### Pipeline fails with "No data-layer package found"

**Cause:** No package of the required type in Downloads

**Solution:**

1. Check which package type you need:
   - `dev` branch → Needs dev package (contains `-dev.`)
   - `stage` branch → Needs stage package (contains `-stage.`)
   - `main` branch → Needs stable package (excludes `-dev.` and `-stage.`)

2. Go to: https://bitbucket.org/aoap/aoap-data-layer/downloads/

3. Verify the required package exists:
   - Dev: `aoap-aoap-data-layer-{version}-dev.{commit}.tgz`
   - Stage: `aoap-aoap-data-layer-{version}-stage.{commit}.tgz`
   - Stable: `aoap-aoap-data-layer-{version}-{commit}.tgz`

4. If missing, run the `aoap-data-layer` pipeline on the corresponding branch

**Cause:** No package in aoap-data-layer Downloads

**Solution:**

1. Go to: https://bitbucket.org/aoap/aoap-data-layer/downloads/
2. Verify at least one `.tgz` file exists
3. If not, run the `aoap-data-layer` pipeline first

### Pipeline fails with "401 Unauthorized"

**Cause:** Invalid credentials

**Solution:**

- Verify `BB_AUTH_USER` is your **email** (not username)
- Check `BB_AUTH_TOKEN` is correct and not expired
- Ensure token has `read:repository:bitbucket` scope

### Docker push fails

**Cause:** Invalid Docker Hub credentials

**Solution:**

- Verify `DOCKER_USERNAME` is correct
- Check `DOCKER_PASSWORD` is valid
- Ensure you have push access to the Docker repository

### Wrong data-layer version installed

**Cause:** Pipeline always downloads the latest version

**Solution:**

- The pipeline is designed to use the latest version
- If you need a specific version, you'll need to modify the pipeline
- Or pin the version in `package.json` and skip the download step

---

## Docker Images

After successful pipeline run, images are available at:

| Branch  | Tags                                                                       |
| ------- | -------------------------------------------------------------------------- |
| `dev`   | `aoap-api-gateway-dev-{commit-hash}` and `aoap-api-gateway-dev-latest`     |
| `stage` | `aoap-api-gateway-stage-{commit-hash}` and `aoap-api-gateway-stage-latest` |
| `main`  | `aoap-api-gateway-prod-{commit-hash}` and `aoap-api-gateway-prod-latest`   |

Example:

```bash
# Dev environment
docker pull aoap/aoap:aoap-api-gateway-dev-920e4c2
docker pull aoap/aoap:aoap-api-gateway-dev-latest

# Stage environment
docker pull aoap/aoap:aoap-api-gateway-stage-920e4c2

# Production
docker pull aoap/aoap:aoap-api-gateway-prod-920e4c2
docker pull aoap/aoap:aoap-api-gateway-prod-latest
```

---

## Summary

✅ Reuse API token from data-layer (or create new with `read:repository:bitbucket` scope)  
✅ Add `BB_AUTH_USER` (email), `BB_AUTH_TOKEN`, `DATA_LAYER_*` variables, and Docker credentials  
✅ Ensure `aoap-data-layer` has published at least one package per branch  
✅ Push to `dev`, `stage`, or `main` to trigger Docker publish  
✅ Pull Docker images from Docker Hub (use `-dev-`, `-stage-`, or `-prod-` tags)

The pipeline will automatically download the correct data-layer package and build your service!
