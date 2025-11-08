import { WinstonLogger } from '@aoap/aoap-data-layer';
import { Injectable, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as fs from 'fs';
import * as path from 'path';

// Define types for our configuration for better type safety
export interface RouteConfig {
  path: string;
  target: string;
  serviceName: string;
}

export interface RbacRule {
  method: string;
  route: string;
  permissions: string[];
}

@Injectable()
export class AppConfigService implements OnModuleInit {
  private readonly context = AppConfigService.name;
  private routes: RouteConfig[] = [];
  private rbacRules = new Map<string, RbacRule[]>();

  constructor(
    private readonly configService: ConfigService,
    private readonly logger: WinstonLogger,
  ) {}

  onModuleInit() {
    this.logger.log(`Initializing application configuration`, this.context, {});
    this.loadRoutes();
    this.loadRbacRules();
    this.logger.log(
      `Application configuration initialized successfully`,
      this.context,
      { routesCount: this.routes.length, servicesCount: this.rbacRules.size },
    );
  }

  private loadRoutes() {
    const routesPath = path.join(process.cwd(), 'config', 'routing.json');
    this.logger.log(`Loading routing configuration`, this.context, {
      configPath: routesPath,
    });
    try {
      const routesFile = fs.readFileSync(routesPath, 'utf8');
      const routesFromFile: RouteConfig[] = JSON.parse(routesFile);

      // Map over the routes from the file to create the final, dynamic configuration
      this.routes = routesFromFile.map((route) => {
        // 1. Create the conventional environment variable name
        const envVarName = `${route.serviceName.toUpperCase()}_URL`;

        // 2. Get the URL from the environment
        const targetFromEnv = this.configService.get<string>(envVarName);

        // 3. Use the environment URL if it exists, otherwise use the fallback from the file
        const finalTarget = targetFromEnv || route.target;

        if (!finalTarget) {
          console.error(
            `[ConfigService] ERROR: No target URL found for service '${route.serviceName}'. Please define it in routing.json or set the '${envVarName}' environment variable.`,
          );
          this.logger.warn(`No target URL found for service`, this.context, {
            serviceName: route.serviceName,
            envVarName,
            routePath: route.path,
          });
        }

        console.log(
          `[ConfigService] Mapping route '${route.path}' to service '${route.serviceName}' at '${finalTarget}'`,
        );

        return {
          ...route,
          target: finalTarget,
        };
      });

      console.log(
        '[ConfigService] Routing configuration loaded and processed successfully.',
      );
      this.logger.log(
        `Routing configuration loaded successfully`,
        this.context,
        { routesCount: this.routes.length },
      );
    } catch (error) {
      console.error('[ConfigService] Failed to load routing.json:', error);
      this.logger.error(
        `Failed to load routing configuration`,
        this.context,
        error,
      );
    }
  }

  private loadRbacRules() {
    const configDir = path.join(process.cwd(), 'config');
    // We'll load the rules for each service defined in our routing config
    this.routes.forEach((route) => {
      const rbacPath = path.join(configDir, `${route.serviceName}.json`);
      try {
        const rbacFile = fs.readFileSync(rbacPath, 'utf8');
        const rules = JSON.parse(rbacFile);
        this.rbacRules.set(route.serviceName, rules);
        console.log(
          `[ConfigService] RBAC rules for '${route.serviceName}' loaded successfully.`,
        );
        this.logger.log(`RBAC rules loaded for service`, this.context, {
          serviceName: route.serviceName,
          rulesCount: rules.length,
        });
      } catch (error) {
        // It's okay if a service doesn't have an RBAC file, log a warning
        console.warn(
          `[ConfigService] Could not load RBAC file for '${route.serviceName}.json'.`,
        );
        this.logger.warn(`Could not load RBAC file for service`, this.context, {
          serviceName: route.serviceName,
          rbacPath,
        });
      }
    });
  }

  getRoutes(): RouteConfig[] {
    return this.routes;
  }

  getRbacRules(serviceName: string): RbacRule[] | undefined {
    return this.rbacRules.get(serviceName);
  }
}
