const express = require("express");
const { ObjectId } = require("mongodb");
const { getDB } = require("../config/db");
const { verifyJWT, verifyOwner } = require("../middleware/auth");
const {
  createTurfSchema,
  updateTurfSchema,
  dateParamSchema,
  parseOrThrow,
} = require("../utils/validators");
const { HttpError } = require("../utils/httpError");

const router = express.Router();

const ACTIVE_BOOKING_STATUSES = ["pending", "paid", "approved", "completed"];

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function slugify(name) {
  return name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function todayISO() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function serializeTurf(doc) {
  return {
    id: String(doc._id),
    slug: doc.slug,
    name: doc.name,
    sport: doc.sport,
    format: doc.format,
    city: doc.city,
    area: doc.area,
    address: doc.address,
    pricePerHour: doc.pricePerHour,
    rating: doc.rating ?? 4.7,
    reviewCount: doc.reviewCount ?? 0,
    surface: doc.surface || "Synthetic turf",
    lighting: doc.lighting || "LED floodlights",
    amenities: Array.isArray(doc.amenities) ? doc.amenities : [],
    description: doc.description || "",
    imageUrl: doc.imageUrl || "",
    slots: Array.isArray(doc.slots) ? doc.slots : [],
    ownerId: String(doc.ownerId),
    ownerName: doc.ownerName || "Venue owner",
    isActive: doc.isActive !== false,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

async function findTurfByIdOrSlug(turfsCol, identifier) {
  if (ObjectId.isValid(identifier)) {
    const byId = await turfsCol.findOne({ _id: new ObjectId(identifier) });
    if (byId) return byId;
  }
  return turfsCol.findOne({ slug: identifier });
}

// GET /api/turfs — Server-side search, filter, sort, and pagination
router.get("/", async (req, res, next) => {
  try {
    const db = getDB();
    const turfsCol = db.collection("turfs");

    const search = typeof req.query.search === "string" ? req.query.search.trim() : "";
    const sport = typeof req.query.sport === "string" ? req.query.sport.trim() : "";
    const city = typeof req.query.city === "string" ? req.query.city.trim() : "";
    const sortKey = typeof req.query.sort === "string" ? req.query.sort.trim() : "rating_desc";

    const minPrice = req.query.minPrice ? Number(req.query.minPrice) : null;
    const maxPrice = req.query.maxPrice ? Number(req.query.maxPrice) : null;

    const page = Math.max(1, Number.parseInt(String(req.query.page || "1"), 10) || 1);
    const limit = Math.min(
      24,
      Math.max(1, Number.parseInt(String(req.query.limit || "6"), 10) || 6)
    );

    const filter = { isActive: { $ne: false } };

    if (search) {
      const rx = new RegExp(escapeRegex(search), "i");
      filter.$or = [{ name: rx }, { city: rx }, { area: rx }, { sport: rx }, { format: rx }];
    }

    if (sport && sport !== "all") {
      filter.sport = new RegExp(`^${escapeRegex(sport)}$`, "i");
    }

    if (city && city !== "all") {
      filter.city = new RegExp(`^${escapeRegex(city)}$`, "i");
    }

    if (Number.isFinite(minPrice) && minPrice >= 0) {
      filter.pricePerHour = { ...(filter.pricePerHour || {}), $gte: minPrice };
    }

    if (Number.isFinite(maxPrice) && maxPrice >= 0) {
      filter.pricePerHour = { ...(filter.pricePerHour || {}), $lte: maxPrice };
    }

    const sortMap = {
      price_asc: { pricePerHour: 1, createdAt: -1 },
      price_desc: { pricePerHour: -1, createdAt: -1 },
      rating_desc: { rating: -1, reviewCount: -1 },
      newest: { createdAt: -1 },
    };
    const sort = sortMap[sortKey] || sortMap.rating_desc;

    const [total, docs, cities, sports] = await Promise.all([
      turfsCol.countDocuments(filter),
      turfsCol
        .find(filter)
        .sort(sort)
        .skip((page - 1) * limit)
        .limit(limit)
        .toArray(),
      turfsCol.distinct("city", { isActive: { $ne: false } }),
      turfsCol.distinct("sport", { isActive: { $ne: false } }),
    ]);

    return res.json({
      success: true,
      items: docs.map(serializeTurf),
      pagination: {
        total,
        page,
        limit,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
      filters: {
        cities: cities.sort(),
        sports: sports.sort(),
      },
    });
  } catch (error) {
    return next(error);
  }
});

// GET /api/turfs/mine — Owner (own turfs) or Admin (all turfs)
router.get("/mine", verifyJWT, verifyOwner, async (req, res, next) => {
  try {
    const db = getDB();
    const filter =
      req.user.role === "admin" ? {} : { ownerId: new ObjectId(req.user.id) };
    const docs = await db
      .collection("turfs")
      .find(filter)
      .sort({ createdAt: -1 })
      .toArray();

    return res.json({
      success: true,
      items: docs.map(serializeTurf),
    });
  } catch (error) {
    return next(error);
  }
});

// GET /api/turfs/:id — Details + live slot availability for a date
router.get("/:id", async (req, res, next) => {
  try {
    const db = getDB();
    const turf = await findTurfByIdOrSlug(db.collection("turfs"), req.params.id);
    if (!turf) {
      throw new HttpError(404, "Turf not found.");
    }

    const rawDate = typeof req.query.date === "string" ? req.query.date.trim() : todayISO();
    const date = parseOrThrow(dateParamSchema, rawDate);

    const existingBookings = await db
      .collection("bookings")
      .find(
        {
          turfId: turf._id,
          date,
          status: { $in: ACTIVE_BOOKING_STATUSES },
        },
        { projection: { timeSlot: 1, status: 1 } }
      )
      .toArray();

    const statusBySlot = new Map();
    for (const booking of existingBookings) {
      statusBySlot.set(booking.timeSlot, booking.status);
    }

    const slotStatuses = (turf.slots || []).map((timeSlot) => {
      const bookingStatus = statusBySlot.get(timeSlot);
      return {
        timeSlot,
        available: !bookingStatus,
        bookingStatus: bookingStatus || null,
      };
    });

    return res.json({
      success: true,
      item: serializeTurf(turf),
      date,
      slotStatuses,
    });
  } catch (error) {
    return next(error);
  }
});

// POST /api/turfs — Create a turf (Owner or Admin)
router.post("/", verifyJWT, verifyOwner, async (req, res, next) => {
  try {
    const input = parseOrThrow(createTurfSchema, req.body);
    const db = getDB();
    const turfsCol = db.collection("turfs");

    const baseSlug = slugify(`${input.name}-${input.area}`);
    let slug = baseSlug || `turf-${Date.now()}`;
    const existingSlug = await turfsCol.findOne({ slug });
    if (existingSlug) {
      slug = `${baseSlug}-${Date.now().toString(36).slice(-4)}`;
    }

    const uniqueSlots = [...new Set(input.slots)].sort();
    const now = new Date();
    const doc = {
      slug,
      name: input.name,
      sport: input.sport,
      format: input.format,
      city: input.city,
      area: input.area,
      address: input.address,
      pricePerHour: Math.round(input.pricePerHour),
      rating: 4.8,
      reviewCount: 0,
      surface: input.surface,
      lighting: input.lighting,
      amenities: input.amenities,
      description: input.description,
      imageUrl: input.imageUrl || "",
      slots: uniqueSlots,
      ownerId: new ObjectId(req.user.id),
      ownerName: req.user.name,
      isActive: input.isActive,
      createdAt: now,
      updatedAt: now,
    };

    const result = await turfsCol.insertOne(doc);
    return res.status(201).json({
      success: true,
      message: "Turf created successfully.",
      item: serializeTurf({ ...doc, _id: result.insertedId }),
    });
  } catch (error) {
    return next(error);
  }
});

// PATCH /api/turfs/:id — Update turf with strict ownership check
router.patch("/:id", verifyJWT, verifyOwner, async (req, res, next) => {
  try {
    const input = parseOrThrow(updateTurfSchema, req.body);
    if (Object.keys(input).length === 0) {
      throw new HttpError(400, "No fields provided to update.");
    }

    const db = getDB();
    const turfsCol = db.collection("turfs");
    const turf = await findTurfByIdOrSlug(turfsCol, req.params.id);
    if (!turf) {
      throw new HttpError(404, "Turf not found.");
    }

    const isOwner = String(turf.ownerId) === req.user.id;
    if (!isOwner && req.user.role !== "admin") {
      throw new HttpError(403, "You can only edit your own turfs.");
    }

    const updateFields = { ...input, updatedAt: new Date() };
    if (updateFields.pricePerHour !== undefined) {
      updateFields.pricePerHour = Math.round(updateFields.pricePerHour);
    }
    if (updateFields.slots) {
      updateFields.slots = [...new Set(updateFields.slots)].sort();
    }

    await turfsCol.updateOne({ _id: turf._id }, { $set: updateFields });
    const updated = await turfsCol.findOne({ _id: turf._id });

    return res.json({
      success: true,
      message: "Turf updated successfully.",
      item: serializeTurf(updated),
    });
  } catch (error) {
    return next(error);
  }
});

// DELETE /api/turfs/:id — Delete turf with ownership + active booking check
router.delete("/:id", verifyJWT, verifyOwner, async (req, res, next) => {
  try {
    const db = getDB();
    const turfsCol = db.collection("turfs");
    const turf = await findTurfByIdOrSlug(turfsCol, req.params.id);
    if (!turf) {
      throw new HttpError(404, "Turf not found.");
    }

    const isOwner = String(turf.ownerId) === req.user.id;
    if (!isOwner && req.user.role !== "admin") {
      throw new HttpError(403, "You can only delete your own turfs.");
    }

    const activeBookingCount = await db.collection("bookings").countDocuments({
      turfId: turf._id,
      status: { $in: ["paid", "approved"] },
      date: { $gte: todayISO() },
    });

    if (activeBookingCount > 0) {
      throw new HttpError(
        409,
        "Cannot delete a turf with upcoming paid or approved bookings."
      );
    }

    await turfsCol.deleteOne({ _id: turf._id });
    return res.json({
      success: true,
      message: "Turf deleted successfully.",
    });
  } catch (error) {
    return next(error);
  }
});

module.exports = router;
