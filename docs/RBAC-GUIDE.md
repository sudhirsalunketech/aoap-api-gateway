# RBAC System - Complete Guide

**Version:** 2.0  
**Last Updated:** February 2026

---

## 📋 Table of Contents

1. [Quick Start](#quick-start)
2. [System Overview](#system-overview)
3. [Roles & Permissions](#roles--permissions)
4. [Setup & Deployment](#setup--deployment)
5. [Testing](#testing)
6. [RBAC Toggle Feature](#rbac-toggle-feature)
7. [Troubleshooting](#troubleshooting)
8. [Quick Reference](#quick-reference)

---

## Quick Start

### What is RBAC?

Role-Based Access Control system that restricts API access based on user roles. Each role has specific permissions that control what endpoints they can access.

### Key Concepts

- **Roles**: User assignments (e.g., `ROLE_SUPER_ADMIN`, `ROLE_RESERVATION_STAFF`)
- **Permissions**: Access rights (e.g., `booking.*`, `staff.list.read`)
- **JWT**: Carries user roles for authentication
- **API Keys**: Inherit permissions from their owner's roles

### How It Works

```
1. User logs in → JWT issued with roles
2. User makes API request with JWT
3. Gateway checks: Does user's role have required permission?
4. ✅ Allow or ❌ Deny (403)
```

---

## System Overview

### Architecture

```
┌─────────────────────────────────────────────────────────┐
│                     API Gateway                          │
│  ┌──────────────┐  ┌──────────────┐  ┌──────────────┐  │
│  │ Auth         │  │ Permission   │  │ Proxy        │  │
│  │ Middleware   │─→│ Resolver     │─→│ Middleware   │  │
│  └──────────────┘  └──────────────┘  └──────────────┘  │
│         ↓                  ↓                  ↓          │
│  ┌──────────────────────────────────────────────────┐  │
│  │ Config Files (JSON)                              │  │
│  │ • roles-permissions.json (role → permissions)   │  │
│  │ • auth.json (routes → permissions)              │  │
│  │ • booking.json (routes → permissions)           │  │
│  └──────────────────────────────────────────────────┘  │
└─────────────────────────────────────────────────────────┘
                           ↓
              ┌────────────────────────┐
              │  Downstream Services   │
              │  • Auth (9191)        │
              │  • Booking (9292)     │
              │  • Payment (9393)     │
              └────────────────────────┘
```

### Permission Matching Rules

**Wildcard Support:**
```
"*"                    → Everything
"booking.*"            → booking.read, booking.create, booking.*.anything
"booking.*.read"       → booking.list.read, booking.single.read (3 parts)
"*.*.read"             → any.module.read (3 parts)
```

**Allow/Deny Logic:**
- **Deny ALWAYS wins** over allow
- User needs **ANY** of the required permissions (OR logic)
- Multiple roles: permissions are combined (union)

**Example:**
```json
{
  "allowed": ["*"],
  "denied": ["payment.delete"]
}
// Result: Can do everything EXCEPT delete payments
```

---

## Roles & Permissions

### System Roles

| Role | Description | Typical Permissions |
|------|-------------|---------------------|
| `ROLE_SUPER_ADMIN` | Full system access | `["*"]` |
| `ROLE_ADMIN` | Admin access (no critical settings) | `["*"]`, denied: `["settings.*.update"]` |
| `ROLE_RESERVATION_MANAGER` | Manage reservations & team | `booking.*`, `staff.read`, `guests.*` |
| `ROLE_RESERVATION_STAFF` | Handle reservations | `booking.*`, `guests.read` |
| `ROLE_HOUSEKEEPING_MANAGER` | Manage housekeeping | `housekeeping.*`, `staff.read` |
| `ROLE_HOUSEKEEPING_STAFF` | Cleaning tasks | `housekeeping.tasks.*`, `housekeeping.inventory.read` |
| `ROLE_MAINTENANCE_MANAGER` | Manage maintenance | `maintenance.*`, `staff.read` |
| `ROLE_MAINTENANCE_STAFF` | Repair tasks | `maintenance.tasks.*`, `maintenance.inventory.read` |
| `ROLE_ACCOUNTANT` | Financial access | `payment.*`, `booking.read`, `analytics.*` |
| `ROLE_MARKETING_LEAD` | Marketing campaigns | `marketing.*`, `guests.read`, `analytics.*` |

### Permission Categories

```
Authentication:
  - public          → No auth required
  - authenticated   → JWT required (no role check)

Staff Management:
  - staff.list.read
  - staff.create
  - staff.update
  - staff.delete

Booking:
  - booking.reservations.read
  - booking.check-in
  - booking.check-out
  - booking.cancel

Guests:
  - guests.read
  - guests.create
  - guests.update
  - guests.delete

Payment:
  - payment.read
  - payment.create
  - payment.refund.create

Settings:
  - settings.read
  - settings.*.update
```

### Configuration Files

**Location:** `aoap-api-gateway/config/`

#### 1. `roles-permissions.json`

Maps roles to their allowed/denied permissions:

```json
{
  "roles": [
    {
      "name": "ROLE_SUPER_ADMIN",
      "allowed": ["*"],
      "denied": []
    },
    {
      "name": "ROLE_RESERVATION_STAFF",
      "allowed": [
        "booking.*",
        "guests.read",
        "guests.create",
        "guests.update"
      ],
      "denied": [
        "booking.cancel",
        "guests.delete"
      ]
    }
  ]
}
```

#### 2. Service Route Files (`auth.json`, `booking.json`, etc.)

Maps API routes to required permissions:

```json
{
  "serviceName": "booking",
  "rbacRules": [
    {
      "route": "/api/booking-requests",
      "method": "GET",
      "permissions": ["booking.reservations.read"]
    },
    {
      "route": "/api/booking-requests/check-in/:id",
      "method": "POST",
      "permissions": ["booking.check-in"]
    }
  ]
}
```

---

## Setup & Deployment

### Prerequisites

- PostgreSQL database running
- All services built and ready
- Backup of database created

### Step 1: Run Database Migrations

```bash
# Connect to database
psql -h localhost -U postgres -d aoap

# Run migrations
\i /path/to/aoap-data-layer/migrations/001_rbac_add_missing_columns.sql
\i /path/to/aoap-data-layer/migrations/002_rbac_seed_system_roles.sql

# Verify roles created
SELECT role_id, role_name, is_system 
FROM staff.roles 
WHERE is_system = true;

# Expected: 11 system roles (role_id 8-18)
```

### Step 2: Assign Roles to Users

```sql
-- Assign ROLE_SUPER_ADMIN to existing admins
INSERT INTO staff.user_roles (staff_id, role_id, assigned_at, assigned_by, is_active)
SELECT
    ur.staff_id,
    8, -- ROLE_SUPER_ADMIN role_id
    NOW(),
    'system',
    true
FROM staff.user_roles ur
WHERE ur.role_id = 1 AND ur.is_active = true
ON CONFLICT DO NOTHING;

-- Verify assignments
SELECT
    u.staff_id,
    u.email,
    r.role_name,
    ur.is_active
FROM staff.user_roles ur
JOIN staff.users u ON ur.staff_id = u.staff_id
JOIN staff.roles r ON ur.role_id = r.role_id
WHERE ur.is_active = true
ORDER BY u.staff_id;
```

### Step 3: Configure Environment

**File:** `aoap-api-gateway/.env`

```bash
# RBAC Configuration
RBAC_ENABLED=true  # Enable RBAC (default: true)
```

### Step 4: Build & Deploy Services

```bash
# 1. Data Layer
cd aoap-data-layer
npm run build

# 2. Auth Service
cd ../aoap-auth-ums-service
npm install
npm run build
npm run start:dev

# 3. API Gateway
cd ../aoap-api-gateway
npm install
npm run build
npm run start:dev

# Check logs for:
# [AuthMiddleware] RBAC System: ENABLED
```

### Step 5: Verify Setup

```bash
# Check gateway is running
curl http://localhost:9090/health

# Check auth service is running
curl http://localhost:9191/health
```

---

## Testing

### 🔐 JWT Authentication Testing

#### 1. Login and Get JWT

```bash
# Login as Super Admin
curl -X POST http://localhost:9090/api/staff/signin \
  -H "Content-Type: application/json" \
  -d '{
    "email": "admin@aoap.com",
    "password": "your-password"
  }'

# Response:
{
  "access_token": "eyJhbGciOiJSUzI1NiIsInR5cCI6IkpXVCJ9...",
  "user": {
    "sub": "1",
    "email": "admin@aoap.com",
    "roles": ["ROLE_SUPER_ADMIN"]
  }
}
```

#### 2. Decode JWT (Verify Roles)

Go to [jwt.io](https://jwt.io) and paste the token. Verify payload contains:

```json
{
  "sub": "1",
  "email": "admin@aoap.com",
  "type": "staff",
  "roles": ["ROLE_SUPER_ADMIN"],
  "iat": 1234567890,
  "exp": 1234567890
}
```

#### 3. Test Super Admin Access (Should Pass)

```bash
# Set token
TOKEN="eyJhbGciOiJSUzI1NiIsInR5cCI6IkpXVCJ9..."

# Test: List staff (requires staff.list.read)
curl -X GET http://localhost:9090/api/staff/list \
  -H "Authorization: Bearer $TOKEN"

# Expected: 200 OK ✅

# Test: Create booking (requires booking.create)
curl -X POST http://localhost:9090/api/booking-requests \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"guestName": "Test Guest"}'

# Expected: 200 OK ✅
```

#### 4. Test Reservation Staff Access (Mixed Results)

```bash
# Login as Reservation Staff
curl -X POST http://localhost:9090/api/staff/signin \
  -H "Content-Type: application/json" \
  -d '{
    "email": "staff@example.com",
    "password": "password"
  }'

TOKEN="<new-token>"

# Test: View bookings (requires booking.reservations.read)
curl -X GET http://localhost:9090/api/booking-requests \
  -H "Authorization: Bearer $TOKEN"

# Expected: 200 OK ✅ (has permission)

# Test: Delete staff (requires staff.delete)
curl -X DELETE http://localhost:9090/api/staff/123 \
  -H "Authorization: Bearer $TOKEN"

# Expected: 403 Forbidden ❌ (no permission)
{
  "message": "Forbidden: Insufficient permissions.",
  "required": ["staff.delete"]
}
```

### 🔑 API Key Testing

#### 1. Generate API Key

```bash
# Login first to get JWT
TOKEN="<your-jwt-token>"

# Generate API key
curl -X POST http://localhost:9090/api/auth/api-keys/generate \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "name": "Test API Key",
    "expiresInDays": 30
  }'

# Response:
{
  "apiKeyId": "uuid-here",
  "apiKey": "sk_live_abc123xyz...",  # ← Save this!
  "name": "Test API Key",
  "ownerId": "1",
  "permissions": [],  # Empty - inherits from owner
  "expiresAt": "2026-03-05T00:00:00.000Z"
}
```

**Important:** API keys inherit roles from their owner. The `permissions` field is empty because permissions are resolved from roles at runtime.

#### 2. Test API Key Access

```bash
# Set API key
API_KEY="sk_live_abc123xyz..."

# Test: List staff (owner has ROLE_SUPER_ADMIN → has staff.list.read)
curl -X GET http://localhost:9090/api/staff/list \
  -H "X-API-Key: $API_KEY"

# Expected: 200 OK ✅

# Test: Create booking
curl -X POST http://localhost:9090/api/booking-requests \
  -H "X-API-Key: $API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"guestName": "API Test Guest"}'

# Expected: 200 OK ✅
```

#### 3. Test API Key with Limited Role Owner

```bash
# Create user with ROLE_RESERVATION_STAFF (limited permissions)
# Assign role_id=12 (ROLE_RESERVATION_STAFF) to a test user

# Login as that user
curl -X POST http://localhost:9090/api/staff/signin \
  -H "Content-Type: application/json" \
  -d '{
    "email": "limited@example.com",
    "password": "password"
  }'

TOKEN="<limited-user-token>"

# Generate API key for limited user
curl -X POST http://localhost:9090/api/auth/api-keys/generate \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "name": "Limited User Key",
    "expiresInDays": 30
  }'

LIMITED_API_KEY="<returned-key>"

# Test: View bookings (should pass - has booking.*)
curl -X GET http://localhost:9090/api/booking-requests \
  -H "X-API-Key: $LIMITED_API_KEY"

# Expected: 200 OK ✅

# Test: Delete staff (should fail - no staff.delete)
curl -X DELETE http://localhost:9090/api/staff/123 \
  -H "X-API-Key: $LIMITED_API_KEY"

# Expected: 403 Forbidden ❌
```

#### 4. Admin Creating API Key for Another User

```bash
# Login as admin (ROLE_SUPER_ADMIN or ROLE_ADMIN)
TOKEN="<admin-token>"

# Create API key for target user
curl -X POST http://localhost:9090/api/auth/api-keys/generate \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "name": "API Key for User 5",
    "targetUserId": "5",
    "expiresInDays": 90
  }'

# API key will inherit roles from user 5 (not the admin)
```

#### 5. List and Revoke API Keys

```bash
TOKEN="<your-jwt-token>"

# List your API keys
curl -X GET http://localhost:9090/api/auth/api-keys \
  -H "Authorization: Bearer $TOKEN"

# Response:
{
  "apiKeys": [
    {
      "apiKeyId": "uuid-1",
      "name": "Test API Key",
      "isActive": true,
      "expiresAt": "2026-03-05T00:00:00.000Z",
      "createdAt": "2026-02-05T00:00:00.000Z"
    }
  ]
}

# Revoke an API key
curl -X DELETE http://localhost:9090/api/auth/api-keys/uuid-1 \
  -H "Authorization: Bearer $TOKEN"

# Expected: 200 OK
```

### Testing Checklist

- [ ] **Super Admin** can access all endpoints
- [ ] **Admin** blocked from `settings.*.update`
- [ ] **Reservation Staff** can view/create bookings, cannot delete staff
- [ ] **Housekeeping Staff** cannot access booking endpoints
- [ ] **API Key** inherits owner's roles correctly
- [ ] **API Key** with limited role owner respects permissions
- [ ] **Admin-created API Key** inherits target user's roles
- [ ] **Revoked API Key** returns 401 Unauthorized
- [ ] **403 errors** logged in API Gateway with clear messages
- [ ] **JWT without roles** (old tokens) handled gracefully

### Expected Results by Role

#### ROLE_SUPER_ADMIN
✅ GET /api/staff/list  
✅ POST /api/booking-requests  
✅ DELETE /api/staff/123  
✅ POST /api/payment/refund  

#### ROLE_RESERVATION_STAFF
✅ GET /api/booking-requests  
✅ POST /api/booking-requests  
❌ DELETE /api/staff/123 (403)  
❌ POST /api/payment/refund (403)  

#### ROLE_HOUSEKEEPING_STAFF
❌ GET /api/booking-requests (403)  
❌ GET /api/staff/list (403)  
✅ GET /api/housekeeping/tasks  
✅ POST /api/housekeeping/tasks/:id/complete  

---

## RBAC Toggle Feature

### Overview

Toggle RBAC on/off via environment variable. Useful for:
- Development/debugging without permission constraints
- Gradual rollout (deploy with RBAC off, enable when ready)
- Emergency fallback if issues arise

### Configuration

**File:** `aoap-api-gateway/.env`

```bash
# Enable RBAC (default, recommended for production)
RBAC_ENABLED=true

# Disable RBAC (legacy authentication-only mode)
RBAC_ENABLED=false
```

### Behavior Comparison

| Aspect | RBAC Enabled (true) | RBAC Disabled (false) |
|--------|-------------------|---------------------|
| **Public routes** | ✅ Allowed | ✅ Allowed |
| **JWT validation** | ✅ Required | ✅ Required |
| **Permission checks** | ✅ Enforced | ❌ **Skipped** |
| **Authorization** | Full RBAC | Auth only |
| **Production ready** | ✅ Yes | ⚠️ Testing only |

### Example: RBAC Disabled

```bash
# Set in .env
RBAC_ENABLED=false

# Restart gateway
cd aoap-api-gateway
npm run start:dev

# Logs show:
[AuthMiddleware] RBAC System: DISABLED

# Now ANY authenticated user can access ANY protected route:
# User with ROLE_RESERVATION_STAFF can access admin endpoints ⚠️
```

### When to Use

**✅ Use RBAC Disabled:**
- Local development (testing without role constraints)
- Debugging authentication issues
- Emergency production fallback (temporary)

**❌ Don't Use RBAC Disabled:**
- Production environments (security risk!)
- When testing permission logic
- After RBAC is stable

### Rollout Strategy

```
Phase 1: Deploy with RBAC_ENABLED=false
  → Ensure no auth issues
  → Monitor logs

Phase 2: Enable in staging (RBAC_ENABLED=true)
  → Test all roles
  → Verify permissions

Phase 3: Enable in production (RBAC_ENABLED=true)
  → Monitor for 403 errors
  → Have rollback plan ready
```

---

## Troubleshooting

### Issue: Users Getting 403 Forbidden

**Symptoms:**
```json
{
  "message": "Forbidden: Insufficient permissions.",
  "required": ["booking.check-in"]
}
```

**Diagnosis:**
1. Check user's roles:
   ```sql
   SELECT u.email, r.role_name
   FROM staff.users u
   JOIN staff.user_roles ur ON u.staff_id = ur.staff_id
   JOIN staff.roles r ON ur.role_id = r.role_id
   WHERE u.email = 'user@example.com' AND ur.is_active = true;
   ```

2. Check role permissions in `config/roles-permissions.json`:
   ```bash
   cat aoap-api-gateway/config/roles-permissions.json | jq '.roles[] | select(.name=="ROLE_RESERVATION_STAFF")'
   ```

3. Check route permissions in service JSON:
   ```bash
   cat aoap-api-gateway/config/booking.json | jq '.rbacRules[] | select(.route=="/api/booking-requests/check-in/:id")'
   ```

**Solutions:**
- Add missing permission to role's `allowed` list
- Verify route permission string matches exactly
- Check for deny rules blocking access
- Ensure user has an active role assignment

---

### Issue: JWT Missing Roles

**Symptoms:**
- JWT doesn't contain `roles` array
- All requests return 403 (even for super admin)

**Diagnosis:**
```bash
# Decode JWT at jwt.io
# Check if payload has "roles": ["ROLE_..."]
```

**Solutions:**
1. Check auth service is fetching roles on login:
   ```typescript
   // In aoap-auth-ums-service/src/auth/staff-auth/staff-auth.service.ts
   const userRoles = await this.usersRepo.findUserRolesWithDetails(user.staffId);
   ```

2. Verify JWT generation includes roles:
   ```typescript
   const payload = {
     sub: user.staffId,
     email: user.email,
     type: 'staff',
     roles: roleNames, // ← Must be present
   };
   ```

3. Re-login to get new JWT with roles

---

### Issue: API Key Returns 401 Unauthorized

**Symptoms:**
```json
{
  "message": "Unauthorized: Invalid API key"
}
```

**Diagnosis:**
```sql
-- Check API key in database
SELECT api_key_id, name, is_active, expires_at, owner_id
FROM staff.api_keys
WHERE api_key_id = 'your-key-id';
```

**Solutions:**
- Ensure API key is active (`is_active = true`)
- Check expiration date (`expires_at > NOW()`)
- Verify API key string is correct (starts with `sk_live_`)
- Check owner has active roles assigned

---

### Issue: RBAC Not Disabling

**Symptoms:**
- Set `RBAC_ENABLED=false` but permission checks still happen

**Solutions:**
1. Restart API Gateway (env changes require restart)
   ```bash
   cd aoap-api-gateway
   npm run start:dev
   ```

2. Check logs for confirmation:
   ```
   [AuthMiddleware] RBAC System: DISABLED
   ```

3. Clear any cached environment variables:
   ```bash
   unset RBAC_ENABLED
   export RBAC_ENABLED=false
   npm run start:dev
   ```

---

### Issue: Permission Wildcard Not Matching

**Symptoms:**
- User has `booking.*` but can't access `POST /api/booking-requests`
- Route requires `booking.reservations.create`

**Explanation:**

Wildcard matching rules:
```
"booking.*"              → Matches: booking.reservations.create ✅
"booking.reservations.*" → Matches: booking.reservations.create ✅
"booking.*.create"       → Matches: booking.reservations.create ✅ (3 parts)
"*.reservations.create"  → Matches: booking.reservations.create ✅ (3 parts)
```

**Solution:**
- Ensure wildcard pattern is correct
- Check for typos in permission strings
- Verify permission has correct number of parts

---

### Issue: Multiple Roles Conflict

**Symptoms:**
- User has `ROLE_ADMIN` (allowed: `*`, denied: `settings.*.update`)
- Also has `ROLE_RESERVATION_MANAGER` (allowed: `booking.*`)
- Cannot update settings

**Explanation:**

**Deny rules from ANY role apply to user.** This is by design for security.

**Solution:**
- If user needs settings access, remove them from `ROLE_ADMIN`
- Or modify `ROLE_ADMIN` denied list
- Keep in mind: **Deny ALWAYS wins**

---

### Debugging Commands

```bash
# Check API Gateway logs
cd aoap-api-gateway
tail -f logs/app.log

# Check auth service logs
cd aoap-auth-ums-service
tail -f logs/app.log

# Test JWT structure
curl -X POST http://localhost:9090/api/staff/signin \
  -H "Content-Type: application/json" \
  -d '{"email": "admin@aoap.com", "password": "pass"}' | jq '.access_token' | tr -d '"' | pbcopy

# Then paste at jwt.io

# Check database role assignments
psql -h localhost -U postgres -d aoap -c "
SELECT u.email, r.role_name, ur.is_active
FROM staff.users u
JOIN staff.user_roles ur ON u.staff_id = ur.staff_id
JOIN staff.roles r ON ur.role_id = r.role_id
WHERE ur.is_active = true;
"
```

---

## Quick Reference

### Environment Variables

```bash
# aoap-api-gateway/.env
RBAC_ENABLED=true          # Enable/disable RBAC (default: true)
JWT_PUBLIC_KEY_PATH=...    # Path to JWT public key
POSTGRES_HOST=...          # Database connection
```

### Key Files

```
aoap-api-gateway/config/
  ├── roles-permissions.json    # Role → permissions mapping
  ├── auth.json                 # Auth service routes
  ├── booking.json              # Booking service routes
  ├── payment.json              # Payment service routes
  └── routing.json              # Service routing config

aoap-data-layer/migrations/
  ├── 001_rbac_add_missing_columns.sql
  └── 002_rbac_seed_system_roles.sql

aoap-api-gateway/src/auth/
  ├── middleware/auth.middleware.ts           # RBAC enforcement
  └── services/permission-resolver.service.ts # Permission logic
```

### Common SQL Queries

```sql
-- List all system roles
SELECT role_id, role_name, description
FROM staff.roles
WHERE is_system = true
ORDER BY role_id;

-- Check user's roles
SELECT u.email, r.role_name, ur.assigned_at
FROM staff.users u
JOIN staff.user_roles ur ON u.staff_id = ur.staff_id
JOIN staff.roles r ON ur.role_id = r.role_id
WHERE u.email = 'user@example.com' AND ur.is_active = true;

-- Assign role to user
INSERT INTO staff.user_roles (staff_id, role_id, assigned_by)
VALUES (
  (SELECT staff_id FROM staff.users WHERE email = 'user@example.com'),
  (SELECT role_id FROM staff.roles WHERE role_name = 'ROLE_RESERVATION_STAFF'),
  'admin@example.com'
);

-- List user's API keys
SELECT api_key_id, name, is_active, expires_at, created_at
FROM staff.api_keys
WHERE owner_id = (SELECT staff_id FROM staff.users WHERE email = 'user@example.com')
ORDER BY created_at DESC;

-- Revoke API key
UPDATE staff.api_keys
SET is_active = false, revoked_at = NOW()
WHERE api_key_id = 'uuid-here';
```

### HTTP Response Codes

| Code | Meaning | Reason |
|------|---------|--------|
| 200 | OK | Request successful, permission granted |
| 401 | Unauthorized | Missing/invalid JWT or API key |
| 403 | Forbidden | Valid auth but insufficient permissions |
| 404 | Not Found | Route doesn't exist |
| 500 | Server Error | Internal error (check logs) |

### Testing Quick Commands

```bash
# Login
curl -X POST http://localhost:9090/api/staff/signin \
  -H "Content-Type: application/json" \
  -d '{"email": "admin@aoap.com", "password": "pass"}'

# Test with JWT
curl -X GET http://localhost:9090/api/staff/list \
  -H "Authorization: Bearer <token>"

# Generate API key
curl -X POST http://localhost:9090/api/auth/api-keys/generate \
  -H "Authorization: Bearer <token>" \
  -H "Content-Type: application/json" \
  -d '{"name": "Test Key", "expiresInDays": 30}'

# Test with API key
curl -X GET http://localhost:9090/api/booking-requests \
  -H "X-API-Key: <api-key>"
```

### Support

For issues not covered here:
1. Check API Gateway logs: `tail -f aoap-api-gateway/logs/app.log`
2. Verify database role assignments (SQL above)
3. Test with RBAC disabled to isolate issue
4. Check JWT contains roles at [jwt.io](https://jwt.io)
5. Verify config files are valid JSON

---

**Last Updated:** February 2026  
**Maintained By:** Engineering Team
