import { AppConfigService, RouteConfig } from '@/config/appConfig.service';
import { HttpService } from '@nestjs/axios';
import { Controller, Get } from '@nestjs/common';
import {
  HealthCheck,
  HealthCheckService,
  HttpHealthIndicator,
} from '@nestjs/terminus';
import { catchError, firstValueFrom, map, of } from 'rxjs';

@Controller('health')
export class HealthController {
  constructor(
    private readonly health: HealthCheckService,
    private readonly http: HttpHealthIndicator,
    private readonly appConfigService: AppConfigService,
    private readonly httpService: HttpService,
  ) {}

  @Get()
  @HealthCheck()
  check() {
    // This provides a simple health check for the API Gateway itself.
    return this.health.check([]);
  }

  /**
   * Provides a simple "up/down" status for all downstream services.
   * Ideal for automated liveness/readiness probes (e.g., Kubernetes).
   */
  @Get('services')
  @HealthCheck()
  checkServices() {
    const routes: RouteConfig[] = this.appConfigService.getRoutes();

    return this.health.check(
      routes.map(
        (route) => () =>
          this.http.pingCheck(
            route.serviceName,
            `${route.target}/api/${route.serviceName}/health`,
          ),
      ),
    );
  }

  /**
   * Provides a detailed, aggregated health report from all downstream services.
   * Ideal for developers and administrators to see the full picture.
   */
  @Get('services/details')
  async getDetailedHealth() {
    const routes: RouteConfig[] = this.appConfigService.getRoutes();

    const healthPromises = routes.map(async (route) => {
      const url = `${route.target}/api/${route.serviceName}/health`;

      const request$ = this.httpService.get(url, { timeout: 30000 }).pipe(
        map((response) => ({
          serviceName: route.serviceName,
          ...response.data,
        })),
        catchError((error) => {
          return of({
            serviceName: route.serviceName,
            status: 'DOWN',
            error: error.message,
            code: error.code,
          });
        }),
      );

      return firstValueFrom(request$);
    });

    return Promise.all(healthPromises);
  }
}
