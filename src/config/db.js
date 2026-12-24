const { MongoClient, ServerApiVersion } = require("mongodb");
const { env } = require("./env");

let client = null;
let db = null;

function extractDbNameFromUri(uri) {
  try {
    const parsed = new URL(uri);
    const pathname = parsed.pathname.replace(/^\/+/, "");
    return pathname || null;
  } catch {
    return null;
  }
}

async function connectDB() {
  if (db) return db;

  if (!env.mongoUri) {
    throw new Error("MONGO_DB_URI is not set in server-side/.env");
  }

  client = new MongoClient(env.mongoUri, {
    serverApi: {
      version: ServerApiVersion.v1,
      strict: false,
      deprecationErrors: true,
    },
    maxPoolSize: 10,
  });

  await client.connect();
  const dbName = env.mongoDbName || extractDbNameFromUri(env.mongoUri) || "fieldbook";
  db = client.db(dbName);
  await ensureIndexes(db);
  return db;
}

function getDB() {
  if (!db) {
    throw new Error("Database not initialized. Call connectDB() first.");
  }
  return db;
}

async function ensureIndexes(database) {
  await database.collection("users").createIndex({ email: 1 }, { unique: true });
  await database.collection("turfs").createIndex({ ownerId: 1 });
  await database.collection("turfs").createIndex({ sport: 1, city: 1, pricePerHour: 1 });
  await database
    .collection("turfs")
    .createIndex({ name: "text", city: "text", area: "text", sport: "text" });

  // Core business rule: prevent double booking for the same turf, date, and hour slot
  // while allowing cancelled slots to be booked again by someone else.
  await database.collection("bookings").createIndex(
    { turfId: 1, date: 1, timeSlot: 1 },
    {
      unique: true,
      name: "unique_active_turf_slot",
      partialFilterExpression: {
        status: { $in: ["pending", "paid", "approved", "completed"] },
      },
    }
  );
  await database.collection("bookings").createIndex({ userId: 1, createdAt: -1 });
  await database.collection("bookings").createIndex({ ownerId: 1, date: -1 });
  await database.collection("payments").createIndex({ stripeSessionId: 1 }, { unique: true, sparse: true });
  await database.collection("payments").createIndex({ bookingId: 1 });
}

async function closeDB() {
  if (client) {
    await client.close();
    client = null;
    db = null;
  }
}

module.exports = { connectDB, getDB, closeDB };
