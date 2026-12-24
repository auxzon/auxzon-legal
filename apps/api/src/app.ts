import "reflect-metadata";
import { Controller, Get, Module } from "@nestjs/common";
import { APP_FILTER, APP_GUARD, NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { ThrottlerGuard, ThrottlerModule } from "@nestjs/throttler";
import helmet from "helmet";
import { Ai, AI, claude } from "./ai";
import { Auth, AuthController } from "./auth";
import { ChronologyController } from "./chronology";
import { CONFIG, Config } from "./config";
import { Db } from "./db";
import { Findings } from "./findings";
import { DraftsController, FormatsController } from "./drafts";
import { Errors, Gate, Public } from "./http";
import { Jobs } from "./jobs";
import { Mail } from "./mail";
import { DocumentsController, MattersController } from "./matters";
import { QuestionsController } from "./questions";
import { Reader } from "./reader";
import { ReadingController } from "./reading";
import { Scanner } from "./scan";
import { Storage } from "./storage";
import { ActivityController, TeamController } from "./team";
import { Vault } from "./vault";

@Controller("health")
class HealthController { @Public() @Get() ok() { return { ok: true }; } }

export async function createApp(config: Config, ai: Ai | null = config.AI_PROVIDER === "claude" ? claude(config) : null) {
  @Module({
    imports: [ThrottlerModule.forRoot([{ limit: 300, ttl: 60_000 }])],
    controllers: [HealthController, AuthController, TeamController, ActivityController, DocumentsController, ReadingController, ChronologyController, QuestionsController, DraftsController, FormatsController, MattersController],
    providers: [{ provide: CONFIG, useValue: config }, Db, Mail, Storage, Vault, Scanner, Reader, Findings, Jobs, Auth, { provide: AI, useValue: ai },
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
