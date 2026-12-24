const path = require("path");
const dotenv = require("dotenv");

dotenv.config({ path: path.resolve(__dirname, "../../.env") });

const parseOrigins = (value) => {
  if (!value) return ["http://localhost:3000"];
  return value
    .split(",")
    .map((origin) => origin.trim().replace(/\/+$/, ""))
    .filter(Boolean);
};

const env = {
  port: Number(process.env.PORT) || 5000,
  nodeEnv: process.env.NODE_ENV || "development",
  isProd: process.env.NODE_ENV === "production",
  mongoUri: process.env.MONGO_DB_URI || "",
  mongoDbName: process.env.MONGO_DB_NAME || "fieldbook",
  jwtSecret:
    process.env.JWT_SECRET ||
    (process.env.NODE_ENV === "production"
      ? ""
      : "fieldbook-dev-secret-change-in-production-min-32-chars"),
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || "7d",
  clientOrigins: parseOrigins(process.env.CLIENT_ORIGIN),
  googleClientId: process.env.GOOGLE_CLIENT_ID || "",
  stripeSecretKey: process.env.STRIPE_SECRET_KEY || "",
  stripeWebhookSecret: process.env.STRIPE_WEBHOOK_SECRET || "",
};

function validateEnv() {
  const missing = [];
  if (!env.mongoUri) missing.push("MONGO_DB_URI");
  if (!env.jwtSecret || env.jwtSecret.length < 32) {
    missing.push("JWT_SECRET (at least 32 characters)");
  }
  if (missing.length > 0) {
    throw new Error(`Missing or invalid environment variables: ${missing.join(", ")}`);
  }
}

module.exports = { env, validateEnv };
