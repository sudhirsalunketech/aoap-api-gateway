import { hasPermission } from '@/auth/utils/permissions.util';
import { AppConfigService } from '@/config/appConfig.service';
import { ApiKeyRepo, WinstonLogger } from '@aoap/aoap-data-layer';
import { Injectable, NestMiddleware } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import { NextFunction, Request, Response } from 'express';
import { match } from 'path-to-regexp';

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

  constructor(
    private readonly jwtService: JwtService,
    private readonly appConfigService: AppConfigService,
    private readonly logger: WinstonLogger,
    private readonly apiKeyRepo: ApiKeyRepo,
  ) {}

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

    const serviceRbacRules = this.appConfigService.getRbacRules(
      routeConfig.serviceName,
    );
    const requestPathInService = req.path;

    // simple path matching
    // const rule = serviceRbacRules?.find(
    //   (r) =>
    //     (r.route === requestPathInService || r.route === '*') &&
    //     r.method === req.method,
    // );

    // path parameters matching `/:id`
    const rule = serviceRbacRules?.find((r) => {
      if (r.route === '*') return r.method === req.method;

      const matcher = match(r.route, { decode: decodeURIComponent });
      const matched = matcher(requestPathInService);

      return matched !== false && r.method === req.method;
    });

    // --- Check if the route is public ---
    if (rule && rule.permissions.includes('public')) {
      console.log(`[AuthMiddleware] Route is public. Allowing access.`);
      this.logger.log(`Public route accessed`, this.context, {
        method: req.method,
        path: requestPathInService,
        serviceName: routeConfig.serviceName,
      });
      return next(); // This is a public route, skip JWT check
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

          req.user = {
            sub: apiKey.ownerId,
            userId: apiKey.ownerId,
            permissions: apiKey.permissions,
            roles: [], // API Keys might inherently not have roles, or inherited. Permissions are key.
            isApiKey: true,
          };

          this.logger.log('API Key auth successful', this.context, {
            apiKeyId: apiKey.apiKeyId,
            ownerId: apiKey.ownerId,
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
    // At this point, req.user is populated.

    if (!rule) {
      // route not defined in RBAC config
      console.log(
        `[RBAC] FAILED: No RBAC rule found for ${req.method} ${requestPathInService}. Access denied.`,
      );
      this.logger.warn(
        `RBAC check failed: No rule found for route`,
        this.context,
        {
          method: req.method,
          path: requestPathInService,
          userId: req.user.sub,
          serviceName: routeConfig.serviceName,
        },
      );
      return res.status(403).json({
        message: 'Forbidden: No permission rule defined for this route.',
      });
    }

    // Check 'authenticated' permission (no specific perm required)
    if (rule.permissions.includes('authenticated')) {
      console.log(
        `[AuthMiddleware] Route requires authentication only. User is authenticated.`,
      );
      this.logger.log(`Authenticated route accessed`, this.context, {
        method: req.method,
        path: requestPathInService,
        userId: req.user.sub,
        serviceName: routeConfig.serviceName,
      });
      return next();
    }

    // Check specific permissions
    const userHasPermission = hasPermission(
      req.user.permissions || [],
      rule.permissions,
    );

    if (!userHasPermission) {
      console.log(
        `[RBAC] FAILED: User '${req.user.sub}' does not have required permissions.`,
      );
      console.log(` - Required: [${rule.permissions.join(', ')}]`);
      console.log(
        ` - User has: [${req.user.permissions?.join(', ') || 'none'}]`,
      );
      this.logger.warn(
        `RBAC authorization failed: Insufficient permissions`,
        this.context,
        {
          userId: req.user.sub,
          requiredPermissions: rule.permissions,
          userPermissions: req.user.permissions,
          method: req.method,
          path: requestPathInService,
        },
      );
      return res
        .status(403)
        .json({ message: 'Forbidden: Insufficient permissions.' });
    }

    console.log(
      `[RBAC] SUCCESS: User '${req.user.sub}' has required permissions.`,
    );

    this.logger.log(`RBAC authorization successful`, this.context, {
      userId: req.user.sub,
      permissions: req.user.permissions,
      method: req.method,
      path: requestPathInService,
      serviceName: routeConfig.serviceName,
    });

    next();
  }
}
