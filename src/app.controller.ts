import { AppService } from '@/app.service';
import { Controller, Get } from '@nestjs/common';

@Controller('health')
export class AppController {
  constructor(private readonly appService: AppService) {}

  @Get()
  getHealth() {
    return this.appService.getHealthStatus();
  }
}
