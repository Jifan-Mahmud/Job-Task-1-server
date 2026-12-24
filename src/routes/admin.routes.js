const express = require("express");
const { ObjectId } = require("mongodb");
const { z } = require("zod");
const { getDB } = require("../config/db");
const { verifyJWT, verifyAdmin, sanitizeUser } = require("../middleware/auth");
const { parseOrThrow } = require("../utils/validators");
const { HttpError } = require("../utils/httpError");

const router = express.Router();

const roleSchema = z.object({
  role: z.enum(["player", "owner", "admin"]),
});

const blockSchema = z.object({
  isBlocked: z.boolean(),
});

// Every admin route requires a valid JWT AND admin role
router.use(verifyJWT, verifyAdmin);

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// GET /api/admin/users
router.get("/users", async (req, res, next) => {
  try {
    const db = getDB();
    const search = typeof req.query.search === "string" ? req.query.search.trim() : "";
    const role = typeof req.query.role === "string" ? req.query.role.trim() : "";

    const filter = {};
    if (search) {
      const rx = new RegExp(escapeRegex(search), "i");
      filter.$or = [{ name: rx }, { email: rx }];
    }
    if (role && ["player", "owner", "admin"].includes(role)) {
      filter.role = role;
    }

    const docs = await db
      .collection("users")
      .find(filter, { projection: { passwordHash: 0 } })
      .sort({ createdAt: -1 })
      .toArray();

    return res.json({
      success: true,
      items: docs.map(sanitizeUser),
    });
  } catch (error) {
    return next(error);
  }
});

// PATCH /api/admin/users/:id/role
router.patch("/users/:id/role", async (req, res, next) => {
  try {
    if (!ObjectId.isValid(req.params.id)) {
      throw new HttpError(400, "Invalid user ID.");
    }
    const { role } = parseOrThrow(roleSchema, req.body);

    if (req.params.id === req.user.id && role !== "admin") {
      throw new HttpError(400, "You cannot remove your own admin role.");
    }

    const db = getDB();
    const usersCol = db.collection("users");
    const target = await usersCol.findOne({ _id: new ObjectId(req.params.id) });
    if (!target) {
      throw new HttpError(404, "User not found.");
    }

    await usersCol.updateOne(
      { _id: target._id },
      { $set: { role, updatedAt: new Date() } }
    );
    const updated = await usersCol.findOne(
      { _id: target._id },
      { projection: { passwordHash: 0 } }
    );

    return res.json({
      success: true,
      message: `Role updated to ${role}.`,
      user: sanitizeUser(updated),
    });
  } catch (error) {
    return next(error);
  }
});

// PATCH /api/admin/users/:id/block
router.patch("/users/:id/block", async (req, res, next) => {
  try {
    if (!ObjectId.isValid(req.params.id)) {
      throw new HttpError(400, "Invalid user ID.");
    }
    const { isBlocked } = parseOrThrow(blockSchema, req.body);

    if (req.params.id === req.user.id && isBlocked) {
      throw new HttpError(400, "You cannot block your own admin account.");
    }

    const db = getDB();
    const usersCol = db.collection("users");
    const target = await usersCol.findOne({ _id: new ObjectId(req.params.id) });
    if (!target) {
      throw new HttpError(404, "User not found.");
    }

    await usersCol.updateOne(
      { _id: target._id },
      { $set: { isBlocked, updatedAt: new Date() } }
    );
    const updated = await usersCol.findOne(
      { _id: target._id },
      { projection: { passwordHash: 0 } }
    );

    return res.json({
      success: true,
      message: isBlocked ? "User account blocked." : "User account unblocked.",
      user: sanitizeUser(updated),
    });
  } catch (error) {
    return next(error);
  }
});

// GET /api/admin/payments
router.get("/payments", async (_req, res, next) => {
  try {
    const db = getDB();
    const docs = await db
      .collection("payments")
      .find({})
      .sort({ createdAt: -1 })
      .toArray();

    let paidRevenueBDT = 0;
    let paidCount = 0;
    let pendingCount = 0;
    for (const p of docs) {
      if (p.status === "paid") {
        paidRevenueBDT += Number(p.amountBDT || 0);
        paidCount += 1;
      } else {
        pendingCount += 1;
      }
    }

    return res.json({
      success: true,
      summary: {
        totalRecords: docs.length,
        paidCount,
        pendingCount,
        paidRevenueBDT,
      },
      items: docs.map((p) => ({
        id: String(p._id),
        bookingId: String(p.bookingId),
        receiptNumber: p.receiptNumber || "",
        turfName: p.turfName || "",
        userName: p.userName || "",
        userEmail: p.userEmail || "",
        customerEmail: p.customerEmail || p.userEmail || "",
        amountBDT: p.amountBDT,
        currency: p.currency || "bdt",
        provider: p.provider || "stripe",
        status: p.status,
        stripeSessionId: p.stripeSessionId || null,
        paymentIntentId: p.paymentIntentId || null,
        verifiedAt: p.verifiedAt || null,
        createdAt: p.createdAt,
      })),
    });
  } catch (error) {
    return next(error);
  }
});

module.exports = router;
