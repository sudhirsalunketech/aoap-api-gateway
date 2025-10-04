# AOAP API Gateway

This service is the single, public-facing entry point for the AOAP microservices ecosystem. It is responsible for routing, security, and auditing all incoming traffic before it reaches any internal backend service.

## ✨ Core Concepts

This gateway is designed to be minimal, stateless, and highly configurable. Its primary responsibilities are:

- **Request Routing**: Intelligently forwards incoming requests to the appropriate downstream microservice based on URL path prefixes.
- **JWT Authentication**: Validates `Bearer` tokens on all protected routes, rejecting any unauthorized or invalid requests.
- **Role-Based Access Control (RBAC)**: Enforces fine-grained permissions for every route by checking user roles against a centralized, JSON-based configuration.
- **Audit Logging**: Logs metadata for every incoming request (successful or not) to a MongoDB database for security and monitoring.
- **Centralized Configuration**: All routing and RBAC rules are managed in simple JSON files, allowing for changes without code deployments.

---

## 📚 Table of Contents

1. [Setup & Local Development](#-setup--local-development)
2. [Testing the Full Flow with `curl`](#-testing-the-full-flow-with-curl)
3. [Contributing: Adding a New Service](#-contributing-adding-a-new-service)
4. [Core Architectural Principles](#️-core-architectural-principles)

---

## 🚀 Setup & Local Development

Follow these steps to get the API Gateway running on your local machine for development and testing.

### 1. Prerequisites

Before you begin, ensure you have the following running:

- **Node.js** (v22.19.0)
- **MongoDB**: The gateway requires a running MongoDB instance for audit logging.
- **Mock Services**: At least the `aoap-auth-ums-service` is needed to test the authentication flow.

### 2. Installation

Clone the repository and install the necessary dependencies.

```bash
git clone https://gitlab.com/aoap/aoap-api-gateway.git
cd aoap-api-gateway
npm install
```

### 3. Environment Configuration

The gateway is configured using environment variables. Create a `.env` file in the root of the project by copying the example file.

```bash
cp .env.example .env
```

Now, edit the `.env` file with your local configuration.

`.env`:

```
NODE_ENV=development
PORT=9090

# IMPORTANT: This MUST match the private key used by your authentication service to sign the tokens.
JWT_PUBLIC_KEY_PATH="keys/public.key" # same as in aoap-auth-ums-service

MONGO_URI="mongodb://username:password@localhost:27017/gateway?authSource=admin"

ALLOWED_ORIGINS="*"
ALLOWED_HEADERS="Content-Type,Authorization"

# Service URLs for Microservices
AUTH_URL=http://localhost:9191
BOOKING_URL=http://localhost:9292
PAYMENT_URL=http://localhost:9393
MAINTENANCE_URL=http://localhost:9494
NOTIFICATION_URL=http://localhost:9595
REPORTING_URL=http://localhost:9696
CONNECTOR_URL=http://localhost:9797
```

### 4. Running the Gateway

Start the gateway in development mode, which supports hot-reloading.

```bash
npm run start:dev
```

The API Gateway should now be running, typically on port `3000`.

---

## 🧪 Testing the Full Flow with `curl`

You can test the entire security and routing pipeline using `curl`. Make sure the API Gateway and the `aoap-auth-ums-service` are running.

**1. Attempt to access a protected route (should fail with 401)**

```bash
curl -i http://localhost:9090/api/auth/login

# Expected Response: HTTP/1.1 401 Unauthorized
```

**2. Log in via the public `/login` route to get a token**

```bash
# This sends a request through the gateway to the auth service
curl -s -X POST \
  -H "Content-Type: application/json" \
  -d '{"username":"admin"}' \
  http://localhost:9090/api/auth/login

# Expected Response: HTTP/1.1 200 OK
```

**3. Access the protected route with the token (should succeed)**

```bash
curl -i -H "Authorization: Bearer $TOKEN" http://localhost:9090/api/auth/protected

# Expected Response: HTTP/1.1 200 OK
```

---

## 🛠️ Contributing: Adding a New Service

Onboarding a new downstream microservice is a configuration-only change and is the most common contribution.

### Step 1: Create the RBAC Configuration File

Create a new JSON file in the `config/` directory named after the `serviceName` from the step above (e.g., `new-cool-service.json`). This file defines the permissions for every route in that service.

`config/new-cool-service.json`:

```json
[
  {
    "method": "GET",
    "route": "/api/new-cool-service/health",
    "permissions": ["public"]
  },
  {
    "method": "GET",
    "route": "/api/new-cool-service/items",
    "permissions": ["new-cool-service.items.read", "new-cool-service.*"]
  },
  {
    "method": "POST",
    "route": "/api/new-cool-service/items",
    "permissions": ["new-cool-service.items.write", "new-cool-service.*"]
  }
]
```

### Step 2: Restart the API Gateway

Restart the gateway process to load the new configuration files.

```bash
# Press Ctrl+C in the terminal and then:
npm run start:dev
```

The gateway will now automatically route and protect the endpoints for your new service.

---

## ⚖️ Core Architectural Principles

To ensure the gateway remains fast, secure, and maintainable, adhere to these principles.

> **RULE:** The API Gateway **MUST NOT** contain any business logic. Its sole purpose is to handle cross-cutting concerns like routing, authentication, and logging.

- **Stateless and Minimal**: The gateway should never store session state. Every request should be treated independently, relying on the information within the request itself (like a JWT) to make decisions.

- **Configuration-Driven**: All routing and permission logic is loaded from the `/config` directory at startup. To change routing or permissions, you should only need to modify these JSON files, not the gateway's source code.

- **Middleware-First Architecture**: The gateway's functionality is composed of a strict chain of middleware that executes in a specific order for every request: `Logging` → `Authentication/RBAC` → `Proxying`. This makes the request flow predictable and easy to debug.
<!-- testing push -->
