import { Injectable, Logger } from '@nestjs/common';
import * as fs from 'fs';
import * as path from 'path';

interface RolePermissions {
  name: string;
  description: string;
  allowed: string[];
  denied: string[];
}

interface RolesConfig {
  roles: RolePermissions[];
}

@Injectable()
export class PermissionResolverService {
  private readonly logger = new Logger(PermissionResolverService.name);
  private rolesMap: Map<string, RolePermissions>;

  constructor() {
    this.loadConfigurations();
  }

  /**
   * Load roles-permissions.json into memory at runtime.
   * Using fs.readFileSync instead of a static import to avoid pulling
   * the config/ directory into TypeScript's compilation scope, which
   * would widen rootDir and change the dist/ output structure.
   */
  private loadConfigurations() {
    this.rolesMap = new Map();

    const configPath = path.join(
      process.cwd(),
      'config',
      'roles-permissions.json',
    );
    const raw = fs.readFileSync(configPath, 'utf-8');
    const rolesPermissionsConfig: RolesConfig = JSON.parse(raw);

    for (const role of rolesPermissionsConfig.roles) {
      this.rolesMap.set(role.name, role);
    }

    this.logger.log(`Loaded ${this.rolesMap.size} roles`);
  }

  /**
   * Check if user has permission to access endpoint
   * @param userRoles Array of role names the user has
   * @param requiredPermissions Array of permissions required (OR logic)
   * @returns true if user has access
   */
  hasPermission(userRoles: string[], requiredPermissions: string[]): boolean {
    // Public access
    if (requiredPermissions.includes('public')) {
      return true;
    }

    // No roles = no access
    if (!userRoles || userRoles.length === 0) {
      return false;
    }

    // Aggregate allowed and denied permissions from all roles
    const aggregatedAllowed = new Set<string>();
    const aggregatedDenied = new Set<string>();

    for (const roleName of userRoles) {
      const role = this.rolesMap.get(roleName);
      if (role) {
        role.allowed.forEach((p) => aggregatedAllowed.add(p));
        role.denied.forEach((p) => aggregatedDenied.add(p));
      }
    }

    // Check each required permission (OR logic - need ANY)
    for (const required of requiredPermissions) {
      // Step 1: Check if denied
      if (this.matchesAnyPattern(required, Array.from(aggregatedDenied))) {
        continue; // This permission is denied, try next
      }

      // Step 2: Check if allowed
      if (this.matchesAnyPattern(required, Array.from(aggregatedAllowed))) {
        return true; // Found a match!
      }
    }

    return false; // No required permission matched
  }

  /**
   * Check if a permission matches any pattern in the list
   */
  private matchesAnyPattern(permission: string, patterns: string[]): boolean {
    return patterns.some((pattern) => this.matchesPattern(permission, pattern));
  }

  /**
   * Check if a permission matches a pattern (with wildcard support)
   *
   * Supports:
   * - Full wildcard: "*" matches everything
   * - Suffix wildcard: "staff.*" matches "staff.list.read", "staff.role.update", etc.
   * - Middle wildcard: "staff.*.read" matches "staff.list.read", "staff.role.read"
   * - Multiple wildcards: "*.*.read" matches "staff.list.read", "booking.catalog.read"
   */
  matchesPattern(permission: string, pattern: string): boolean {
    // Full wildcard
    if (pattern === '*') {
      return true;
    }

    // Exact match
    if (permission === pattern) {
      return true;
    }

    // No wildcards in pattern
    if (!pattern.includes('*')) {
      return false;
    }

    // Suffix wildcard (e.g., "staff.*")
    if (pattern.endsWith('.*')) {
      const prefix = pattern.slice(0, -2); // Remove ".*"
      return permission.startsWith(prefix + '.');
    }

    // Pattern has wildcard(s) in middle
    const permParts = permission.split('.');
    const patternParts = pattern.split('.');

    // Must have same number of parts
    if (permParts.length !== patternParts.length) {
      return false;
    }

    // Check each part
    for (let i = 0; i < patternParts.length; i++) {
      if (patternParts[i] === '*') {
        continue; // Wildcard matches anything
      }
      if (patternParts[i] !== permParts[i]) {
        return false; // Parts must match
      }
    }

    return true;
  }

  /**
   * Get role configuration
   */
  getRole(roleName: string): RolePermissions | undefined {
    return this.rolesMap.get(roleName);
  }

  /**
   * Reload configurations (useful for hot-reload)
   */
  reload() {
    this.loadConfigurations();
    this.logger.log('Configurations reloaded');
  }
}
