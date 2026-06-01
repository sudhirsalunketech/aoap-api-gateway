import { hasPermission } from '@/auth/utils/permissions.util';
import { AppConfigService } from '@/config/appConfig.service';
import {
  ApiKeyRepo,
  UsersServiceRepo,
  WinstonLogger,
} from '@aoap/aoap-data-layer';
import { Injectable, NestMiddleware } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import { NextFunction, Request, Response } from 'express';
import { match } from 'path-to-regexp';
import { PermissionResolverService } from '../services/permission-resolver.service';

// Add a custom property 'user' to the Express Request type
declare global {
  namespace Express {
    interface Request {
      user?: any;
      serviceName?: string;
    }
  }
}

@Injectable()
export class AuthMiddleware implements NestMiddleware {
  private readonly context = AuthMiddleware.name;
  private readonly rbacEnabled: boolean;

  constructor(
    private readonly jwtService: JwtService,
    private readonly appConfigService: AppConfigService,
    private readonly logger: WinstonLogger,
    private readonly apiKeyRepo: ApiKeyRepo,
    private readonly usersRepo: UsersServiceRepo,
    private readonly permissionResolver: PermissionResolverService,
  ) {
    // Read RBAC_ENABLED from environment (default: true)
    this.rbacEnabled = process.env.RBAC_ENABLED !== 'false';
    this.logger.log(
      `RBAC System: ${this.rbacEnabled ? 'ENABLED' : 'DISABLED'}`,
      this.context,
    );
  }

  async use(req: Request, res: Response, next: NextFunction) {
    console.log(
      `[AuthMiddleware] Checking auth for: ${req.method} ${req.path}`,
    );

    this.logger.log(`Checking authentication for request`, this.context, {
      method: req.method,
      path: req.path,
      ip: req.ip,
    });

    // --- Logic to find the matching service and its RBAC rules ---
    const routeConfig = this.appConfigService
      .getRoutes()
      .find((route) => req.path.startsWith(route.path));
    if (!routeConfig) {
      this.logger.warn(`No route configuration found for path`, this.context, {
        method: req.method,
        path: req.path,
      });
      // If no service route matches, let it fall through to the proxy's 404 handler
      return next();
    }

    req.serviceName = routeConfig.serviceName;
    const requestPathInService = req.path;

    // --- Get service RBAC rules from service-level JSON (auth.json, booking.json, etc.) ---
    const serviceRbacRules = this.appConfigService.getRbacRules(
      routeConfig.serviceName,
    );

    const rule = serviceRbacRules?.find((r) => {
      if (r.route === '*') return r.method === req.method;

      const matcher = match(r.route, { decode: decodeURIComponent });
      const matched = matcher(requestPathInService);

      return matched !== false && r.method === req.method;
    });

    // If no rule found, deny access
    if (!rule) {
      console.log(
        `[RBAC] FAILED: No permission mapping found for ${req.method} ${requestPathInService}. Access denied.`,
      );
      this.logger.warn(
        `RBAC check failed: No permission mapping found`,
        this.context,
        {
          method: req.method,
          path: requestPathInService,
          serviceName: routeConfig.serviceName,
        },
      );
      return res.status(403).json({
        message: 'Forbidden: No permission rule defined for this route.',
      });
    }

    // Check if route is public
    if (rule.permissions.includes('public')) {
      // Guest self-service routes still receive Bearer tokens from the web portal.
      // Attach req.user when the token is valid so the proxy can forward X-AOAP-SUB.
      await this.tryAttachUserFromBearer(req);
      console.log(`[RBAC] Route is public. Allowing access.`);
      this.logger.log(`Public route accessed`, this.context, {
        method: req.method,
        path: requestPathInService,
        serviceName: routeConfig.serviceName,
        hasUser: Boolean(req.user?.sub),
      });
      return next();
    }

    // --- 🔧 RBAC TOGGLE: If disabled, only check authentication (legacy mode) ---
    if (!this.rbacEnabled) {
      console.log(
        `[RBAC] RBAC is DISABLED. Skipping permission checks (legacy mode).`,
      );

      // Just validate authentication (JWT or API key), no permission checks
      if (rule.permissions.includes('authenticated')) {
        // Will check JWT below, continue to authentication section
      } else {
        // Route needs permissions but RBAC is off - treat as "authenticated" only
        console.log(
          `[RBAC] LEGACY MODE: Treating route as 'authenticated' only.`,
        );
      }
    }

    // --- 2. Determine Authentication Method ---
    let isAuthenticated = false;

    // A. API Key Authentication
    const apiKeyHeader = req.headers['x-api-key'];
    if (apiKeyHeader && typeof apiKeyHeader === 'string') {
      const prefix = apiKeyHeader.substring(0, 18);
      const apiKey = await this.apiKeyRepo.findByPrefix(prefix);

      if (apiKey) {
        const isMatch = await bcrypt.compare(apiKeyHeader, apiKey.keyHash);
        if (isMatch) {
          if (!apiKey.isActive) {
            return res.status(403).json({ message: 'API Key is inactive' });
          }
          if (apiKey.expiresAt && apiKey.expiresAt < new Date()) {
            return res.status(403).json({ message: 'API Key has expired' });
          }

          // Fetch owner's roles from database
          // API keys inherit permissions from their owner's roles
          const ownerRoles = await this.getUserRoles(apiKey.ownerId);

          req.user = {
            sub: apiKey.ownerId,
            userId: apiKey.ownerId,
            roles: ownerRoles, // Inherit roles from owner
            isApiKey: true,
            apiKeyId: apiKey.apiKeyId,
          };

          this.logger.log('API Key auth successful', this.context, {
            apiKeyId: apiKey.apiKeyId,
            ownerId: apiKey.ownerId,
            inheritedRoles: ownerRoles,
          });
          isAuthenticated = true;
        }
      }
    }

    // B. JWT Authentication (if not authenticated by API Key)
    if (!isAuthenticated) {
      const authHeader = req.headers.authorization;

      if (!authHeader || !authHeader.startsWith('Bearer ')) {
        console.log('[AuthMiddleware] FAILED: No Bearer token provided.');
        this.logger.warn(
          `Authentication failed: Missing Bearer token`,
          this.context,
          { method: req.method, path: req.path, ip: req.ip },
        );
        return res.status(401).json({ message: 'Unauthorized: Missing token' });
      }

      const token = authHeader.split(' ')[1];

      try {
        const payload = await this.jwtService.verifyAsync(token);
        // Attach user payload to the request for the next middleware (RBAC)
        req.user = payload;
        console.log(
          `[AuthMiddleware] SUCCESS: Token validated for user: ${payload.sub}`,
        );

        this.logger.log(`JWT token validated successfully`, this.context, {
          userId: payload.sub,
          method: req.method,
          path: req.path,
        });
        isAuthenticated = true;
      } catch (error) {
        console.log(
          `[AuthMiddleware] FAILED: Token validation error: ${error.message}`,
        );
        this.logger.error(`JWT token validation failed`, this.context, error);
        return res.status(401).json({ message: 'Unauthorized: Invalid token' });
      }
    }

    // --- 3. Authorization (RBAC) ---
    // At this point, req.user is populated

    // If RBAC is disabled, skip permission checks
    if (!this.rbacEnabled) {
      console.log(
        `[RBAC] DISABLED: User '${req.user.sub}' authenticated. Allowing access (legacy mode).`,
      );
      this.logger.log(
        `RBAC disabled - allowing authenticated user`,
        this.context,
        {
          userId: req.user.sub,
          method: req.method,
          path: requestPathInService,
        },
      );
      return next();
    }

    // If route only requires authentication (not specific permissions)
    if (rule.permissions.includes('authenticated')) {
      console.log(
        `[RBAC] Route requires authentication only. User authenticated, allowing access.`,
      );
      return next();
    }

    // Check permissions using role-based system
    const userRoles = req.user.roles || [];

    const hasAccess = this.permissionResolver.hasPermission(
      userRoles,
      rule.permissions,
    );

    if (!hasAccess) {
      console.log(
        `[RBAC] FAILED: User '${req.user.sub}' does not have required permissions.`,
      );
      console.log(` - Required (any of): [${rule.permissions.join(', ')}]`);
      console.log(` - User roles: [${userRoles.join(', ')}]`);
      this.logger.warn(
        `RBAC authorization failed: Insufficient permissions`,
        this.context,
        {
          userId: req.user.sub,
          userRoles: userRoles,
          requiredPermissions: rule.permissions,
          method: req.method,
          path: requestPathInService,
        },
      );
      return res.status(403).json({
        message: 'Forbidden: Insufficient permissions.',
        required: rule.permissions,
      });
    }

    console.log(
      `[RBAC] SUCCESS: User '${req.user.sub}' has required permissions.`,
    );

    this.logger.log(`RBAC authorization successful`, this.context, {
      userId: req.user.sub,
      userRoles: userRoles,
      requiredPermissions: rule.permissions,
      method: req.method,
      path: requestPathInService,
      serviceName: routeConfig.serviceName,
    });

    next();
  }

  /**
   * On public routes, optionally validate Bearer JWT without rejecting the request.
   */
  private async tryAttachUserFromBearer(req: Request): Promise<void> {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return;
    }

    const token = authHeader.split(' ')[1];
    try {
      const payload = await this.jwtService.verifyAsync(token);
      req.user = payload;
    } catch {
      // Invalid or expired token — leave anonymous; downstream may still decode Bearer.
    }
  }

  /**
   * Helper method to get user roles from database
   */
  private async getUserRoles(staffId: string): Promise<string[]> {
    try {
      const userRoles = await this.usersRepo.findUserRolesWithDetails(staffId);

      const roles = userRoles
        .filter((ur) => ur.isActive && ur.role?.isActive)
        .map((ur) => ur.role?.roleName)
        .filter((name) => name);

      return roles;
    } catch (error) {
      this.logger.error('Failed to fetch user roles', this.context, error);
      return []; // Return empty array on error
    }
  }
}
