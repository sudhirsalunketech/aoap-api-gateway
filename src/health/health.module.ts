import { AppConfigModule } from '@/config/appConfig.module';
import { HealthController } from '@/health/health.controller';
import { HttpModule } from '@nestjs/axios';
import { Module } from '@nestjs/common';
import { TerminusModule } from '@nestjs/terminus';

@Module({
  imports: [TerminusModule, HttpModule, AppConfigModule],
  controllers: [HealthController],
})
export class HealthModule {}
