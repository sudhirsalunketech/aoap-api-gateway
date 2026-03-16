import { AuthModule } from '@/auth/auth.module';
import { AuthMiddleware } from '@/auth/middleware/auth.middleware';
import { AppConfigModule } from '@/config/appConfig.module';
import { HealthModule } from '@/health/health.module';
import { LoggingMiddleware } from '@/logging/middleware/logging.middleware';
import { ProxyMiddleware } from '@/proxy/middleware/proxy.middleware';
import {
  ApiKeysRepoModule,
  LoggingModule,
  MongoDbConnectionModule,
  PostgresConnectionModule,
  StaffUsersModule,
  WinstonLoggingModule,
} from '@aoap/aoap-data-layer';
import {
  MiddlewareConsumer,
  Module,
  NestModule,
  RequestMethod,
} from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    MongoDbConnectionModule.forRoot(),
    PostgresConnectionModule.forRoot(),
    ApiKeysRepoModule,
    StaffUsersModule,
    LoggingModule.register({ collectionName: 'logs' }),
    WinstonLoggingModule.register({
      serviceName: 'api-gateway',
    }),
    AppConfigModule,
    AuthModule,
    HealthModule,
  ],
  controllers: [],
  providers: [LoggingMiddleware],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer
      .apply(LoggingMiddleware)
      .forRoutes({ path: '*', method: RequestMethod.ALL });

    consumer
      .apply(AuthMiddleware, ProxyMiddleware)
      .exclude(
        { path: 'health', method: RequestMethod.GET },
        { path: 'health/*path', method: RequestMethod.GET },
      )
      .forRoutes({ path: '*', method: RequestMethod.ALL });
  }
}
