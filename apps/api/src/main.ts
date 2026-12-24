import { createApp } from "./app";
import { loadConfig } from "./config";

(async () => {
  const config = loadConfig(), app = await createApp(config);
  await app.listen(config.API_PORT);
  // The web server keeps its connections open and uses them again. Node closes idle ones after 5 seconds, and a request sent at that moment is lost.
  const server = app.getHttpServer(); server.keepAliveTimeout = 75_000; server.headersTimeout = 80_000;
  console.log(`API ready on port ${config.API_PORT}`);
})().catch((e) => { console.error(e.message); process.exit(1); });
