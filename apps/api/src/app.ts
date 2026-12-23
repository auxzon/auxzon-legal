import "reflect-metadata";
import { Controller, Get, Module } from "@nestjs/common";
import { APP_FILTER, APP_GUARD, NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { ThrottlerGuard, ThrottlerModule } from "@nestjs/throttler";
import helmet from "helmet";
import { Auth, AuthController } from "./auth";
import { CONFIG, Config } from "./config";
import { Db } from "./db";
import { Errors, Gate, Public } from "./http";
import { Mail } from "./mail";
import { DocumentsController, MattersController } from "./matters";
import { Storage } from "./storage";
import { ActivityController, TeamController } from "./team";

@Controller("health")
class HealthController { @Public() @Get() ok() { return { ok: true }; } }

export async function createApp(config: Config) {
  @Module({
    imports: [ThrottlerModule.forRoot([{ limit: 300, ttl: 60_000 }])],
    controllers: [HealthController, AuthController, TeamController, ActivityController, DocumentsController, MattersController],
    providers: [{ provide: CONFIG, useValue: config }, Db, Mail, Storage, Auth,
      { provide: APP_GUARD, useClass: ThrottlerGuard }, { provide: APP_GUARD, useClass: Gate }, { provide: APP_FILTER, useClass: Errors }],
  })
  class AppModule {}
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { logger: ["error", "warn"], abortOnError: false });
  app.setGlobalPrefix("api");
  app.set("trust proxy", config.TRUST_PROXY);
  app.use(helmet());
  app.enableShutdownHooks();
  return app;
}
