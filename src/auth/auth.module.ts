import { ApiKeysRepoModule, StaffUsersModule } from '@aoap/aoap-data-layer';
import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { JwtModule } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import * as fs from 'fs';
import * as path from 'path';
import { PermissionResolverService } from './services/permission-resolver.service';

@Module({
  imports: [
    ApiKeysRepoModule,
    StaffUsersModule,
    PassportModule,
    // Register the JwtModule to handle token verification
    JwtModule.registerAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: async (configService: ConfigService) => {
        const publicKeyPath = configService.get<string>('JWT_PUBLIC_KEY_PATH');

        if (!publicKeyPath) {
          throw new Error('JWT_PUBLIC_KEY_PATH environment variable not set.');
        }

        const absolutePath = path.resolve(process.cwd(), publicKeyPath);

        try {
          const publicKey = fs.readFileSync(absolutePath, 'utf8');

          return {
            publicKey: publicKey,
            verifyOptions: {
              algorithms: ['RS256'],
            },
          };
        } catch (error) {
          console.error(
            `[AuthModule] Failed to load public key from ${absolutePath}:`,
            error,
          );
          throw new Error('Could not load public key for JWT validation.');
        }
      },
    }),
  ],

  providers: [PermissionResolverService],
  exports: [JwtModule, PermissionResolverService],
})
export class AuthModule {}
