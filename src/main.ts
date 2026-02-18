import { AppModule } from '@/app.module';
import {
  AllExceptionsFilter,
  CorrelationMiddleware,
  WinstonLogger,
} from '@aoap/aoap-data-layer';
import { NestFactory } from '@nestjs/core';
import compression from 'compression';
import helmet from 'helmet';

async function bootstrap() {
  const app = await NestFactory.create(AppModule, {
    // Enable raw body access so we can forward unmodified bodies
    // to downstream services (needed for Stripe webhook signature verification)
    rawBody: true,
  });

  // 1. Enable Correlation ID (required for tracing)
  app.use(new CorrelationMiddleware().use.bind(new CorrelationMiddleware()));

  // 2. Global Exception Filter (logs all errors)
  const logger = app.get(WinstonLogger);
  app.useGlobalFilters(new AllExceptionsFilter(logger));

  // Security middleware
  app.use(helmet());
  app.use(compression());

  // Basic hardening and DX
  app.enableCors({
    origin:
      process.env.ALLOWED_ORIGINS?.split(',').map((org) => org.trim()) || '*',
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH'],
    allowedHeaders:
      process.env.ALLOWED_HEADERS?.split(',').map((header) => header.trim()) ||
      '*',
    credentials: true,
  });

  await app.listen(process.env.PORT ?? 9090);

  console.log(`[API Gateway] running on http://localhost:${process.env.PORT}`);
}
bootstrap();
