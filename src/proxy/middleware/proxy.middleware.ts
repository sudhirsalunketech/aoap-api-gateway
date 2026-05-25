import { AppConfigService } from '@/config/appConfig.service';
import { WinstonLogger } from '@aoap/aoap-data-layer';
import { Injectable, NestMiddleware } from '@nestjs/common';
import { NextFunction, Request, Response } from 'express';
import { createProxyMiddleware } from 'http-proxy-middleware';

// Add a custom property 'user' to the Express Request type
declare global {
  namespace Express {
    interface Request {
      user?: any;
      serviceName?: string;
    }
  }
}

/**
 * Routes that require the raw (un-parsed) request body to be forwarded as-is.
 * Stripe webhook signature verification depends on the exact byte sequence
 * of the original body; re-serialising via JSON.stringify() breaks it.
 */
const RAW_BODY_ROUTES = ['/api/payment/webhook'];

@Injectable()
export class ProxyMiddleware implements NestMiddleware {
  private readonly context = ProxyMiddleware.name;

  constructor(
    private readonly configService: AppConfigService,
    private readonly logger: WinstonLogger,
  ) {}

  use(req: Request, res: Response, next: NextFunction) {
    const routes = this.configService.getRoutes();
    const targetRoute = routes.find((route) => req.path.startsWith(route.path));

    if (targetRoute) {
      this.logger.log(`Proxying request to downstream service`, this.context, {
        serviceName: targetRoute.serviceName,
        target: targetRoute.target,
        method: req.method,
        path: req.path,
        userId: req.user?.sub,
      });

      // Check if this route requires raw body forwarding
      const isRawBodyRoute = RAW_BODY_ROUTES.some((r) => req.path === r);

      const proxy = createProxyMiddleware({
        target: targetRoute.target,
        changeOrigin: true,
        on: {
          proxyReq: (proxyReq, req: Request, res: Response) => {
            // We can attach service info to the request for later use in other middleware (e.g., RBAC)
            req.serviceName = targetRoute.serviceName;
            console.log(
              `[AG] Proxying to '${targetRoute.serviceName}' at: ${targetRoute.target}${proxyReq.path}`,
            );

            // Remove any existing AOAP headers for security
            proxyReq.removeHeader('X-AOAP-SUB');
            proxyReq.removeHeader('X-AOAP-ROLES');
            proxyReq.removeHeader('X-AOAP-EMAIL');
            proxyReq.removeHeader('X-AOAP-TYPE');

            // Add user context to downstream services
            if (req.user) {
              const userSub =
                req.user.sub ?? req.user.guestId ?? req.user.userId;
              if (userSub != null && String(userSub) !== '') {
                proxyReq.setHeader('X-AOAP-SUB', String(userSub));
              }

              if (req.user.roles && req.user.roles.length > 0) {
                proxyReq.setHeader('X-AOAP-ROLES', req.user.roles.join(','));
              }

              if (req.user.email) {
                proxyReq.setHeader('X-AOAP-EMAIL', req.user.email);
              }

              if (req.user.type) {
                proxyReq.setHeader('X-AOAP-TYPE', req.user.type); // 'staff' or 'guest'
              }
            }

            const expressReq = req as Request;

            // For raw body routes (e.g., Stripe webhooks), forward the original
            // raw body so that signature verification succeeds downstream.
            if (isRawBodyRoute) {
              const rawBody = (expressReq as any).rawBody as Buffer | undefined;
              if (rawBody) {
                proxyReq.setHeader('Content-Length', rawBody.length);
                proxyReq.write(rawBody);
              }
            } else if (expressReq.body && Object.keys(expressReq.body).length) {
              const bodyData = JSON.stringify(expressReq.body);
              // We must update the content-length header to reflect the new body
              proxyReq.setHeader('Content-Length', Buffer.byteLength(bodyData));
              // And write the new body to the request stream
              proxyReq.write(bodyData);
            }
          },

          error: (err, req: Request, res: Response) => {
            console.error('[AG] Proxy error:', err);
            this.logger.error(
              `Proxy error occurred`,
              this.context,
              err.message,
            );
            res.status(502).send('Bad Gateway');
          },
        },
      });
      return proxy(req, res, next);
    }

    // If no route matches, return a 404
    this.logger.warn(`No proxy route found for request`, this.context, {
      method: req.method,
      path: req.path,
      userId: req.user?.sub,
    });
    res.status(404).send('Cannot ' + req.method + ' ' + req.path);
  }
}
