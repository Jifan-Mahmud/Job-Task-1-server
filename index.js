const { env, validateEnv } = require("./config/env");
const { connectDB, closeDB } = require("./config/db");
const app = require("./app");

async function start() {
  validateEnv();
  await connectDB();

  const server = app.listen(env.port, () => {
    console.log(`Fieldbook API running on http://localhost:${env.port} (${env.nodeEnv})`);
  });

  const shutdown = async () => {
    server.close(async () => {
      await closeDB();
      process.exit(0);
    });
  };

  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

start().catch((error) => {
  console.error("Failed to start Fieldbook API:", error.message);
  process.exit(1);
});
