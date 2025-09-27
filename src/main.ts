import { AppModule } from '@/app.module';
import { NestFactory } from '@nestjs/core';
import compression from 'compression';
import helmet from 'helmet';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);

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
