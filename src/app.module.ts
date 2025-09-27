import { AppController } from '@/app.controller';
import { AppService } from '@/app.service';
import { AuthModule } from '@/auth/auth.module';
import { AuthMiddleware } from '@/auth/middleware/auth.middleware';
import { AppConfigModule } from '@/config/appConfig.module';
import { LoggingMiddleware } from '@/logging/middleware/logging.middleware';
import { ProxyMiddleware } from '@/proxy/middleware/proxy.middleware';
import { LoggingModule, MongoDbConnectionModule } from '@aoap/aoap-data-layer';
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
    LoggingModule.register({ collectionName: 'logs' }),
    AppConfigModule,
    AuthModule,
  ],
  controllers: [AppController],
  providers: [AppService, LoggingMiddleware],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer
      .apply(LoggingMiddleware)
      .forRoutes({ path: '*', method: RequestMethod.ALL });

    consumer
      .apply(AuthMiddleware, ProxyMiddleware)
      .exclude({ path: 'health', method: RequestMethod.GET })
      .forRoutes({ path: '*', method: RequestMethod.ALL });
  }
}
