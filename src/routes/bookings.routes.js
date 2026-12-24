const express = require("express");
const { ObjectId } = require("mongodb");
const { getDB } = require("../config/db");
const { verifyJWT, verifyOwner } = require("../middleware/auth");
const {
  createBookingSchema,
  updateBookingSchema,
  bookingStatusSchema,
  parseOrThrow,
} = require("../utils/validators");
const { HttpError } = require("../utils/httpError");

const router = express.Router();

function todayISO() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function makeReceiptCode(id) {
  return `FB-${String(id).slice(-6).toUpperCase()}`;
}

function serializeBooking(doc) {
  return {
    id: String(doc._id),
    receiptCode: doc.receiptCode || makeReceiptCode(doc._id),
    turfId: String(doc.turfId),
    turfName: doc.turfName,
    turfSlug: doc.turfSlug || "",
    sport: doc.sport,
    format: doc.format || "",
    city: doc.city || "",
    area: doc.area || "",
    address: doc.address || "",
    ownerId: String(doc.ownerId),
    ownerName: doc.ownerName || "",
    userId: String(doc.userId),
    userName: doc.userName || "",
    userEmail: doc.userEmail || "",
    date: doc.date,
    timeSlot: doc.timeSlot,
    teamName: doc.teamName || "",
    notes: doc.notes || "",
    amountBDT: doc.amountBDT,
    status: doc.status,
    paymentStatus: doc.paymentStatus || "unpaid",
    stripeSessionId: doc.stripeSessionId || null,
    paymentIntentId: doc.paymentIntentId || null,
    paidAt: doc.paidAt || null,
    approvedAt: doc.approvedAt || null,
    completedAt: doc.completedAt || null,
    cancelledAt: doc.cancelledAt || null,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

// POST /api/bookings — Lock a slot with strict server-side price & no-double-booking rule
router.post("/", verifyJWT, async (req, res, next) => {
  try {
    const input = parseOrThrow(createBookingSchema, req.body);
    if (input.date < todayISO()) {
      throw new HttpError(400, "Cannot book a date in the past.");
    }

    const db = getDB();
    const turfsCol = db.collection("turfs");
    const bookingsCol = db.collection("bookings");

    let turf = null;
    if (ObjectId.isValid(input.turfId)) {
      turf = await turfsCol.findOne({ _id: new ObjectId(input.turfId) });
    } else {
      turf = await turfsCol.findOne({ slug: input.turfId });
    }

    if (!turf || turf.isActive === false) {
      throw new HttpError(404, "Selected turf was not found or is inactive.");
    }

    if (!Array.isArray(turf.slots) || !turf.slots.includes(input.timeSlot)) {
      throw new HttpError(400, "Selected time slot is not offered by this turf.");
    }

    // Check proactively for a friendlier message (the partial unique index still
    // protects against simultaneous race-condition inserts with error code 11000).
    const conflict = await bookingsCol.findOne({
      turfId: turf._id,
      date: input.date,
      timeSlot: input.timeSlot,
      status: { $in: ["pending", "paid", "approved", "completed"] },
    });
    if (conflict) {
      throw new HttpError(
        409,
        "This slot has already been booked. Please choose another time."
      );
    }

    const now = new Date();
    const doc = {
      turfId: turf._id,
      turfName: turf.name,
      turfSlug: turf.slug || "",
      sport: turf.sport,
      format: turf.format || "",
      city: turf.city || "",
      area: turf.area || "",
      address: turf.address || "",
      ownerId: turf.ownerId,
      ownerName: turf.ownerName || "",
      userId: new ObjectId(req.user.id),
      userName: req.user.name,
      userEmail: req.user.email,
      date: input.date,
      timeSlot: input.timeSlot,
      teamName: input.teamName,
      notes: input.notes || "",
      // Price is strictly computed on the server from MongoDB, never trusted from client
      amountBDT: Number(turf.pricePerHour),
      status: "pending",
      paymentStatus: "unpaid",
      stripeSessionId: null,
      paymentIntentId: null,
      paidAt: null,
      approvedAt: null,
      completedAt: null,
      cancelledAt: null,
      createdAt: now,
      updatedAt: now,
    };

    const result = await bookingsCol.insertOne(doc);
    const receiptCode = makeReceiptCode(result.insertedId);
    await bookingsCol.updateOne(
      { _id: result.insertedId },
      { $set: { receiptCode } }
    );

    return res.status(201).json({
      success: true,
      message: "Slot locked. Complete online payment to confirm.",
      item: serializeBooking({ ...doc, _id: result.insertedId, receiptCode }),
    });
  } catch (error) {
    return next(error);
  }
});

// GET /api/bookings/mine — Logged-in user's booking history
router.get("/mine", verifyJWT, async (req, res, next) => {
  try {
    const db = getDB();
    const filter = { userId: new ObjectId(req.user.id) };
    if (
      typeof req.query.status === "string" &&
      ["pending", "paid", "approved", "completed", "cancelled"].includes(req.query.status)
    ) {
      filter.status = req.query.status;
    }

    const docs = await db
      .collection("bookings")
      .find(filter)
      .sort({ createdAt: -1 })
      .toArray();

    return res.json({
      success: true,
      items: docs.map(serializeBooking),
    });
  } catch (error) {
    return next(error);
  }
});

// GET /api/bookings/owner — Bookings for owner's turfs (or all if admin)
router.get("/owner", verifyJWT, verifyOwner, async (req, res, next) => {
  try {
    const db = getDB();
    const filter =
      req.user.role === "admin" ? {} : { ownerId: new ObjectId(req.user.id) };
    if (
      typeof req.query.status === "string" &&
      ["pending", "paid", "approved", "completed", "cancelled"].includes(req.query.status)
    ) {
      filter.status = req.query.status;
    }

    const docs = await db
      .collection("bookings")
      .find(filter)
      .sort({ createdAt: -1 })
      .toArray();

    return res.json({
      success: true,
      items: docs.map(serializeBooking),
    });
  } catch (error) {
    return next(error);
  }
});

// GET /api/bookings/:id — Single booking with strict ownership check
router.get("/:id", verifyJWT, async (req, res, next) => {
  try {
    if (!ObjectId.isValid(req.params.id)) {
      throw new HttpError(400, "Invalid booking ID.");
    }
    const db = getDB();
    const booking = await db
      .collection("bookings")
      .findOne({ _id: new ObjectId(req.params.id) });

    if (!booking) {
      throw new HttpError(404, "Booking not found.");
    }

    const isBooker = String(booking.userId) === req.user.id;
    const isTurfOwner = String(booking.ownerId) === req.user.id;
    const isAdmin = req.user.role === "admin";

    if (!isBooker && !isTurfOwner && !isAdmin) {
      throw new HttpError(403, "You do not have permission to view this booking.");
    }

    const payment = await db
      .collection("payments")
      .findOne({ bookingId: booking._id }, { sort: { createdAt: -1 } });

    return res.json({
      success: true,
      item: serializeBooking(booking),
      payment: payment
        ? {
            id: String(payment._id),
            bookingId: String(payment.bookingId),
            receiptNumber: payment.receiptNumber || booking.receiptCode || makeReceiptCode(booking._id),
            amountBDT: payment.amountBDT,
            currency: payment.currency || "bdt",
            status: payment.status,
            stripeSessionId: payment.stripeSessionId || null,
            paymentIntentId: payment.paymentIntentId || null,
            customerEmail: payment.customerEmail || booking.userEmail,
            verifiedAt: payment.verifiedAt || null,
            createdAt: payment.createdAt,
          }
        : null,
    });
  } catch (error) {
    return next(error);
  }
});

// PATCH /api/bookings/:id — Edit own pending booking
router.patch("/:id", verifyJWT, async (req, res, next) => {
  try {
    if (!ObjectId.isValid(req.params.id)) {
      throw new HttpError(400, "Invalid booking ID.");
    }
    const input = parseOrThrow(updateBookingSchema, req.body);
    if (Object.keys(input).length === 0) {
      throw new HttpError(400, "No fields provided to update.");
    }

    const db = getDB();
    const bookingsCol = db.collection("bookings");
    const booking = await bookingsCol.findOne({ _id: new ObjectId(req.params.id) });
    if (!booking) {
      throw new HttpError(404, "Booking not found.");
    }

    const isBooker = String(booking.userId) === req.user.id;
    const isAdmin = req.user.role === "admin";
    if (!isBooker && !isAdmin) {
      throw new HttpError(403, "You can only edit your own bookings.");
    }

    if (booking.status !== "pending" && !isAdmin) {
      throw new HttpError(400, "Only pending bookings can be edited.");
    }

    const updates = { updatedAt: new Date() };
    if (input.teamName !== undefined) updates.teamName = input.teamName;
    if (input.notes !== undefined) updates.notes = input.notes;

    if (input.date !== undefined || input.timeSlot !== undefined) {
      const nextDate = input.date || booking.date;
      const nextSlot = input.timeSlot || booking.timeSlot;
      if (nextDate < todayISO()) {
        throw new HttpError(400, "Cannot reschedule to a past date.");
      }

      const turf = await db.collection("turfs").findOne({ _id: booking.turfId });
      if (turf && Array.isArray(turf.slots) && !turf.slots.includes(nextSlot)) {
        throw new HttpError(400, "Selected time slot is not offered by this turf.");
      }

      updates.date = nextDate;
      updates.timeSlot = nextSlot;
    }

    await bookingsCol.updateOne({ _id: booking._id }, { $set: updates });
    const updated = await bookingsCol.findOne({ _id: booking._id });

    return res.json({
      success: true,
      message: "Booking updated.",
      item: serializeBooking(updated),
    });
  } catch (error) {
    return next(error);
  }
});

// PATCH /api/bookings/:id/status — Role-enforced status workflow
router.patch("/:id/status", verifyJWT, async (req, res, next) => {
  try {
    if (!ObjectId.isValid(req.params.id)) {
      throw new HttpError(400, "Invalid booking ID.");
    }
    const { status: nextStatus } = parseOrThrow(bookingStatusSchema, req.body);

    const db = getDB();
    const bookingsCol = db.collection("bookings");
    const booking = await bookingsCol.findOne({ _id: new ObjectId(req.params.id) });
    if (!booking) {
      throw new HttpError(404, "Booking not found.");
    }

    const isBooker = String(booking.userId) === req.user.id;
    const isTurfOwner = String(booking.ownerId) === req.user.id;
    const isAdmin = req.user.role === "admin";

    if (!isBooker && !isTurfOwner && !isAdmin) {
      throw new HttpError(403, "You do not have permission to change this booking.");
    }

    const current = booking.status;
    if (current === "completed" || current === "cancelled") {
      throw new HttpError(400, `Cannot change a booking that is already ${current}.`);
    }

    const now = new Date();
    const updates = { status: nextStatus, updatedAt: now };

    if (nextStatus === "approved") {
      if (!isTurfOwner && !isAdmin) {
        throw new HttpError(403, "Only the turf owner or admin can approve a booking.");
      }
      if (current !== "paid") {
        throw new HttpError(
          400,
          "Booking must be paid and server-verified before approval."
        );
      }
      updates.approvedAt = now;
    } else if (nextStatus === "completed") {
      if (!isTurfOwner && !isAdmin) {
        throw new HttpError(403, "Only the turf owner or admin can complete a booking.");
      }
      if (current !== "approved") {
        throw new HttpError(400, "Only approved bookings can be marked completed.");
      }
      updates.completedAt = now;
    } else if (nextStatus === "cancelled") {
      if (!isTurfOwner && !isAdmin && !isBooker) {
        throw new HttpError(403, "Not allowed to cancel this booking.");
      }
      if (isBooker && !isTurfOwner && !isAdmin && current === "approved") {
        throw new HttpError(
          400,
          "Approved bookings can only be cancelled by the turf owner or admin."
        );
      }
      updates.cancelledAt = now;
    }

    await bookingsCol.updateOne({ _id: booking._id }, { $set: updates });
    const updated = await bookingsCol.findOne({ _id: booking._id });

    return res.json({
      success: true,
      message: `Booking marked as ${nextStatus}.`,
      item: serializeBooking(updated),
    });
  } catch (error) {
    return next(error);
  }
});

// DELETE /api/bookings/:id — Ownership check; preserves paid audit history
router.delete("/:id", verifyJWT, async (req, res, next) => {
  try {
    if (!ObjectId.isValid(req.params.id)) {
      throw new HttpError(400, "Invalid booking ID.");
    }
    const db = getDB();
    const bookingsCol = db.collection("bookings");
    const booking = await bookingsCol.findOne({ _id: new ObjectId(req.params.id) });
    if (!booking) {
      throw new HttpError(404, "Booking not found.");
    }

    const isBooker = String(booking.userId) === req.user.id;
    const isAdmin = req.user.role === "admin";
    if (!isBooker && !isAdmin) {
      throw new HttpError(403, "You can only delete your own bookings.");
    }

    if (["paid", "approved", "completed"].includes(booking.status)) {
      throw new HttpError(
        409,
        "Paid bookings cannot be deleted. Cancel the booking instead to keep payment records."
      );
    }

    await bookingsCol.deleteOne({ _id: booking._id });
    return res.json({
      success: true,
      message: "Booking removed.",
    });
  } catch (error) {
    return next(error);
  }
});

module.exports = { router, serializeBooking, makeReceiptCode };
