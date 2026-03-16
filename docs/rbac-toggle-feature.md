# RBAC Toggle Feature

## Overview

The RBAC system can be toggled on/off via environment variable. This allows you to:

- **Development/Debugging**: Test without permission constraints
- **Gradual Rollout**: Deploy with RBAC off, then enable when ready
- **Emergency Fallback**: Quickly disable RBAC if issues arise
- **Testing Environments**: Run different test scenarios

---

## Configuration

### Environment Variable

```bash
# Enable RBAC (default)
RBAC_ENABLED=true

# Disable RBAC (legacy mode)
RBAC_ENABLED=false
```

**Location**: `aoap-api-gateway/.env`

---

## Behavior

### When `RBAC_ENABLED=true` (Default)

```
1. Public routes → Allow without authentication ✅
2. Authenticated routes → Validate JWT + Check permissions ✅
3. Authorization → Full RBAC permission checking ✅
```

**Example**:

- User with `ROLE_RESERVATION_STAFF` tries to access `POST /api/booking-requests/check-in`
- System checks if user has `booking.check-in` permission
- **Allowed** ✅ because `ROLE_RESERVATION_STAFF` has `booking.*`

### When `RBAC_ENABLED=false` (Legacy Mode)

```
1. Public routes → Allow without authentication ✅
2. Authenticated routes → ONLY validate JWT (no permission checks) ✅
3. Authorization → SKIPPED ⚠️
```

**Example**:

- User with `ROLE_RESERVATION_STAFF` tries to access `POST /api/booking-requests/check-in`
- System **only checks** if JWT is valid
- **Allowed** ✅ regardless of permissions (legacy behavior)

---

## Implementation Details

### Code Location

`aoap-api-gateway/src/auth/middleware/auth.middleware.ts`

### Key Changes

1. **Constructor**: Reads `RBAC_ENABLED` from environment and logs the state

```typescript
this.rbacEnabled = process.env.RBAC_ENABLED !== "false";
this.logger.log(
  `RBAC System: ${this.rbacEnabled ? "ENABLED" : "DISABLED"}`,
  this.context,
);
```

2. **Early Bypass**: After authentication, if RBAC is disabled, skip permission checks

```typescript
if (!this.rbacEnabled) {
  console.log(
    `[RBAC] DISABLED: User '${req.user.sub}' authenticated. Allowing access (legacy mode).`,
  );
  return next();
}
```

3. **Logs**: Clear indication in logs when RBAC is disabled

---

## Usage

### Enable RBAC (Production Mode)

```bash
# In aoap-api-gateway/.env
RBAC_ENABLED=true
```

Restart the API Gateway:

```bash
npm run start:dev
```

You'll see in logs:

```
[AuthMiddleware] RBAC System: ENABLED
```

### Disable RBAC (Legacy/Testing Mode)

```bash
# In aoap-api-gateway/.env
RBAC_ENABLED=false
```

Restart the API Gateway:

```bash
npm run start:dev
```

You'll see in logs:

```
[AuthMiddleware] RBAC System: DISABLED
```

---

## Testing

### Test RBAC Enabled

1. Set `RBAC_ENABLED=true`
2. Login as a user with limited role (e.g., `ROLE_RESERVATION_STAFF`)
3. Try to access an admin endpoint (e.g., `GET /api/staff/list`)
4. **Expected**: `403 Forbidden` ❌

### Test RBAC Disabled

1. Set `RBAC_ENABLED=false`
2. Login as the same user with limited role
3. Try to access the same admin endpoint
4. **Expected**: `200 OK` ✅ (because permission checks are skipped)

---

## Logs

### RBAC Enabled (Normal Logs)

```
[RBAC] Route requires permissions: ["staff.list.read"]
[RBAC] User has roles: ["ROLE_RESERVATION_STAFF"]
[RBAC] FAILED: User does not have required permissions.
```

### RBAC Disabled (Legacy Mode Logs)

```
[RBAC] DISABLED: User 'user-id' authenticated. Allowing access (legacy mode).
[AuthMiddleware] RBAC disabled - allowing authenticated user
```

---

## Security Notes

⚠️ **WARNING**: When RBAC is disabled, **ANY authenticated user** can access **ANY protected route**. This is intended for:

- Development environments only
- Emergency production fallback (temporary)
- Testing purposes

🚨 **DO NOT** run with `RBAC_ENABLED=false` in production unless absolutely necessary.

---

## Rollout Strategy

### Phase 1: Deploy with RBAC Disabled

```bash
RBAC_ENABLED=false
```

- Deploy to production
- Ensure no authentication issues
- Monitor logs

### Phase 2: Enable RBAC for Testing

```bash
RBAC_ENABLED=true
```

- Enable in staging environment
- Test all user roles
- Verify permissions

### Phase 3: Production Rollout

```bash
RBAC_ENABLED=true
```

- Enable in production
- Monitor for 403 errors
- Have rollback plan ready (`RBAC_ENABLED=false`)

---

## Troubleshooting

### Issue: Users Getting 403 Errors After Enabling RBAC

**Solution**:

1. Check user roles: `GET /api/staff/list`
2. Verify role permissions in `aoap-api-gateway/config/roles-permissions.json`
3. Check service routes in `aoap-api-gateway/config/{service}.json`
4. Temporarily disable RBAC to confirm it's a permission issue

### Issue: RBAC Not Disabling

**Checklist**:

- ✅ Set `RBAC_ENABLED=false` in `.env`
- ✅ Restart API Gateway (changes require restart)
- ✅ Check logs for "RBAC System: DISABLED" message
- ✅ Clear any cached environment variables

---

## Summary

| Feature               | RBAC Enabled | RBAC Disabled       |
| --------------------- | ------------ | ------------------- |
| **Public routes**     | ✅ Allowed   | ✅ Allowed          |
| **JWT validation**    | ✅ Required  | ✅ Required         |
| **Permission checks** | ✅ Enforced  | ❌ Skipped          |
| **Role validation**   | ✅ Enforced  | ❌ Skipped          |
| **Authorization**     | Full RBAC    | Authentication only |
| **Production ready**  | ✅ Yes       | ⚠️ Testing only     |

**Effort to implement**: ~15 minutes ⚡  
**Risk**: Very low (just adds bypass logic) ✅  
**Maintenance**: None (environment variable only) ✅
