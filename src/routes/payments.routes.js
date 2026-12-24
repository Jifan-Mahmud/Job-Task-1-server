const express = require("express");
const { ObjectId } = require("mongodb");
const { getDB } = require("../config/db");
const { env } = require("../config/env");
const { verifyJWT } = require("../middleware/auth");
const { getStripe } = require("../utils/stripe");
const { createCheckoutSchema, parseOrThrow } = require("../utils/validators");
const { HttpError } = require("../utils/httpError");
const { serializeBooking, makeReceiptCode } = require("./bookings.routes");

const router = express.Router();

function resolveFrontendOrigin(req) {
  const headerOrigin = typeof req.headers.origin === "string"
    ? req.headers.origin.replace(/\/+$/, "")
    : "";
  if (headerOrigin && env.clientOrigins.includes(headerOrigin)) {
    return headerOrigin;
  }
  return env.clientOrigins[0] || "http://localhost:3000";
}

// POST /api/payments/create-checkout-session
router.post("/create-checkout-session", verifyJWT, async (req, res, next) => {
  try {
    const { bookingId } = parseOrThrow(createCheckoutSchema, req.body);
    if (!ObjectId.isValid(bookingId)) {
      throw new HttpError(400, "Invalid booking ID.");
    }

    const db = getDB();
    const bookingsCol = db.collection("bookings");
    const paymentsCol = db.collection("payments");

    const booking = await bookingsCol.findOne({ _id: new ObjectId(bookingId) });
    if (!booking) {
      throw new HttpError(404, "Booking not found.");
    }

    if (String(booking.userId) !== req.user.id && req.user.role !== "admin") {
      throw new HttpError(403, "You can only pay for your own booking.");
    }

    if (booking.status === "cancelled") {
      throw new HttpError(400, "This booking has been cancelled.");
    }

    if (booking.paymentStatus === "paid") {
      throw new HttpError(409, "This booking has already been paid.");
    }

    const stripe = getStripe();
    const origin = resolveFrontendOrigin(req);

    // Amount comes strictly from MongoDB booking record (never client input)
    const unitAmount = Math.round(Number(booking.amountBDT) * 100);
    const receiptNumber = booking.receiptCode || makeReceiptCode(booking._id);

    const session = await stripe.checkout.sessions.create({
      mode: "payment",
      payment_method_types: ["card"],
      customer_email: req.user.email,
      line_items: [
        {
          price_data: {
            currency: "bdt",
            unit_amount: unitAmount,
            product_data: {
              name: `${booking.turfName} (${booking.sport})`,
              description: `${booking.date} · ${booking.timeSlot.replace("-", "–")} · Team: ${booking.teamName}`,
            },
          },
          quantity: 1,
        },
      ],
      metadata: {
        bookingId: String(booking._id),
        userId: String(booking.userId),
        receiptNumber,
      },
      success_url: `${origin}/checkout/success?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${origin}/checkout/cancel?booking_id=${encodeURIComponent(String(booking._id))}`,
    });

    const now = new Date();
    await bookingsCol.updateOne(
      { _id: booking._id },
      {
        $set: {
          stripeSessionId: session.id,
          updatedAt: now,
        },
      }
    );

    await paymentsCol.updateOne(
      { stripeSessionId: session.id },
      {
        $setOnInsert: {
          bookingId: booking._id,
          userId: booking.userId,
          userName: booking.userName,
          userEmail: booking.userEmail,
          ownerId: booking.ownerId,
          turfId: booking.turfId,
          turfName: booking.turfName,
          receiptNumber,
          amountBDT: Number(booking.amountBDT),
          currency: "bdt",
          provider: "stripe",
          stripeSessionId: session.id,
          paymentIntentId: null,
          status: "pending",
          customerEmail: req.user.email,
          verifiedAt: null,
          createdAt: now,
        },
        $set: { updatedAt: now },
      },
      { upsert: true }
    );

    return res.json({
      success: true,
      checkoutUrl: session.url,
      sessionId: session.id,
    });
  } catch (error) {
    return next(error);
  }
});

// GET /api/payments/verify?session_id=... — Server-side Stripe verification before confirming Paid
router.get("/verify", verifyJWT, async (req, res, next) => {
  try {
    const sessionId =
      typeof req.query.session_id === "string" ? req.query.session_id.trim() : "";
    if (!sessionId) {
      throw new HttpError(400, "Missing Stripe session_id.");
    }

    const stripe = getStripe();
    const session = await stripe.checkout.sessions.retrieve(sessionId, {
      expand: ["payment_intent"],
    });

    const bookingId = session.metadata?.bookingId;
    if (!bookingId || !ObjectId.isValid(bookingId)) {
      throw new HttpError(400, "Stripe session is missing booking metadata.");
    }

    const db = getDB();
    const bookingsCol = db.collection("bookings");
    const paymentsCol = db.collection("payments");

    const booking = await bookingsCol.findOne({ _id: new ObjectId(bookingId) });
    if (!booking) {
      throw new HttpError(404, "Booking referenced by this payment was not found.");
    }

    const isBooker = String(booking.userId) === req.user.id;
    const isAdmin = req.user.role === "admin";
    if (!isBooker && !isAdmin) {
      throw new HttpError(403, "You are not authorized to verify this payment.");
    }

    if (session.payment_status !== "paid") {
      return res.status(402).json({
        success: false,
        message: "Payment has not completed on Stripe yet.",
        paymentStatus: session.payment_status,
      });
    }

    // Tamper check: ensure Stripe captured the exact server-side amount
    const expectedAmount = Math.round(Number(booking.amountBDT) * 100);
    if (session.amount_total !== expectedAmount) {
      throw new HttpError(400, "Payment amount does not match the booking total.");
    }

    const paymentIntentId =
      typeof session.payment_intent === "string"
        ? session.payment_intent
        : session.payment_intent?.id || null;
    const customerEmail = session.customer_details?.email || booking.userEmail;
    const receiptNumber = booking.receiptCode || makeReceiptCode(booking._id);
    const now = new Date();

    const nextStatus =
      booking.status === "pending" ? "paid" : booking.status;

    await bookingsCol.updateOne(
      { _id: booking._id },
      {
        $set: {
          status: nextStatus,
          paymentStatus: "paid",
          stripeSessionId: session.id,
          paymentIntentId,
          paidAt: booking.paidAt || now,
          updatedAt: now,
        },
      }
    );

    await paymentsCol.updateOne(
      { stripeSessionId: session.id },
      {
        $setOnInsert: {
          bookingId: booking._id,
          userId: booking.userId,
          userName: booking.userName,
          userEmail: booking.userEmail,
          ownerId: booking.ownerId,
          turfId: booking.turfId,
          turfName: booking.turfName,
          receiptNumber,
          amountBDT: Number(booking.amountBDT),
          currency: session.currency || "bdt",
          provider: "stripe",
          stripeSessionId: session.id,
          createdAt: now,
        },
        $set: {
          status: "paid",
          paymentIntentId,
          customerEmail,
          verifiedAt: now,
          updatedAt: now,
        },
      },
      { upsert: true }
    );

    const [updatedBooking, updatedPayment] = await Promise.all([
      bookingsCol.findOne({ _id: booking._id }),
      paymentsCol.findOne({ stripeSessionId: session.id }),
    ]);

    return res.json({
      success: true,
      message: "Payment verified and booking confirmed.",
      booking: serializeBooking(updatedBooking),
      payment: updatedPayment
        ? {
            id: String(updatedPayment._id),
            bookingId: String(updatedPayment.bookingId),
            receiptNumber: updatedPayment.receiptNumber,
            amountBDT: updatedPayment.amountBDT,
            currency: updatedPayment.currency,
            status: updatedPayment.status,
            stripeSessionId: updatedPayment.stripeSessionId,
            paymentIntentId: updatedPayment.paymentIntentId,
            customerEmail: updatedPayment.customerEmail,
            verifiedAt: updatedPayment.verifiedAt,
          }
        : null,
    });
  } catch (error) {
    return next(error);
  }
});

module.exports = router;
