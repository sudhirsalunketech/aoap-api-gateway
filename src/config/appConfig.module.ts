import { AppConfigService } from '@/config/appConfig.service';
import { Global, Module } from '@nestjs/common';

@Global() // Makes ConfigService available application-wide
@Module({
  providers: [AppConfigService],
  exports: [AppConfigService],
})
export class AppConfigModule {}
