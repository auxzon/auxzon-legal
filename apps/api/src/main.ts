import { createApp } from "./app";
import { loadConfig } from "./config";

(async () => {
  const config = loadConfig(), app = await createApp(config);
  await app.listen(config.API_PORT);
  console.log(`API ready on port ${config.API_PORT}`);
})().catch((e) => { console.error(e.message); process.exit(1); });
