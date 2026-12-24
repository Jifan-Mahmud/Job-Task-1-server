const express = require("express");
const { ObjectId } = require("mongodb");
const { getDB } = require("../config/db");
const { verifyJWT, verifyOwner, verifyAdmin } = require("../middleware/auth");
const { serializeBooking } = require("./bookings.routes");

const router = express.Router();

function getLast7DateStrings() {
  const dates = [];
  const today = new Date();
  for (let i = 6; i >= 0; i -= 1) {
    const d = new Date(today);
    d.setDate(today.getDate() - i);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    dates.push({
      date: `${y}-${m}-${day}`,
      label: d.toLocaleDateString("en-US", { weekday: "short" }),
    });
  }
  return dates;
}

function serializeTurfSummary(doc) {
  return {
    id: String(doc._id),
    slug: doc.slug,
    name: doc.name,
    sport: doc.sport,
    format: doc.format,
    city: doc.city,
    area: doc.area,
    pricePerHour: doc.pricePerHour,
    rating: doc.rating ?? 4.7,
    slots: doc.slots || [],
    ownerName: doc.ownerName || "",
    isActive: doc.isActive !== false,
    createdAt: doc.createdAt,
  };
}

async function buildBookingTrend(bookingsCol, baseMatch) {
  const days = getLast7DateStrings();
  const startDate = new Date();
  startDate.setDate(startDate.getDate() - 6);
  startDate.setHours(0, 0, 0, 0);

  const agg = await bookingsCol
    .aggregate([
      {
        $match: {
          ...baseMatch,
          createdAt: { $gte: startDate },
        },
      },
      {
        $group: {
          _id: {
            $dateToString: { format: "%Y-%m-%d", date: "$createdAt" },
          },
          bookings: { $sum: 1 },
          revenueBDT: {
            $sum: {
              $cond: [{ $eq: ["$paymentStatus", "paid"] }, "$amountBDT", 0],
            },
          },
        },
      },
    ])
    .toArray();

  const map = new Map();
  for (const row of agg) {
    map.set(row._id, row);
  }

  return days.map((item) => {
    const row = map.get(item.date);
    return {
      date: item.date,
      label: item.label,
      bookings: row ? row.bookings : 0,
      revenueBDT: row ? row.revenueBDT : 0,
    };
  });
}

// GET /api/dashboard/player
router.get("/player", verifyJWT, async (req, res, next) => {
  try {
    const db = getDB();
    const userId = new ObjectId(req.user.id);
    const bookingsCol = db.collection("bookings");
    const today = getLast7DateStrings()[6].date;

    const [docs, agg] = await Promise.all([
      bookingsCol.find({ userId }).sort({ createdAt: -1 }).limit(50).toArray(),
      bookingsCol
        .aggregate([
          { $match: { userId } },
          {
            $group: {
              _id: null,
              totalBookings: { $sum: 1 },
              upcomingCount: {
                $sum: {
                  $cond: [
                    {
                      $and: [
                        { $gte: ["$date", today] },
                        { $in: ["$status", ["pending", "paid", "approved"]] },
                      ],
                    },
                    1,
                    0,
                  ],
                },
              },
              paidCount: {
                $sum: { $cond: [{ $eq: ["$paymentStatus", "paid"] }, 1, 0] },
              },
              totalSpentBDT: {
                $sum: {
                  $cond: [{ $eq: ["$paymentStatus", "paid"] }, "$amountBDT", 0],
                },
              },
            },
          },
        ])
        .toArray(),
    ]);

    const summary = agg[0] || {
      totalBookings: 0,
      upcomingCount: 0,
      paidCount: 0,
      totalSpentBDT: 0,
    };

    return res.json({
      success: true,
      stats: {
        totalBookings: summary.totalBookings,
        upcomingCount: summary.upcomingCount,
        paidCount: summary.paidCount,
        totalSpentBDT: summary.totalSpentBDT,
      },
      bookings: docs.map(serializeBooking),
    });
  } catch (error) {
    return next(error);
  }
});

// GET /api/dashboard/owner
router.get("/owner", verifyJWT, verifyOwner, async (req, res, next) => {
  try {
    const db = getDB();
    const isAdmin = req.user.role === "admin";
    const ownerMatch = isAdmin ? {} : { ownerId: new ObjectId(req.user.id) };

    const turfsCol = db.collection("turfs");
    const bookingsCol = db.collection("bookings");

    const [turfCount, agg, chartSeries, bookingDocs, turfDocs] = await Promise.all([
      turfsCol.countDocuments(ownerMatch),
      bookingsCol
        .aggregate([
          { $match: ownerMatch },
          {
            $group: {
              _id: null,
              totalBookings: { $sum: 1 },
              activeBookings: {
                $sum: {
                  $cond: [
                    { $in: ["$status", ["pending", "paid", "approved"]] },
                    1,
                    0,
                  ],
                },
              },
              awaitingApproval: {
                $sum: { $cond: [{ $eq: ["$status", "paid"] }, 1, 0] },
              },
              revenueBDT: {
                $sum: {
                  $cond: [{ $eq: ["$paymentStatus", "paid"] }, "$amountBDT", 0],
                },
              },
            },
          },
        ])
        .toArray(),
      buildBookingTrend(bookingsCol, ownerMatch),
      bookingsCol.find(ownerMatch).sort({ createdAt: -1 }).limit(50).toArray(),
      turfsCol.find(ownerMatch).sort({ createdAt: -1 }).toArray(),
    ]);

    const summary = agg[0] || {
      totalBookings: 0,
      activeBookings: 0,
      awaitingApproval: 0,
      revenueBDT: 0,
    };

    return res.json({
      success: true,
      stats: {
        turfCount,
        totalBookings: summary.totalBookings,
        activeBookings: summary.activeBookings,
        awaitingApproval: summary.awaitingApproval,
        revenueBDT: summary.revenueBDT,
      },
      chartSeries,
      bookings: bookingDocs.map(serializeBooking),
      turfs: turfDocs.map(serializeTurfSummary),
    });
  } catch (error) {
    return next(error);
  }
});

// GET /api/dashboard/admin
router.get("/admin", verifyJWT, verifyAdmin, async (_req, res, next) => {
  try {
    const db = getDB();
    const usersCol = db.collection("users");
    const turfsCol = db.collection("turfs");
    const bookingsCol = db.collection("bookings");
    const paymentsCol = db.collection("payments");

    const [
      totalUsers,
      blockedUsers,
      totalTurfs,
      totalBookings,
      revenueAgg,
      sportAgg,
      chartSeries,
      recentPayments,
    ] = await Promise.all([
      usersCol.countDocuments({}),
      usersCol.countDocuments({ isBlocked: true }),
      turfsCol.countDocuments({}),
      bookingsCol.countDocuments({}),
      paymentsCol
        .aggregate([
          {
            $group: {
              _id: "$status",
              count: { $sum: 1 },
              totalBDT: { $sum: "$amountBDT" },
            },
          },
        ])
        .toArray(),
      turfsCol
        .aggregate([
          {
            $group: {
              _id: "$sport",
              count: { $sum: 1 },
            },
          },
          { $sort: { count: -1 } },
        ])
        .toArray(),
      buildBookingTrend(bookingsCol, {}),
      paymentsCol.find({}).sort({ createdAt: -1 }).limit(8).toArray(),
    ]);

    const paidRow = revenueAgg.find((r) => r._id === "paid");

    return res.json({
      success: true,
      stats: {
        totalUsers,
        blockedUsers,
        totalTurfs,
        totalBookings,
        paidPaymentsCount: paidRow ? paidRow.count : 0,
        totalRevenueBDT: paidRow ? paidRow.totalBDT : 0,
      },
      chartSeries,
      sportBreakdown: sportAgg.map((row) => ({
        sport: row._id,
        count: row.count,
      })),
      recentPayments: recentPayments.map((p) => ({
        id: String(p._id),
        bookingId: String(p.bookingId),
        receiptNumber: p.receiptNumber,
        turfName: p.turfName,
        userName: p.userName,
        userEmail: p.userEmail,
        amountBDT: p.amountBDT,
        status: p.status,
        verifiedAt: p.verifiedAt,
        createdAt: p.createdAt,
      })),
    });
  } catch (error) {
    return next(error);
  }
});

module.exports = router;
