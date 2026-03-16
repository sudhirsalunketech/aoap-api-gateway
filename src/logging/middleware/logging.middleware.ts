import { LoggingRepo, WinstonLogger } from '@aoap/aoap-data-layer';
import { Injectable, NestMiddleware } from '@nestjs/common';
import { NextFunction, Request, Response } from 'express';

// Sanitize headers to avoid logging sensitive info like Authorization tokens
const sanitizeHeaders = (headers: Record<string, any>) => {
  const sanitized = { ...headers };
  if (sanitized.authorization) {
    sanitized.authorization = '[REDACTED]';
  }
  if (sanitized.cookie) {
    sanitized.cookie = '[REDACTED]';
  }
  return sanitized;
};

// Dependent
// @Injectable()
// export class LoggingMiddleware implements NestMiddleware {
//   constructor(private readonly loggingRepo: LoggingRepo) {}

//   use(req: Request, res: Response, next: NextFunction) {
//     const { ip, method, path: url } = req;
//     const userAgent = req.get('user-agent') || '';

//     // The 'finish' event is emitted when the response has been sent
//     res.on('finish', () => {
//       const { statusCode } = res;

//       const logData = {
//         timestamp: new Date(),
//         ip,
//         method,
//         path: url,
//         statusCode,
//         userId: req.user?.sub, // 'sub' from JWT payload
//         role: req.user?.role,
//         serviceName: req.serviceName, // Attached by our ProxyMiddleware
//         userAgent,
//         headers: sanitizeHeaders(req.headers),
//       };

//       this.loggingRepo
//         .createLog(logData)
//         .then(() =>
//           console.log('[LoggingMiddleware] Request logged successfully.'),
//         )
//         .catch((err) =>
//           console.error('[LoggingMiddleware] Failed to log request:', err),
//         );
//     });

//     next();
//   }
// }

// Fallback
@Injectable()
export class LoggingMiddleware implements NestMiddleware {
  private readonly context = LoggingMiddleware.name;

  constructor(
    private readonly loggingRepo: LoggingRepo,
    private readonly logger: WinstonLogger,
  ) {}

  use(req: Request, res: Response, next: NextFunction) {
    const { ip, method, path: url } = req;
    const userAgent = req.get('user-agent') || '';

    res.on('finish', () => {
      const { statusCode } = res;

      const logData = {
        timestamp: new Date(),
        ip,
        method,
        path: url,
        statusCode,
        userId: req.user?.sub,
        role: req.user?.role,
        serviceName: req.serviceName,
        userAgent,
        headers: sanitizeHeaders(req.headers),
      };

      this.loggingRepo
        .createLog(logData)
        .then((logEntry) => {
          // Only log to the console if the database operation was actually successful
          if (logEntry) {
            console.log(
              '[LoggingMiddleware] Request logged successfully to database.',
            );
            this.logger.log(
              `Request logged to database successfully`,
              this.context,
              {
                method,
                path: url,
                statusCode,
                userId: logData.userId,
                serviceName: logData.serviceName,
              },
            );
          }
        })
        .catch((err) => {
          console.error(
            '[LoggingMiddleware] An unexpected error occurred while trying to log request:',
            err,
          );
          this.logger.error(
            `Failed to log request to database`,
            this.context,
            err,
          );
        });
    });

    next();
  }
}
