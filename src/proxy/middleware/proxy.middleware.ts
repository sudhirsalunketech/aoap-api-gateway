import { AppConfigService } from '@/config/appConfig.service';
import { Injectable, NestMiddleware } from '@nestjs/common';
import { NextFunction, Request, Response } from 'express';
import { createProxyMiddleware } from 'http-proxy-middleware';

@Injectable()
export class ProxyMiddleware implements NestMiddleware {
  constructor(private readonly configService: AppConfigService) {}

  use(req: Request, res: Response, next: NextFunction) {
    const routes = this.configService.getRoutes();
    const targetRoute = routes.find((route) => req.path.startsWith(route.path));

    if (targetRoute) {
      const proxy = createProxyMiddleware({
        target: targetRoute.target,
        changeOrigin: true,
        pathRewrite: (path, req) => {
          const serviceSpecificPrefix = targetRoute.path.replace('/api', '');
          const newPath = path.replace(serviceSpecificPrefix, '');
          return newPath;
        },
        on: {
          proxyReq: (proxyReq, req, res) => {
            // We can attach service info to the request for later use in other middleware (e.g., RBAC)
            (req as any).serviceName = targetRoute.serviceName;
            console.log(
              `[AG] Proxying to '${targetRoute.serviceName}' at: ${targetRoute.target}${proxyReq.path}`,
            );

            const expressReq = req as Request;

            if (expressReq.body && Object.keys(expressReq.body).length) {
              const bodyData = JSON.stringify(expressReq.body);
              // We must update the content-length header to reflect the new body
              proxyReq.setHeader('Content-Length', Buffer.byteLength(bodyData));
              // And write the new body to the request stream
              proxyReq.write(bodyData);
            }
          },

          error: (err, req, res) => {
            console.error('[AG] Proxy error:', err);
            (res as Response).status(502).send('Bad Gateway');
          },
        },
      });
      return proxy(req, res, next);
    }

    // If no route matches, return a 404
    res.status(404).send('Cannot ' + req.method + ' ' + req.path);
  }
}
