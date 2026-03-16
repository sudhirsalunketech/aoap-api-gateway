# RBAC System Testing Guide

## Table of Contents

1. [Current Database State Analysis](#current-database-state-analysis)
2. [Pre-Migration Checklist](#pre-migration-checklist)
3. [Migration Execution](#migration-execution)
4. [Post-Migration Data Setup](#post-migration-data-setup)
5. [Testing Scenarios by Role](#testing-scenarios-by-role)
6. [API Testing Scripts](#api-testing-scripts)
7. [Troubleshooting](#troubleshooting)

---

## Current Database State Analysis

### Existing Staff Users

| Staff ID | Email          | Name        | Current Role                  | Active |
| -------- | -------------- | ----------- | ----------------------------- | ------ |
| 1        | admin@aoap.com | Admin Admin | Super Admin (role_id=1)       | ✅     |
| 2        | tej@aoap.com   | Tej Sanura  | Super Admin (role_id=1)       | ✅     |
| 3        | admin@sam.com  | Sam Doe     | Super Admin (role_id=1)       | ✅     |
| 4        | demo@admin.com | Demo User   | maintenance staff (role_id=6) | ✅     |

### Existing Roles

| Role ID | Role Name            | Description               | Active |
| ------- | -------------------- | ------------------------- | ------ |
| 1       | Super Admin          | Sample                    | ✅     |
| 2       | admin                | Admin role                | ✅     |
| 3       | housekeeping manager | Housekeeping Manager role | ✅     |
| 4       | housekeeping staff   | Housekeeping Staff role   | ✅     |
| 5       | maintenance manager  | Maintenance Manager role  | ✅     |
| 6       | maintenance staff    | Maintenance Staff role    | ✅     |
| 7       | auditor              | Auditor role              | ✅     |

### Existing User-Role Assignments

| User Role ID | Staff ID           | Role ID               | Active |
| ------------ | ------------------ | --------------------- | ------ |
| 1            | 1 (admin@aoap.com) | 1 (Super Admin)       | ✅     |
| 2            | 2 (tej@aoap.com)   | 1 (Super Admin)       | ✅     |
| 3            | 3 (admin@sam.com)  | 1 (Super Admin)       | ✅     |
| 4            | 4 (demo@admin.com) | 6 (maintenance staff) | ✅     |

---

## Pre-Migration Checklist

### 1. Backup Database

```bash
# Create a backup before running migrations
pg_dump -h <host> -U <user> -d <database> > backup_before_rbac_$(date +%Y%m%d_%H%M%S).sql
```

### 2. Rebuild and Deploy Services

```bash
# 1. Rebuild aoap-data-layer
cd aoap-data-layer
npm run build

# 2. Reinstall in consuming services
cd ../aoap-auth-ums-service
npm install ../aoap-data-layer

cd ../aoap-api-gateway
npm install ../aoap-data-layer

# 3. Build all services
cd ../aoap-auth-ums-service && npm run build
cd ../aoap-api-gateway && npm run build
cd ../aoap-catalog-booking-service && npm run build

# 4. Restart services
pm2 restart all
# OR
docker-compose restart
```

### 3. Verify Configuration Files Exist

```bash
# Check if JSON configs are in place
ls -la aoap-api-gateway/config/roles-permissions.json
ls -la aoap-api-gateway/config/auth.json
ls -la aoap-api-gateway/config/booking.json
# Check other service JSONs as needed
```

---

## Migration Execution

### Step 1: Run RBAC Migrations

```bash
# Navigate to migrations directory
cd aoap-data-layer/migrations

# Connect to PostgreSQL
psql -h <host> -U <user> -d <database>

# Run migration 001 (add columns and audit log)
\i 001_rbac_add_missing_columns.sql

# Verify new columns
\d staff.roles
\d staff.user_roles
\d staff.role_audit_log

# Run migration 002 (seed system roles)
\i 002_rbac_seed_system_roles.sql

# Verify system roles were inserted
SELECT role_id, role_name, is_system FROM staff.roles ORDER BY role_id;
```

### Expected Output After Migration 002

```
 role_id |          role_name          | is_system
---------+-----------------------------+-----------
      1 | Super Admin                 | f
      2 | admin                       | f
      3 | housekeeping manager        | f
      4 | housekeeping staff          | f
      5 | maintenance manager         | f
      6 | maintenance staff           | f
      7 | auditor                     | f
      8 | ROLE_SUPER_ADMIN            | t
      9 | ROLE_ADMIN                  | t
     10 | ROLE_MANAGER                | t
     11 | ROLE_RESERVATION_MANAGER    | t
     12 | ROLE_RESERVATION_STAFF      | t
     13 | ROLE_HOUSEKEEPING_MANAGER   | t
     14 | ROLE_HOUSEKEEPING_STAFF     | t
     15 | ROLE_MAINTENANCE_MANAGER    | t
     16 | ROLE_MAINTENANCE_STAFF      | t
     17 | ROLE_ACCOUNTANT             | t
     18 | ROLE_MARKETING_LEAD         | t
```

**Note**: You should have 11 new system roles (role_id 8-18) with `is_system = true`.

---

## Post-Migration Data Setup

### Step 2: Map Existing Users to New RBAC Roles

The goal is to maintain existing access while adopting the new RBAC system. We'll assign new system roles to existing users based on their current roles.

#### SQL Script for Role Mapping

```sql
-- Connect to database
\c your_database_name

-- Start transaction for safety
BEGIN;

-- 1. Assign ROLE_SUPER_ADMIN to existing Super Admin users
-- Staff ID 1, 2, 3 currently have "Super Admin" (role_id=1)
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

-- 2. Assign ROLE_MAINTENANCE_STAFF to demo user
-- Staff ID 4 currently has "maintenance staff" (role_id=6)
INSERT INTO staff.user_roles (staff_id, role_id, assigned_at, assigned_by, is_active)
VALUES (4, 16, NOW(), 'system', true) -- role_id=16 is ROLE_MAINTENANCE_STAFF
ON CONFLICT DO NOTHING;

-- 3. Verify new assignments
SELECT
    u.staff_id,
    u.email,
    u.first_name,
    r.role_name,
    r.is_system,
    ur.is_active
FROM staff.user_roles ur
JOIN staff.users u ON ur.staff_id = u.staff_id
JOIN staff.roles r ON ur.role_id = r.role_id
WHERE ur.is_active = true
ORDER BY u.staff_id, r.role_id;

-- If everything looks good, commit
COMMIT;

-- If something is wrong, rollback
-- ROLLBACK;
```

#### Expected User-Role State After Setup

| Staff ID | Email          | Roles                                     |
| -------- | -------------- | ----------------------------------------- |
| 1        | admin@aoap.com | Super Admin, ROLE_SUPER_ADMIN             |
| 2        | tej@aoap.com   | Super Admin, ROLE_SUPER_ADMIN             |
| 3        | admin@sam.com  | Super Admin, ROLE_SUPER_ADMIN             |
| 4        | demo@admin.com | maintenance staff, ROLE_MAINTENANCE_STAFF |

### Step 3: Create Additional Test Users (Optional)

To thoroughly test all roles, create additional test users:

```sql
BEGIN;

-- Create test users for different roles
-- Password for all test users: Test@123 (bcrypt hash)
-- Note: You'll need to generate proper bcrypt hashes

-- Test user for ROLE_RESERVATION_MANAGER
INSERT INTO staff.users (email, mobile, password_hash, first_name, last_name, gender, department_id, designation_id, is_active)
VALUES ('reservation.manager@test.com', '9988776655', '$2b$10$YourBcryptHashHere', 'Reservation', 'Manager', 'M', 1, 1, true)
RETURNING staff_id; -- Note this staff_id

-- Assign ROLE_RESERVATION_MANAGER (role_id=11)
INSERT INTO staff.user_roles (staff_id, role_id, assigned_at, assigned_by, is_active)
VALUES (LAST_STAFF_ID, 11, NOW(), 'system', true);

-- Test user for ROLE_RESERVATION_STAFF
INSERT INTO staff.users (email, mobile, password_hash, first_name, last_name, gender, department_id, designation_id, is_active)
VALUES ('reservation.staff@test.com', '9988776644', '$2b$10$YourBcryptHashHere', 'Reservation', 'Staff', 'F', 1, 1, true)
RETURNING staff_id;

-- Assign ROLE_RESERVATION_STAFF (role_id=12)
INSERT INTO staff.user_roles (staff_id, role_id, assigned_at, assigned_by, is_active)
VALUES (LAST_STAFF_ID, 12, NOW(), 'system', true);

-- Test user for ROLE_HOUSEKEEPING_STAFF
INSERT INTO staff.users (email, mobile, password_hash, first_name, last_name, gender, department_id, designation_id, is_active)
VALUES ('housekeeping.staff@test.com', '9988776633', '$2b$10$YourBcryptHashHere', 'House', 'Keeper', 'F', 1, 1, true)
RETURNING staff_id;

-- Assign ROLE_HOUSEKEEPING_STAFF (role_id=14)
INSERT INTO staff.user_roles (staff_id, role_id, assigned_at, assigned_by, is_active)
VALUES (LAST_STAFF_ID, 14, NOW(), 'system', true);

-- Test user for ROLE_ACCOUNTANT
INSERT INTO staff.users (email, mobile, password_hash, first_name, last_name, gender, department_id, designation_id, is_active)
VALUES ('accountant@test.com', '9988776622', '$2b$10$YourBcryptHashHere', 'Finance', 'Accountant', 'M', 1, 1, true)
RETURNING staff_id;

-- Assign ROLE_ACCOUNTANT (role_id=17)
INSERT INTO staff.user_roles (staff_id, role_id, assigned_at, assigned_by, is_active)
VALUES (LAST_STAFF_ID, 17, NOW(), 'system', true);

COMMIT;
```

---

## Testing Scenarios by Role

### Environment Setup

```bash
# Set base URL
export API_BASE_URL="http://localhost:3000"

# Store tokens for different users
export TOKEN_SUPER_ADMIN=""
export TOKEN_MAINTENANCE_STAFF=""
export TOKEN_RESERVATION_MANAGER=""
export TOKEN_RESERVATION_STAFF=""
export TOKEN_ACCOUNTANT=""
```

---

### Scenario 1: ROLE_SUPER_ADMIN (Full Access)

**Test User:** `admin@aoap.com` (Staff ID: 1)

#### 1.1 Login and Get JWT

```bash
curl -X POST "${API_BASE_URL}/api/staff/signin" \
  -H "Content-Type: application/json" \
  -d '{
    "email": "admin@aoap.com",
    "password": "your_password_here"
  }'
```

**Expected Response:**

```json
{
  "accessToken": "eyJhbGc...",
  "staffId": "1"
}
```

**Save the token:**

```bash
export TOKEN_SUPER_ADMIN="eyJhbGc..."
```

#### 1.2 Verify JWT Payload

Decode the JWT at https://jwt.io and verify it contains:

```json
{
  "sub": "1",
  "email": "admin@aoap.com",
  "roles": ["Super Admin", "ROLE_SUPER_ADMIN"],
  "provider": "local",
  "type": "staff"
}
```

#### 1.3 Test Full Access - Staff Management

```bash
# ✅ Should SUCCEED - List staff
curl -X GET "${API_BASE_URL}/api/staff/list" \
  -H "Authorization: Bearer ${TOKEN_SUPER_ADMIN}"

# ✅ Should SUCCEED - Create staff
curl -X POST "${API_BASE_URL}/api/staff" \
  -H "Authorization: Bearer ${TOKEN_SUPER_ADMIN}" \
  -H "Content-Type: application/json" \
  -d '{
    "email": "newstaff@test.com",
    "firstName": "New",
    "lastName": "Staff",
    "mobile": "9999888877"
  }'

# ✅ Should SUCCEED - Update staff
curl -X PUT "${API_BASE_URL}/api/staff/2" \
  -H "Authorization: Bearer ${TOKEN_SUPER_ADMIN}" \
  -H "Content-Type: application/json" \
  -d '{"firstName": "Updated"}'

# ✅ Should SUCCEED - Delete staff
curl -X DELETE "${API_BASE_URL}/api/staff/999" \
  -H "Authorization: Bearer ${TOKEN_SUPER_ADMIN}"
```

#### 1.4 Test Full Access - Booking Management

```bash
# ✅ Should SUCCEED - List reservations
curl -X GET "${API_BASE_URL}/api/booking/reservations" \
  -H "Authorization: Bearer ${TOKEN_SUPER_ADMIN}"

# ✅ Should SUCCEED - Create reservation
curl -X POST "${API_BASE_URL}/api/booking/reservations" \
  -H "Authorization: Bearer ${TOKEN_SUPER_ADMIN}" \
  -H "Content-Type: application/json" \
  -d '{...booking data...}'

# ✅ Should SUCCEED - Delete reservation
curl -X DELETE "${API_BASE_URL}/api/booking/reservations/123" \
  -H "Authorization: Bearer ${TOKEN_SUPER_ADMIN}"
```

#### 1.5 Test Full Access - Settings

```bash
# ✅ Should SUCCEED - Update settings (only SUPER_ADMIN can do this)
curl -X PUT "${API_BASE_URL}/api/settings" \
  -H "Authorization: Bearer ${TOKEN_SUPER_ADMIN}" \
  -H "Content-Type: application/json" \
  -d '{"key": "value"}'
```

**Expected Results:** All operations should return 200/201 status codes.

---

### Scenario 2: ROLE_MAINTENANCE_STAFF (Limited Access)

**Test User:** `demo@admin.com` (Staff ID: 4)

#### 2.1 Login and Get JWT

```bash
curl -X POST "${API_BASE_URL}/api/staff/signin" \
  -H "Content-Type: application/json" \
  -d '{
    "email": "demo@admin.com",
    "password": "your_password_here"
  }'

export TOKEN_MAINTENANCE_STAFF="eyJhbGc..."
```

#### 2.2 Verify JWT Payload

```json
{
  "sub": "4",
  "email": "demo@admin.com",
  "roles": ["maintenance staff", "ROLE_MAINTENANCE_STAFF"],
  "provider": "local",
  "type": "staff"
}
```

#### 2.3 Test Allowed Operations

```bash
# ✅ Should SUCCEED - Read maintenance tickets
curl -X GET "${API_BASE_URL}/api/maintenance/tickets" \
  -H "Authorization: Bearer ${TOKEN_MAINTENANCE_STAFF}"

# ✅ Should SUCCEED - Update maintenance ticket (own tasks)
curl -X PUT "${API_BASE_URL}/api/maintenance/tickets/123" \
  -H "Authorization: Bearer ${TOKEN_MAINTENANCE_STAFF}" \
  -H "Content-Type: application/json" \
  -d '{"status": "in_progress"}'

# ✅ Should SUCCEED - Read maintenance inventory
curl -X GET "${API_BASE_URL}/api/maintenance/inventory" \
  -H "Authorization: Bearer ${TOKEN_MAINTENANCE_STAFF}"
```

#### 2.4 Test Denied Operations

```bash
# ❌ Should FAIL (403) - Cannot create tickets
curl -X POST "${API_BASE_URL}/api/maintenance/tickets" \
  -H "Authorization: Bearer ${TOKEN_MAINTENANCE_STAFF}" \
  -H "Content-Type: application/json" \
  -d '{...ticket data...}'

# ❌ Should FAIL (403) - Cannot access staff management
curl -X GET "${API_BASE_URL}/api/staff/list" \
  -H "Authorization: Bearer ${TOKEN_MAINTENANCE_STAFF}"

# ❌ Should FAIL (403) - Cannot access bookings
curl -X GET "${API_BASE_URL}/api/booking/reservations" \
  -H "Authorization: Bearer ${TOKEN_MAINTENANCE_STAFF}"

# ❌ Should FAIL (403) - Cannot access payment transactions
curl -X GET "${API_BASE_URL}/api/payment/transactions" \
  -H "Authorization: Bearer ${TOKEN_MAINTENANCE_STAFF}"

# ❌ Should FAIL (403) - Cannot update settings
curl -X PUT "${API_BASE_URL}/api/settings" \
  -H "Authorization: Bearer ${TOKEN_MAINTENANCE_STAFF}" \
  -H "Content-Type: application/json" \
  -d '{...settings...}'
```

**Expected Results:**

- Allowed operations: 200 status
- Denied operations: 403 Forbidden with message "Access denied: Insufficient permissions"

---

### Scenario 3: ROLE_RESERVATION_MANAGER

**Permissions:** Full reservation management, but cannot delete reservations.

#### 3.1 Test Allowed Operations

```bash
# ✅ Should SUCCEED - Read reservations
curl -X GET "${API_BASE_URL}/api/booking/reservations" \
  -H "Authorization: Bearer ${TOKEN_RESERVATION_MANAGER}"

# ✅ Should SUCCEED - Create reservation
curl -X POST "${API_BASE_URL}/api/booking/reservations" \
  -H "Authorization: Bearer ${TOKEN_RESERVATION_MANAGER}" \
  -H "Content-Type: application/json" \
  -d '{...booking data...}'

# ✅ Should SUCCEED - Update reservation
curl -X PUT "${API_BASE_URL}/api/booking/reservations/123" \
  -H "Authorization: Bearer ${TOKEN_RESERVATION_MANAGER}" \
  -H "Content-Type: application/json" \
  -d '{"status": "confirmed"}'

# ✅ Should SUCCEED - Read catalog
curl -X GET "${API_BASE_URL}/api/catalog/properties" \
  -H "Authorization: Bearer ${TOKEN_RESERVATION_MANAGER}"

# ✅ Should SUCCEED - Read guests
curl -X GET "${API_BASE_URL}/api/guests" \
  -H "Authorization: Bearer ${TOKEN_RESERVATION_MANAGER}"

# ✅ Should SUCCEED - Update guest
curl -X PUT "${API_BASE_URL}/api/guests/456" \
  -H "Authorization: Bearer ${TOKEN_RESERVATION_MANAGER}" \
  -H "Content-Type: application/json" \
  -d '{"phone": "1234567890"}'
```

#### 3.2 Test Denied Operations (Allow/Deny Logic)

```bash
# ❌ Should FAIL (403) - Cannot delete reservation (explicitly denied)
curl -X DELETE "${API_BASE_URL}/api/booking/reservations/123" \
  -H "Authorization: Bearer ${TOKEN_RESERVATION_MANAGER}"

# ❌ Should FAIL (403) - Cannot access staff management
curl -X GET "${API_BASE_URL}/api/staff/list" \
  -H "Authorization: Bearer ${TOKEN_RESERVATION_MANAGER}"

# ❌ Should FAIL (403) - Cannot access housekeeping
curl -X GET "${API_BASE_URL}/api/housekeeping/tasks" \
  -H "Authorization: Bearer ${TOKEN_RESERVATION_MANAGER}"

# ❌ Should FAIL (403) - Cannot access maintenance
curl -X GET "${API_BASE_URL}/api/maintenance/tickets" \
  -H "Authorization: Bearer ${TOKEN_RESERVATION_MANAGER}"
```

---

### Scenario 4: ROLE_RESERVATION_STAFF

**Permissions:** Basic reservation operations (read, create, update), but no delete.

#### 4.1 Test Allowed Operations

```bash
# ✅ Should SUCCEED - Read reservations
curl -X GET "${API_BASE_URL}/api/booking/reservations" \
  -H "Authorization: Bearer ${TOKEN_RESERVATION_STAFF}"

# ✅ Should SUCCEED - Create reservation
curl -X POST "${API_BASE_URL}/api/booking/reservations" \
  -H "Authorization: Bearer ${TOKEN_RESERVATION_STAFF}" \
  -H "Content-Type: application/json" \
  -d '{...booking data...}'

# ✅ Should SUCCEED - Update reservation
curl -X PUT "${API_BASE_URL}/api/booking/reservations/123" \
  -H "Authorization: Bearer ${TOKEN_RESERVATION_STAFF}" \
  -H "Content-Type: application/json" \
  -d '{"notes": "Guest requested late checkout"}'

# ✅ Should SUCCEED - Read catalog
curl -X GET "${API_BASE_URL}/api/catalog/properties" \
  -H "Authorization: Bearer ${TOKEN_RESERVATION_STAFF}"

# ✅ Should SUCCEED - Read/Add/Update guests
curl -X POST "${API_BASE_URL}/api/guests" \
  -H "Authorization: Bearer ${TOKEN_RESERVATION_STAFF}" \
  -H "Content-Type: application/json" \
  -d '{...guest data...}'
```

#### 4.2 Test Denied Operations

```bash
# ❌ Should FAIL (403) - Cannot delete reservation
curl -X DELETE "${API_BASE_URL}/api/booking/reservations/123" \
  -H "Authorization: Bearer ${TOKEN_RESERVATION_STAFF}"

# ❌ Should FAIL (403) - Cannot delete guests
curl -X DELETE "${API_BASE_URL}/api/guests/456" \
  -H "Authorization: Bearer ${TOKEN_RESERVATION_STAFF}"

# ❌ Should FAIL (403) - Cannot access staff management
curl -X GET "${API_BASE_URL}/api/staff/list" \
  -H "Authorization: Bearer ${TOKEN_RESERVATION_STAFF}"

# ❌ Should FAIL (403) - Cannot access payments
curl -X GET "${API_BASE_URL}/api/payment/transactions" \
  -H "Authorization: Bearer ${TOKEN_RESERVATION_STAFF}"
```

---

### Scenario 5: ROLE_ACCOUNTANT

**Permissions:** Financial operations, read-only access to bookings and guests.

#### 5.1 Test Allowed Operations

```bash
# ✅ Should SUCCEED - Read payment transactions
curl -X GET "${API_BASE_URL}/api/payment/transactions" \
  -H "Authorization: Bearer ${TOKEN_ACCOUNTANT}"

# ✅ Should SUCCEED - Create payment transaction
curl -X POST "${API_BASE_URL}/api/payment/transactions" \
  -H "Authorization: Bearer ${TOKEN_ACCOUNTANT}" \
  -H "Content-Type: application/json" \
  -d '{...payment data...}'

# ✅ Should SUCCEED - Read reservations (for payment context)
curl -X GET "${API_BASE_URL}/api/booking/reservations" \
  -H "Authorization: Bearer ${TOKEN_ACCOUNTANT}"

# ✅ Should SUCCEED - Read guests (for billing context)
curl -X GET "${API_BASE_URL}/api/guests" \
  -H "Authorization: Bearer ${TOKEN_ACCOUNTANT}"
```

#### 5.2 Test Denied Operations

```bash
# ❌ Should FAIL (403) - Cannot create/update/delete reservations
curl -X POST "${API_BASE_URL}/api/booking/reservations" \
  -H "Authorization: Bearer ${TOKEN_ACCOUNTANT}" \
  -H "Content-Type: application/json" \
  -d '{...booking data...}'

# ❌ Should FAIL (403) - Cannot access staff management
curl -X GET "${API_BASE_URL}/api/staff/list" \
  -H "Authorization: Bearer ${TOKEN_ACCOUNTANT}"

# ❌ Should FAIL (403) - Cannot access housekeeping
curl -X GET "${API_BASE_URL}/api/housekeeping/tasks" \
  -H "Authorization: Bearer ${TOKEN_ACCOUNTANT}"

# ❌ Should FAIL (403) - Cannot access maintenance
curl -X GET "${API_BASE_URL}/api/maintenance/tickets" \
  -H "Authorization: Bearer ${TOKEN_ACCOUNTANT}"
```

---

### Scenario 6: Wildcard Permission Testing

Test the wildcard matching logic extensively.

#### 6.1 Test `*` (All Permissions)

```bash
# ROLE_SUPER_ADMIN has allowed: ["*"]
# Should grant access to ANY endpoint
export TOKEN="${TOKEN_SUPER_ADMIN}"

curl -X GET "${API_BASE_URL}/api/staff/list" -H "Authorization: Bearer ${TOKEN}"
curl -X GET "${API_BASE_URL}/api/booking/reservations" -H "Authorization: Bearer ${TOKEN}"
curl -X GET "${API_BASE_URL}/api/housekeeping/tasks" -H "Authorization: Bearer ${TOKEN}"
curl -X GET "${API_BASE_URL}/api/maintenance/tickets" -H "Authorization: Bearer ${TOKEN}"
curl -X GET "${API_BASE_URL}/api/payment/transactions" -H "Authorization: Bearer ${TOKEN}"
```

#### 6.2 Test `module.*` (All operations in module)

```bash
# ROLE_HOUSEKEEPING_MANAGER has allowed: ["housekeeping.*"]
# Should grant access to ALL housekeeping operations
export TOKEN="${TOKEN_HOUSEKEEPING_MANAGER}"

curl -X GET "${API_BASE_URL}/api/housekeeping/tasks" -H "Authorization: Bearer ${TOKEN}"
curl -X POST "${API_BASE_URL}/api/housekeeping/tasks" -H "Authorization: Bearer ${TOKEN}" -d '{...}'
curl -X PUT "${API_BASE_URL}/api/housekeeping/tasks/123" -H "Authorization: Bearer ${TOKEN}" -d '{...}'
```

#### 6.3 Test `module.submodule.*` (Prefix wildcard)

```bash
# ROLE_RESERVATION_MANAGER has allowed: ["booking.reservations.*"]
# Should grant access to ALL reservation operations
export TOKEN="${TOKEN_RESERVATION_MANAGER}"

curl -X GET "${API_BASE_URL}/api/booking/reservations" -H "Authorization: Bearer ${TOKEN}"
curl -X POST "${API_BASE_URL}/api/booking/reservations" -H "Authorization: Bearer ${TOKEN}" -d '{...}'
curl -X PUT "${API_BASE_URL}/api/booking/reservations/123" -H "Authorization: Bearer ${TOKEN}" -d '{...}'

# But should NOT grant access to other booking endpoints
curl -X GET "${API_BASE_URL}/api/booking/dashboard" -H "Authorization: Bearer ${TOKEN}"
# ❌ Should FAIL (403)
```

#### 6.4 Test Middle Wildcard `a.*.c`

```bash
# If a role has: ["booking.*.read"]
# Should match: booking.reservations.read, booking.catalog.read, booking.pricing.read
# But NOT: booking.reservations.create, payment.transactions.read
```

---

### Scenario 7: Allow/Deny Precedence Testing

**Critical:** Deny ALWAYS takes precedence over Allow.

#### 7.1 ROLE_ADMIN (Has \* but denied settings)

```bash
# ROLE_ADMIN has:
# allowed: ["*"]
# denied: ["settings.*.update"]

export TOKEN="${TOKEN_ADMIN}"

# ✅ Should SUCCEED - Can access most endpoints
curl -X GET "${API_BASE_URL}/api/staff/list" -H "Authorization: Bearer ${TOKEN}"
curl -X POST "${API_BASE_URL}/api/booking/reservations" -H "Authorization: Bearer ${TOKEN}" -d '{...}'

# ✅ Should SUCCEED - Can READ settings
curl -X GET "${API_BASE_URL}/api/settings" -H "Authorization: Bearer ${TOKEN}"

# ❌ Should FAIL (403) - DENIED: Cannot UPDATE settings (deny takes precedence)
curl -X PUT "${API_BASE_URL}/api/settings" \
  -H "Authorization: Bearer ${TOKEN}" \
  -H "Content-Type: application/json" \
  -d '{...settings...}'
```

#### 7.2 ROLE_RESERVATION_MANAGER (Has reservations.\* but denied delete)

```bash
# ROLE_RESERVATION_MANAGER has:
# allowed: ["booking.reservations.*"]
# denied: ["booking.reservations.delete"]

export TOKEN="${TOKEN_RESERVATION_MANAGER}"

# ✅ Should SUCCEED - Can create, read, update
curl -X GET "${API_BASE_URL}/api/booking/reservations" -H "Authorization: Bearer ${TOKEN}"
curl -X POST "${API_BASE_URL}/api/booking/reservations" -H "Authorization: Bearer ${TOKEN}" -d '{...}'
curl -X PUT "${API_BASE_URL}/api/booking/reservations/123" -H "Authorization: Bearer ${TOKEN}" -d '{...}'

# ❌ Should FAIL (403) - DENIED: Cannot delete (deny takes precedence)
curl -X DELETE "${API_BASE_URL}/api/booking/reservations/123" -H "Authorization: Bearer ${TOKEN}"
```

---

### Scenario 8: Multi-Role Testing

Users can have multiple roles. The system should grant access if ANY role provides the permission.

#### 8.1 User with Multiple Roles

```sql
-- Assign both ROLE_RESERVATION_STAFF and ROLE_ACCOUNTANT to a user
INSERT INTO staff.user_roles (staff_id, role_id, assigned_at, assigned_by, is_active)
VALUES
  (5, 12, NOW(), 'system', true), -- ROLE_RESERVATION_STAFF
  (5, 17, NOW(), 'system', true); -- ROLE_ACCOUNTANT
```

#### 8.2 Test Combined Permissions

```bash
# Login as multi-role user
# JWT should contain: "roles": ["ROLE_RESERVATION_STAFF", "ROLE_ACCOUNTANT"]

# ✅ Should SUCCEED - From ROLE_RESERVATION_STAFF
curl -X POST "${API_BASE_URL}/api/booking/reservations" -H "Authorization: Bearer ${TOKEN}"

# ✅ Should SUCCEED - From ROLE_ACCOUNTANT
curl -X POST "${API_BASE_URL}/api/payment/transactions" -H "Authorization: Bearer ${TOKEN}"

# ✅ Should SUCCEED - From both roles (OR logic)
curl -X GET "${API_BASE_URL}/api/booking/reservations" -H "Authorization: Bearer ${TOKEN}"
```

---

### Scenario 9: Public Endpoint Testing

Public endpoints should be accessible without authentication.

```bash
# ✅ Should SUCCEED - No Authorization header needed
curl -X GET "${API_BASE_URL}/api/public/properties"
curl -X GET "${API_BASE_URL}/api/public/amenities"
curl -X GET "${API_BASE_URL}/api/public/catalog/units/available"

# ❌ Should FAIL (401) - Protected endpoint without token
curl -X GET "${API_BASE_URL}/api/staff/list"
```

---

### Scenario 10: Invalid/Expired Token Testing

#### 10.1 No Token

```bash
curl -X GET "${API_BASE_URL}/api/staff/list"
# Expected: 401 Unauthorized
# Message: "No token provided"
```

#### 10.2 Malformed Token

```bash
curl -X GET "${API_BASE_URL}/api/staff/list" \
  -H "Authorization: Bearer invalid.token.here"
# Expected: 401 Unauthorized
# Message: "Invalid token"
```

#### 10.3 Expired Token

```bash
# Use an old/expired token
curl -X GET "${API_BASE_URL}/api/staff/list" \
  -H "Authorization: Bearer ${EXPIRED_TOKEN}"
# Expected: 401 Unauthorized
# Message: "Token expired"
```

---

## API Testing Scripts

### Automated Test Script (Bash)

Create a file: `test-rbac.sh`

```bash
#!/bin/bash

# RBAC Automated Testing Script
# Usage: ./test-rbac.sh

set -e

# Configuration
API_BASE_URL="${API_BASE_URL:-http://localhost:3000}"
RESULTS_FILE="rbac_test_results_$(date +%Y%m%d_%H%M%S).txt"

# Colors for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m' # No Color

# Test counter
TOTAL_TESTS=0
PASSED_TESTS=0
FAILED_TESTS=0

# Function to test API endpoint
test_endpoint() {
    local test_name="$1"
    local method="$2"
    local endpoint="$3"
    local token="$4"
    local expected_status="$5"
    local data="$6"

    TOTAL_TESTS=$((TOTAL_TESTS + 1))

    echo -n "Testing: ${test_name}... "

    local curl_cmd="curl -s -w '\n%{http_code}' -X ${method} '${API_BASE_URL}${endpoint}'"

    if [ -n "$token" ]; then
        curl_cmd="${curl_cmd} -H 'Authorization: Bearer ${token}'"
    fi

    if [ -n "$data" ]; then
        curl_cmd="${curl_cmd} -H 'Content-Type: application/json' -d '${data}'"
    fi

    local response=$(eval $curl_cmd)
    local status_code=$(echo "$response" | tail -n1)
    local body=$(echo "$response" | head -n-1)

    if [ "$status_code" -eq "$expected_status" ]; then
        echo -e "${GREEN}✓ PASS${NC} (Status: ${status_code})"
        PASSED_TESTS=$((PASSED_TESTS + 1))
        echo "[PASS] ${test_name} - Status: ${status_code}" >> "$RESULTS_FILE"
    else
        echo -e "${RED}✗ FAIL${NC} (Expected: ${expected_status}, Got: ${status_code})"
        FAILED_TESTS=$((FAILED_TESTS + 1))
        echo "[FAIL] ${test_name} - Expected: ${expected_status}, Got: ${status_code}" >> "$RESULTS_FILE"
        echo "Response: ${body}" >> "$RESULTS_FILE"
    fi
}

# Function to login and get token
login() {
    local email="$1"
    local password="$2"

    local response=$(curl -s -X POST "${API_BASE_URL}/api/staff/signin" \
        -H "Content-Type: application/json" \
        -d "{\"email\":\"${email}\",\"password\":\"${password}\"}")

    echo "$response" | grep -o '"accessToken":"[^"]*"' | cut -d'"' -f4
}

echo "========================================="
echo "RBAC System Testing"
echo "========================================="
echo "API Base URL: ${API_BASE_URL}"
echo "Results will be saved to: ${RESULTS_FILE}"
echo ""

# Login as different users
echo "Logging in as test users..."
TOKEN_SUPER_ADMIN=$(login "admin@aoap.com" "your_password")
TOKEN_MAINTENANCE_STAFF=$(login "demo@admin.com" "your_password")
# Add more logins as needed

echo ""
echo "========================================="
echo "Running Tests..."
echo "========================================="
echo ""

# Test 1: Super Admin - Should have full access
echo "--- Testing ROLE_SUPER_ADMIN ---"
test_endpoint "Super Admin: List Staff" "GET" "/api/staff/list" "$TOKEN_SUPER_ADMIN" 200
test_endpoint "Super Admin: Create Staff" "POST" "/api/staff" "$TOKEN_SUPER_ADMIN" 201 '{"email":"test@test.com","firstName":"Test"}'
test_endpoint "Super Admin: Delete Staff" "DELETE" "/api/staff/999" "$TOKEN_SUPER_ADMIN" 200
test_endpoint "Super Admin: Update Settings" "PUT" "/api/settings" "$TOKEN_SUPER_ADMIN" 200 '{}'

echo ""

# Test 2: Maintenance Staff - Limited access
echo "--- Testing ROLE_MAINTENANCE_STAFF ---"
test_endpoint "Maintenance Staff: Read Tickets" "GET" "/api/maintenance/tickets" "$TOKEN_MAINTENANCE_STAFF" 200
test_endpoint "Maintenance Staff: Update Ticket" "PUT" "/api/maintenance/tickets/1" "$TOKEN_MAINTENANCE_STAFF" 200 '{}'
test_endpoint "Maintenance Staff: Create Ticket (DENY)" "POST" "/api/maintenance/tickets" "$TOKEN_MAINTENANCE_STAFF" 403
test_endpoint "Maintenance Staff: List Staff (DENY)" "GET" "/api/staff/list" "$TOKEN_MAINTENANCE_STAFF" 403
test_endpoint "Maintenance Staff: List Bookings (DENY)" "GET" "/api/booking/reservations" "$TOKEN_MAINTENANCE_STAFF" 403

echo ""

# Test 3: Public endpoints
echo "--- Testing Public Endpoints ---"
test_endpoint "Public: Properties (No Auth)" "GET" "/api/public/properties" "" 200
test_endpoint "Public: Amenities (No Auth)" "GET" "/api/public/amenities" "" 200

echo ""

# Test 4: Invalid authentication
echo "--- Testing Authentication ---"
test_endpoint "No Token (DENY)" "GET" "/api/staff/list" "" 401
test_endpoint "Invalid Token (DENY)" "GET" "/api/staff/list" "invalid.token.here" 401

echo ""
echo "========================================="
echo "Test Summary"
echo "========================================="
echo -e "Total Tests: ${TOTAL_TESTS}"
echo -e "${GREEN}Passed: ${PASSED_TESTS}${NC}"
echo -e "${RED}Failed: ${FAILED_TESTS}${NC}"
echo ""
echo "Detailed results saved to: ${RESULTS_FILE}"

if [ $FAILED_TESTS -eq 0 ]; then
    echo -e "${GREEN}All tests passed!${NC}"
    exit 0
else
    echo -e "${RED}Some tests failed. Please review the results.${NC}"
    exit 1
fi
```

**Make it executable:**

```bash
chmod +x test-rbac.sh
```

**Run the tests:**

```bash
./test-rbac.sh
```

---

## Troubleshooting

### Issue 1: JWT doesn't contain roles

**Symptoms:**

- JWT payload missing `roles` array
- All authenticated requests return 403

**Diagnosis:**

```bash
# Decode JWT at https://jwt.io
# Check if payload contains: "roles": [...]
```

**Fix:**

```bash
# 1. Verify data-layer was rebuilt and reinstalled
cd aoap-data-layer && npm run build
cd ../aoap-auth-ums-service && npm install ../aoap-data-layer

# 2. Restart auth-ums-service
pm2 restart aoap-auth-ums-service

# 3. Login again to get new JWT
```

---

### Issue 2: Permission always denied (403)

**Symptoms:**

- All requests return 403 even for Super Admin
- Logs show "RBAC: Access denied"

**Diagnosis:**

```bash
# Check API Gateway logs
pm2 logs aoap-api-gateway

# Look for:
# - "Loaded X roles and Y API permissions"
# - "RBAC: Required permissions: [...]"
# - "RBAC: User roles: [...]"
```

**Fix:**

```bash
# 1. Verify JSON configs exist
ls -la aoap-api-gateway/config/roles-permissions.json
ls -la aoap-api-gateway/config/rest-api-permissions.json

# 2. Check JSON syntax
node -e "JSON.parse(require('fs').readFileSync('aoap-api-gateway/config/roles-permissions.json'))"
node -e "JSON.parse(require('fs').readFileSync('aoap-api-gateway/config/rest-api-permissions.json'))"

# 3. Restart API Gateway
pm2 restart aoap-api-gateway
```

---

### Issue 3: Wildcard permissions not working

**Symptoms:**

- `booking.*` doesn't match `booking.reservations.read`
- Specific permissions work but wildcards don't

**Diagnosis:**
Check `PermissionResolverService` logs for wildcard matching:

```bash
pm2 logs aoap-api-gateway | grep "RBAC: Matching"
```

**Fix:**
Verify the `matchesPattern()` logic in `permission-resolver.service.ts`:

- `*` matches everything
- `booking.*` matches `booking.reservations.read`, `booking.catalog.read`
- `booking.reservations.*` only matches `booking.reservations.X`

---

### Issue 4: Deny not taking precedence

**Symptoms:**

- ROLE_ADMIN can update settings even though denied
- ROLE_RESERVATION_MANAGER can delete reservations even though denied

**Diagnosis:**

```bash
# Check the hasPermission logic
pm2 logs aoap-api-gateway | grep "RBAC: Checking deny"
```

**Fix:**
In `permission-resolver.service.ts`, ensure deny check happens FIRST:

```typescript
// 1. Check if any role DENIES the permission
// 2. Check if any role ALLOWS the permission
```

---

### Issue 5: Database migration failed

**Symptoms:**

- Error: "column already exists"
- Error: "relation already exists"

**Fix:**

```bash
# Rollback and re-run
cd aoap-data-layer/migrations
psql -h <host> -U <user> -d <database> -f rollback/001_rollback_rbac_columns.sql

# Then re-run migrations
psql -h <host> -U <user> -d <database> -f 001_rbac_add_missing_columns.sql
psql -h <host> -U <user> -d <database> -f 002_rbac_seed_system_roles.sql
```

---

### Issue 6: User has no roles after migration

**Symptoms:**

- JWT contains `"roles": []`
- User exists but can't access anything

**Diagnosis:**

```sql
-- Check user's role assignments
SELECT
    u.staff_id,
    u.email,
    ur.role_id,
    r.role_name,
    ur.is_active
FROM staff.users u
LEFT JOIN staff.user_roles ur ON u.staff_id = ur.staff_id
LEFT JOIN staff.roles r ON ur.role_id = r.role_id
WHERE u.email = 'problematic_user@email.com';
```

**Fix:**

```sql
-- Assign a role to the user
INSERT INTO staff.user_roles (staff_id, role_id, assigned_at, assigned_by, is_active)
VALUES (USER_STAFF_ID, 8, NOW(), 'system', true); -- Assign ROLE_SUPER_ADMIN
```

---

## Success Criteria

Your RBAC implementation is working correctly if:

1. ✅ **JWT contains roles** - All login responses include `roles` array in JWT payload
2. ✅ **Super Admin has full access** - Can perform all operations
3. ✅ **Restricted roles are blocked** - ROLE_MAINTENANCE_STAFF cannot access staff management
4. ✅ **Wildcards work** - `booking.*` grants access to all booking operations
5. ✅ **Deny takes precedence** - ROLE_ADMIN cannot update settings despite having `*`
6. ✅ **Multi-role OR logic** - User with multiple roles gets combined permissions
7. ✅ **Public endpoints accessible** - No auth required for whitelisted routes
8. ✅ **Invalid tokens rejected** - 401 for missing/invalid/expired tokens
9. ✅ **Audit logging works** - `staff.role_audit_log` captures role changes
10. ✅ **System roles immutable** - Cannot delete/modify roles with `is_system=true`

---

## Next Steps After Testing

1. **Create a test report** documenting all scenarios and results
2. **Adjust permissions** in JSON configs based on actual business requirements
3. **Add more granular permissions** as needed for specific features
4. **Implement frontend permission gates** using the same permission strings
5. **Monitor audit logs** for role changes and access patterns
6. **Plan for API key RBAC** to extend the same system to API keys

---

## Additional Resources

- **RBAC Design Document:** `/guides/rbac-design-document.md`
- **RBAC Implementation Checklist:** `/guides/rbac-implementation-checklist.md`
- **Migration Scripts:** `/aoap-data-layer/migrations/`
- **JSON Configs:** `/aoap-api-gateway/config/`

---

**Document Version:** 1.0  
**Last Updated:** 2026-02-01  
**Author:** AI Assistant
