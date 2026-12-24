const { validateEnv } = require("../src/config/env");
const { connectDB } = require("../src/config/db");
const app = require("../src/app");

let readyPromise = null;

async function ensureReady() {
  if (!readyPromise) {
    readyPromise = (async () => {
      validateEnv();
      await connectDB();
    })().catch((err) => {
      readyPromise = null;
      throw err;
    });
  }
  return readyPromise;
}

module.exports = async (req, res) => {
  try {
    await ensureReady();
    return app(req, res);
  } catch (error) {
    console.error("[Vercel Handler Init Error]", error.message);
    res.statusCode = 500;
    res.setHeader("Content-Type", "application/json");
    return res.end(
      JSON.stringify({
        success: false,
        message: "Server initialization failed. Check environment variables.",
      })
    );
  }
};
