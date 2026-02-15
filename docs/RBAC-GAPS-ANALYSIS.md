# RBAC Implementation - Gap Analysis

**Date:** February 2026  
**Status:** Current State Assessment  
**Purpose:** Identify gaps between current RBAC implementation and production-ready systems

---

## Summary

Current implementation provides **endpoint-level access control** (who can call which API). This document identifies missing features needed for a production-ready RBAC system.

---

## Critical Gaps

### 1. Data-Level Access Control (Row-Level Security)

**What's Missing:**  
RBAC only checks "can user call this endpoint?" but not "can user access THIS specific data?"

**Current Behavior:**

```typescript
GET / api / staff / profile / 123;
// ✅ Allowed if user has "staff.profile.read"
// Problem: ANY staff can view ANY profile (including admins, salaries, etc.)
```

**Expected Behavior:**

```typescript
GET / api / staff / profile / 123;
// Regular staff: Only allowed if id=123 matches their own user ID
// Managers: Can view any profile in their department
// Admins: Can view any profile
```

**Real-World Risk:**

- Housekeeping staff viewing admin profiles
- Reservation staff accessing other staff salaries
- No concept of "my data" vs "all data"

**Where to Fix:**

- `profile.controller.ts` - Add ownership checks
- `staff.users.controller.ts` - Restrict list to managers only
- Add service-level filtering based on role + ownership

---

### 2. Access Audit Trail

**What's Missing:**  
No logging of permission checks and data access attempts. Only role assignments are tracked.

**Questions You Can't Answer:**

- Who accessed guest payment data last week?
- How many times did someone try to access admin endpoints?
- What data did the compromised API key access?
- Which staff viewed salary information?

**What Production Systems Log:**

```typescript
{
  auditId: "uuid",
  userId: "123",
  action: "READ",
  resource: "staff.profile",
  resourceId: "456",
  timestamp: "2026-02-05 10:30:00",
  ipAddress: "192.168.1.100",
  userAgent: "Chrome/120",
  granted: true,
  reason: "Has ROLE_ADMIN"
}
```

**Impact:**

- No forensics if data breach occurs
- Can't prove compliance (GDPR/HIPAA requires access logs)
- Can't detect suspicious patterns
- No evidence for investigations

**Needs:**

- New table: `access_audit_log`
- Middleware to log every permission check
- Retention policy (90+ days)

---

### 3. Time-Based & Contextual Permissions

**What's Missing:**  
Roles are permanent. No temporary access, expiration, or time-based rules.

**Use Cases You Can't Handle:**

**Temporary Access:**

```typescript
// Grant contractor ROLE_MAINTENANCE_STAFF for 30 days
// Current: Must manually remember to revoke after 30 days
```

**Time-Based Rules:**

```typescript
// Night shift staff only has access 8PM-8AM
// Weekend manager has elevated permissions Sat-Sun only
// Current: Staff has 24/7 access
```

**Location-Based:**

```typescript
// Staff can only access from office IP
// API keys whitelisted to specific IPs
// Current: Works from anywhere
```

**Current Schema (Missing Fields):**

```typescript
// staff-user-role.entity.ts
assignedAt: Date;
revokedAt?: Date;  // Manual only
// NO: expiresAt, validFrom, validUntil, allowedIPs, allowedTimeRanges
```

**Impact:**

- Must manually track temporary access
- Night auditor can access financial data during day
- Compromised credentials work 24/7 globally

---

### 4. Role Management API

**What's Missing:**  
Zero API endpoints for role management. All done via SQL.

**Current Process:**

```sql
-- Admin must SSH to server and run SQL
INSERT INTO staff.user_roles (staff_id, role_id, assigned_by)
VALUES (123, 8, 'admin@example.com');
```

**Missing Endpoints:**

```typescript
POST   /api/staff/roles/assign          // Assign role to user
POST   /api/staff/roles/revoke          // Revoke role
GET    /api/staff/:id/roles             // Get user's roles
GET    /api/staff/:id/permissions       // Get effective permissions
POST   /api/staff/roles/bulk-assign     // Bulk assignment
GET    /api/roles                        // List available roles
```

**Impact:**

- Admins need database access (security risk)
- No UI-based audit trail
- Can't integrate with onboarding
- Slow process (wait for dev team)
- Frontend can't show "Assign Role" button

---

### 5. Frontend Permissions Endpoint

**What's Missing:**  
No API for frontend to know "what can this user do?" - can't hide/disable buttons dynamically.

**What Frontend Needs:**

```typescript
GET /api/auth/me/permissions

Response:
{
  user: {
    id: "123",
    email: "staff@example.com",
    roles: ["ROLE_RESERVATION_STAFF"]
  },
  permissions: {
    "booking.create": true,
    "booking.delete": false,
    "staff.list": false,
    "guests.update": true,
    "payment.read": false
  }
}
```

**Current Workaround:**

```typescript
// Frontend hardcodes:
if (userRole === 'RESERVATION_STAFF') {
  showDeleteButton = false;
}
// Problem: If backend permissions change, frontend doesn't know
```

**Impact:**

- Frontend/backend permissions drift
- Users see buttons that return 403 (bad UX)
- Must redeploy frontend when rules change
- Can't dynamically enable features

---

### 6. Permission Caching & Performance

**What's Missing:**  
Every request queries database for roles and resolves permissions - no caching.

**Current Flow (Every Request):**

```typescript
1. Extract JWT
2. Query DB: SELECT * FROM staff.user_roles WHERE staff_id = ?
3. Load roles-permissions.json from disk
4. Match wildcards and resolve permissions
5. Check allow/deny lists
// Total: ~50-100ms overhead
```

**At Scale:**

```typescript
1000 req/sec = 1000 DB queries/sec for same user roles
// Wasteful: Same data fetched repeatedly
```

**What Production Systems Use:**

```typescript
// Redis cache:
Key: "user:123:roles"
Value: ["ROLE_SUPER_ADMIN"]
TTL: 300 seconds (5 min)

// Flow:
1. Extract JWT
2. Check Redis (1ms)
3. If miss: Query DB + cache result
4. Resolve permissions (1ms)
// Total: ~2-5ms
```

**Impact:**

- High DB load (roles table hit constantly)
- Slower response times (DB on critical path)
- Can't scale to high traffic
- Database becomes bottleneck

**Needs:**

- Redis integration
- Cache invalidation on role changes
- TTL strategy

---

## High Priority Gaps

### 7. Role Hierarchy & Inheritance

**What's Missing:**  
No parent-child relationship between roles. All permissions listed manually.

**Current (Verbose):**

```json
{
  "name": "ROLE_MANAGER",
  "allowed": [
    "staff.*",
    "guests.*",
    "booking.*",
    "housekeeping.*",
    "notification.send"
  ]
}
```

**Desired (Hierarchy):**

```json
{
  "ROLE_SUPER_ADMIN": {
    "inherits": [],
    "allowed": ["*"]
  },
  "ROLE_ADMIN": {
    "inherits": ["ROLE_MANAGER"],
    "allowed": ["settings.*"]
  },
  "ROLE_MANAGER": {
    "inherits": ["ROLE_RESERVATION_MANAGER"],
    "allowed": ["staff.*", "notification.send"]
  }
}
```

**Impact:**

- Permission duplication (error-prone)
- Adding new permission requires updating multiple roles
- Hard to maintain (10 roles × 20+ permissions)

---

### 8. Conditional/Dynamic Permissions

**What's Missing:**  
Permissions are boolean (yes/no). Can't encode conditions like "only own bookings" or "if amount < $1000".

**What You Can't Express:**

```typescript
// Business rules that need conditions:
// - "Can approve bookings only if created by their team"
// - "Can refund up to $500, need manager above"
// - "Can view guest data only if guest at their property"
// - "Can edit booking only if check-in >24h away"

// Current limitation:
permissions: ['booking.update']; // Boolean only
```

**What Production Systems Have (ABAC):**

```json
{
  "permission": "booking.update",
  "conditions": {
    "booking.createdBy": "{{user.id}}",
    "booking.status": ["pending", "confirmed"],
    "booking.checkIn": { "$gt": "now+24h" }
  }
}
```

**Impact:**

- Business logic leaks into controllers
- Can't centralize access rules
- Same checks duplicated everywhere
- Hard to audit complex rules

---

### 9. IP Whitelisting & Device Tracking

**What's Missing:**  
No restriction on WHERE access comes from.

**Security Controls You Can't Enforce:**

```typescript
// API keys only work from office IP range
// Admin access blocked from foreign countries
// If login from new device, require 2FA
// Alert if super admin logs in from phone

// Current: JWT/API key works from anywhere
```

**Current API Key Schema:**

```typescript
{
  apiKeyId: uuid,
  apiKey: "sk_live_...",
  ownerId: "123"
  // Missing: allowedIPs, blockedCountries, deviceFingerprint
}
```

**Impact:**

- Stolen API key works from attacker's location
- Can't enforce "admin from office only"
- No geo-fencing
- Can't detect credential sharing

---

### 10. Rate Limiting Per Role

**What's Missing:**  
Same rate limits for everyone (or none).

**Desired:**

```typescript
ROLE_SUPER_ADMIN:      1000 req/min  // High trust
ROLE_RESERVATION_STAFF: 100 req/min  // Normal
ROLE_MARKETING_LEAD:     50 req/min  // Mostly reads
API Keys:                30 req/min  // Conservative
```

**Impact:**

- Can't give admins higher throughput
- Runaway script can DoS system
- API keys same limits as humans
- Can't throttle suspicious users

---

## Medium Priority Gaps

### 11. Permission Groups & Templates

**What's Missing:**  
Can't group common permissions for reuse.

**Current (Verbose):**

```json
{
  "name": "ROLE_AUDITOR",
  "allowed": [
    "booking.read",
    "guests.read",
    "payment.read",
    "staff.read",
    "housekeeping.read",
    "maintenance.read"
    // ... 50+ more read permissions
  ]
}
```

**Better (Groups):**

```json
{
  "permissionGroups": {
    "READ_ALL": ["*.read", "*.list.read"],
    "FINANCIAL": ["payment.*", "booking.pricing.*"]
  },
  "roles": {
    "ROLE_AUDITOR": {
      "groups": ["READ_ALL", "FINANCIAL"]
    }
  }
}
```

**Impact:**

- Verbose role definitions
- Error-prone (miss permissions)
- Can't reuse common sets

---

### 12. Emergency Override (Break-Glass)

**What's Missing:**  
No emergency access when RBAC blocks critical ops.

**Scenario:**

```typescript
// Production down, need logs
// Only super admin has access, they're on vacation
// Current: SSH and disable RBAC globally (RBAC_ENABLED=false)
// Risk: Disables security for ALL users
```

**What's Needed:**

```typescript
POST /api/auth/emergency-access
{
  userId: "junior-admin-123",
  reason: "Production down",
  duration: 3600,  // 1 hour
  approvedBy: "cto@example.com"
}

// Result:
// - Temp SUPER_ADMIN for 1 hour
// - Auto-revokes
// - Logged + alert
```

**Impact:**

- Can't handle emergencies gracefully
- Must choose: downtime OR disable security
- No audit of emergency access

---

### 13. Bulk Permission Updates

**What's Missing:**  
Can't update permissions in bulk - must edit JSON manually.

**Scenario:**

```typescript
// Need to change 50+ "booking.*" routes
// Current: Manually edit JSON (error-prone)

// Needed:
POST /api/admin/permissions/bulk-update
{
  filter: { permission: "booking.*" },
  action: "require-approval"
}
```

**Impact:**

- High error chance
- Slow rollout
- No version control

---

### 14. Permission Delegation

**What's Missing:**  
Can't temporarily delegate permissions to others.

**Scenario:**

```typescript
// Manager on vacation, assistant needs approval power
// Current: Give full ROLE_MANAGER (too broad) OR operations stop

// Needed:
POST /api/staff/delegate
{
  delegateTo: "assistant-123",
  permissions: ["booking.approve"],
  expiresAt: "2026-02-10"
}
```

**Impact:**

- Over-permission or blocked operations
- Workaround: credential sharing (security violation)

---

### 15. Multi-Tenancy / Property Scoping

**What's Missing:**  
No concept of "which property can this user access" - all roles are global.

**Scenario:**

```typescript
// Multiple hotel properties:
// Manager A should only see Property 1 data
// Manager B should only see Property 2 data
// Super Admin sees all

// Current: Manager sees ALL properties
```

**Needed Schema:**

```typescript
{
  userId: "123",
  role: "ROLE_MANAGER",
  propertyIds: [1, 3],  // Scoped access
  isGlobal: false
}

// Permission check must verify:
// 1. Does user have permission?
// 2. Does data belong to user's properties?
```

**Impact:**

- Cross-property data leakage
- Can't franchise/expand safely
- Compliance issues

---

## Priority Matrix

| Gap                          | Severity    | Effort | Impact | Priority |
| ---------------------------- | ----------- | ------ | ------ | -------- |
| 1. Data-Level Access Control | 🔴 Critical | Medium | High   | **P0**   |
| 2. Access Audit Trail        | 🔴 Critical | Medium | High   | **P0**   |
| 4. Role Management API       | 🟡 High     | Low    | High   | **P1**   |
| 5. Frontend Permissions      | 🟡 High     | Low    | Medium | **P1**   |
| 6. Permission Caching        | 🟡 High     | Medium | High   | **P1**   |
| 9. IP Whitelisting           | 🟠 Medium   | Medium | Medium | **P2**   |
| 10. Rate Limiting            | 🟠 Medium   | Low    | Medium | **P2**   |
| 3. Time-Based Perms          | 🟠 Medium   | High   | Medium | **P2**   |
| 7. Role Hierarchy            | 🟢 Low      | Medium | Low    | **P3**   |
| 8. Dynamic Perms             | 🟢 Low      | High   | Low    | **P3**   |
| 11. Permission Groups        | 🟢 Low      | Low    | Low    | **P3**   |
| 12. Emergency Override       | 🟢 Low      | Medium | Low    | **P3**   |
| 13. Bulk Updates             | 🟢 Low      | Medium | Low    | **P3**   |
| 14. Delegation               | 🟢 Low      | Medium | Low    | **P3**   |
| 15. Multi-Tenancy            | 🟢 Low      | High   | High   | **P3**   |

---

## Recommended Implementation Plan

### Phase 1: Quick Wins (This Week)

**Goal:** Fix critical security gaps

1. **Data-Level Access Control**
   - Add ownership checks in `profile.controller.ts`
   - Restrict `staff/list` to managers only
   - Time: 2-3 hours

2. **Role Management API**
   - Create `/api/staff/roles/*` endpoints
   - Enable UI-based role assignment
   - Time: 4-5 hours

3. **Frontend Permissions Endpoint**
   - Create `GET /api/auth/me/permissions`
   - Return user's effective permissions
   - Time: 2 hours

---

### Phase 2: Performance & Compliance (This Month)

**Goal:** Scale and audit readiness

4. **Access Audit Logging**
   - Create `access_audit_log` table
   - Log all permission checks
   - Time: 1 day

5. **Permission Caching**
   - Add Redis for role caching
   - Implement cache invalidation
   - Time: 2 days

6. **IP Whitelisting**
   - Add `allowedIPs` to API keys
   - Validate IP in middleware
   - Time: 3-4 hours

---

### Phase 3: Advanced Features (Future)

7. Time-based permissions (expiresAt, validFrom)
8. Role hierarchy with inheritance
9. Multi-tenancy property scoping
10. Emergency override system

---

## Current State Summary

**What Works Today:**

- ✅ Endpoint-level RBAC (who can call which API)
- ✅ JWT-based authentication
- ✅ API key support with role inheritance
- ✅ Wildcard permission matching
- ✅ Allow/deny lists
- ✅ Role assignment audit log
- ✅ RBAC toggle (enable/disable)

**Critical Missing:**

- ❌ Data-level access control
- ❌ Access audit trail
- ❌ Role management UI/API
- ❌ Frontend permissions endpoint
- ❌ Permission caching

**Status:** ~40% complete for production-ready RBAC system

---

## References

- Current RBAC implementation: `aoap-api-gateway/src/auth/`
- Role definitions: `aoap-api-gateway/config/roles-permissions.json`
- Route permissions: `aoap-api-gateway/config/{service}.json`
- Complete guide: `guides/RBAC-GUIDE.md`

---

**Last Updated:** February 2026  
**Next Review:** After Phase 1 implementation
