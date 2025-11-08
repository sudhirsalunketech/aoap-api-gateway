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

            proxyReq.removeHeader('X-AOAP-SUB');
            // proxyReq.removeHeader('X-AOAP-ROLE');
            // proxyReq.removeHeader('X-AOAP-PERMISSIONS');

            if (req.user) {
              proxyReq.setHeader('X-AOAP-SUB', req.user.sub);

              // if (req.user.role) {
              //   proxyReq.setHeader('X-AOAP-ROLE', req.user.role);
              // }
              // if (req.user.permissions) {
              //   proxyReq.setHeader(
              //     'X-AOAP-PERMISSIONS',
              //     req.user.permissions.join(','),
              //   );
              // }
            }

            const expressReq = req as Request;

            if (expressReq.body && Object.keys(expressReq.body).length) {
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
