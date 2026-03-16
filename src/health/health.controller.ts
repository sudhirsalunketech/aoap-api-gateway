import { AppConfigService, RouteConfig } from '@/config/appConfig.service';
import { WinstonLogger } from '@aoap/aoap-data-layer';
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
  private readonly context = HealthController.name;

  constructor(
    private readonly health: HealthCheckService,
    private readonly http: HttpHealthIndicator,
    private readonly appConfigService: AppConfigService,
    private readonly httpService: HttpService,
    private readonly logger: WinstonLogger,
  ) {}

  @Get()
  @HealthCheck()
  check() {
    this.logger.log(`API Gateway health check requested`, this.context, {});
    // This provides a simple health check for the API Gateway itself.
    return this.health.check([]);
  }

  /**
   * Provides a simple "up/down" status for all downstream services.
   * Ideal for automated liveness/readiness probes (e.g., Kubernetes).
   */
  @Get('services')
  @HealthCheck()
  async checkServices() {
    const routes: RouteConfig[] = this.appConfigService.getRoutes();

    this.logger.log(
      `Downstream services health check requested`,
      this.context,
      { servicesCount: routes.length },
    );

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

    // Get unique services by creating a Map with serviceName as key
    const uniqueServicesMap = new Map<string, RouteConfig>();
    routes.forEach((route) => {
      if (!uniqueServicesMap.has(route.serviceName)) {
        uniqueServicesMap.set(route.serviceName, route);
      }
    });

    const uniqueServices = Array.from(uniqueServicesMap.values());

    this.logger.log(
      `Detailed health check requested for all services`,
      this.context,
      { uniqueServicesCount: uniqueServices.length },
    );

    const healthPromises = uniqueServices.map(async (route) => {
      const url = `${route.target}/api/${route.serviceName}/health`;

      const request$ = this.httpService.get(url, { timeout: 30000 }).pipe(
        map((response) => {
          this.logger.log(`Service health check successful`, this.context, {
            serviceName: route.serviceName,
            status: response.data.status,
          });
          return {
            serviceName: route.serviceName,
            ...response.data,
          };
        }),
        catchError((error) => {
          this.logger.warn(`Service health check failed`, this.context, {
            serviceName: route.serviceName,
            error: error.message,
            code: error.code,
            url,
          });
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

    const results = await Promise.all(healthPromises);
    const downServices = results.filter((r) => r.status === 'DOWN');

    if (downServices.length > 0) {
      this.logger.warn(`Some services are down`, this.context, {
        downServicesCount: downServices.length,
        downServices: downServices.map((s) => s.serviceName),
      });
    }

    return results;
  }
}
