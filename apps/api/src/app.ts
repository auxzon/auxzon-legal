import "reflect-metadata";
import { Module } from "@nestjs/common";
import { APP_FILTER, APP_GUARD, NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { ThrottlerGuard, ThrottlerModule, ThrottlerStorage } from "@nestjs/throttler";
import helmet from "helmet";
import { Ai, AI, claude } from "./ai";
import { Alerts } from "./alerts";
import { Auth, AuthController } from "./auth";
import { Billing, BillingController, RefundsController, PAY, Pay, StandInPay } from "./billing";
import { ChronologyController } from "./chronology";
import { CONFIG, Config } from "./config";
import { ContactsController } from "./contacts";
import { Fees, FeesController } from "./fees";
import { ClientsController } from "./clients";
import { Db } from "./db";
import { ExportController, Exporter } from "./export";
import { Findings } from "./findings";
import { AllDraftsController, DraftsController, FormatsController } from "./drafts";
import { HearingsController, Reminders } from "./hearings";
import { Errors, Gate } from "./http";
import { Jobs } from "./jobs";
import { Eraser, KeepController } from "./keep";
import { Limits, USUAL } from "./limits";
import { Mail } from "./mail";
import { DocumentsController, FindController, MattersController } from "./matters";
import { QuestionsController } from "./questions";
import { Reader } from "./reader";
import { ReadingController } from "./reading";
import { Scanner } from "./scan";
import { Storage } from "./storage";
import { SupportController, SupportGrantController } from "./support";
import { TasksController } from "./tasks";
import { OrdersController } from "./orders";
import { PapersController } from "./papers";
import { StrategyController } from "./strategy";
import { KnowledgeController } from "./knowledge";
import { Authorities } from "./authorities";
import { LibraryController } from "./library";
import { ResearchController } from "./research";
import { Plans } from "./plans";
import { SampleController } from "./sample";
import { FirmsController, UsageController } from "./usage";
import { ActivityController, TeamController } from "./team";
import { AccountController, NewEmailController } from "./account";
import { DeadlinesController } from "./deadlines";
import { DictationController } from "./speech";
import { Speech, SPEECH } from "./speech-kind";
import { Translations } from "./translate";
import { TermsController, TranslationsController } from "./translations";
import { UpdatesController } from "./updates";
import { Vault } from "./vault";
import { HealthController, TeamHealthController, Watch } from "./watch";

export async function createApp(config: Config, ai: Ai | null = config.AI_PROVIDER === "claude" ? claude(config) : null, pay: Pay | null = config.PAYMENTS === "test" ? new StandInPay(config.WEB_ORIGIN) : null, speech: Speech | null = null) {
  @Module({
    imports: [ThrottlerModule.forRoot([{ limit: USUAL, ttl: 60_000 }])],
    controllers: [HealthController, TeamHealthController, FindController, AuthController, TeamController, ActivityController, DocumentsController, ReadingController, ChronologyController, StrategyController, QuestionsController, AllDraftsController, DraftsController, FormatsController, KeepController, ExportController, SupportGrantController, SupportController, ClientsController, ContactsController, FeesController, HearingsController, TasksController, OrdersController, PapersController, TranslationsController, TermsController, DictationController, AccountController, NewEmailController, DeadlinesController, UpdatesController, KnowledgeController, LibraryController, ResearchController, SampleController, UsageController, FirmsController, BillingController, RefundsController, MattersController],
    providers: [{ provide: CONFIG, useValue: config }, Db, Mail, Alerts, Watch, Eraser, Reminders, Plans, Fees, Exporter, Storage, Vault, Scanner, Reader, Findings, Authorities, Translations, Jobs, Auth, Billing, { provide: PAY, useValue: pay }, { provide: AI, useValue: ai }, { provide: SPEECH, useValue: speech },
      Limits, { provide: ThrottlerStorage, useExisting: Limits }, { provide: APP_GUARD, useClass: ThrottlerGuard }, { provide: APP_GUARD, useClass: Gate }, { provide: APP_FILTER, useClass: Errors }],
  })
  class AppModule {}
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { logger: ["error", "warn"], abortOnError: false, rawBody: true });
  app.setGlobalPrefix("api");
  app.set("trust proxy", config.TRUST_PROXY);
  // A long draft or a full page in Malayalam is far more than the usual 100 kB. Files do not come this way.
  app.useBodyParser("json", { limit: "3mb" });
  app.use(helmet());
  // Case data is never left on the disk of a shared computer.
  app.use((_: unknown, res: { setHeader(k: string, v: string): void }, next: () => void) => { res.setHeader("Cache-Control", "no-store"); next(); });
  app.enableShutdownHooks();
  return app;
}
