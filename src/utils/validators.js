const { z } = require("zod");

const SLOT_REGEX = /^\d{2}:\d{2}-\d{2}:\d{2}$/;
const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

const registerSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, "Name must be at least 2 characters")
    .max(80, "Name must be under 80 characters"),
  email: z.string().trim().toLowerCase().email("Please enter a valid email address"),
  password: z
    .string()
    .min(6, "Password must be at least 6 characters")
    .max(100, "Password is too long"),
  phone: z
    .string()
    .trim()
    .max(24, "Phone number is too long")
    .optional()
    .or(z.literal("")),
  // Public registration allows player or owner; admin can only be assigned by another admin
  role: z.enum(["player", "owner"]).optional().default("player"),
});

const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email("Please enter a valid email address"),
  password: z.string().min(1, "Password is required"),
});

const googleLoginSchema = z.object({
  credential: z.string().min(10, "Missing Google credential token"),
});

const createTurfSchema = z.object({
  name: z
    .string()
    .trim()
    .min(3, "Turf name must be at least 3 characters")
    .max(100, "Turf name must be under 100 characters"),
  sport: z.enum(["Football", "Cricket", "Badminton", "Tennis"]),
  format: z
    .string()
    .trim()
    .min(2, "Format is required (e.g. 7v7 Turf)")
    .max(50, "Format must be under 50 characters"),
  city: z
    .string()
    .trim()
    .min(2, "City is required")
    .max(50, "City must be under 50 characters"),
  area: z
    .string()
    .trim()
    .min(2, "Area is required")
    .max(80, "Area must be under 80 characters"),
  address: z
    .string()
    .trim()
    .min(5, "Address must be at least 5 characters")
    .max(200, "Address must be under 200 characters"),
  pricePerHour: z.coerce
    .number()
    .finite()
    .min(200, "Hourly price must be at least 200 BDT")
    .max(50000, "Hourly price cannot exceed 50,000 BDT"),
  surface: z.string().trim().max(100).optional().default("Synthetic turf"),
  lighting: z.string().trim().max(100).optional().default("LED floodlights"),
  imageUrl: z
    .string()
    .trim()
    .max(500)
    .optional()
    .default("")
    .refine(
      (val) => !val || val.startsWith("/") || val.startsWith("https://") || val.startsWith("http://"),
      "Image URL must be a valid relative path or http(s) URL"
    ),
  amenities: z
    .array(z.string().trim().min(1).max(40))
    .max(12)
    .optional()
    .default(["Floodlights", "Drinking water"]),
  description: z
    .string()
    .trim()
    .min(10, "Description must be at least 10 characters")
    .max(800, "Description must be under 800 characters"),
  slots: z
    .array(z.string().trim().regex(SLOT_REGEX, "Slots must use HH:MM-HH:MM format"))
    .min(1, "Add at least one bookable slot")
    .max(24)
    .optional()
    .default([
      "06:00-07:00",
      "07:00-08:00",
      "15:00-16:00",
      "16:00-17:00",
      "17:00-18:00",
      "18:00-19:00",
      "19:00-20:00",
      "20:00-21:00",
      "21:00-22:00",
    ]),
  isActive: z.boolean().optional().default(true),
});

const updateTurfSchema = createTurfSchema.partial();

const dateParamSchema = z
  .string()
  .regex(DATE_REGEX, "Date must be in YYYY-MM-DD format");

const createBookingSchema = z.object({
  turfId: z.string().trim().min(1, "Turf ID is required"),
  date: z.string().regex(DATE_REGEX, "Date must be in YYYY-MM-DD format"),
  timeSlot: z.string().regex(SLOT_REGEX, "Slot must use HH:MM-HH:MM format"),
  teamName: z
    .string()
    .trim()
    .min(2, "Team or booking name must be at least 2 characters")
    .max(80, "Team name must be under 80 characters"),
  notes: z.string().trim().max(300, "Notes must be under 300 characters").optional().default(""),
});

const updateBookingSchema = z.object({
  teamName: z
    .string()
    .trim()
    .min(2, "Team name must be at least 2 characters")
    .max(80, "Team name must be under 80 characters")
    .optional(),
  notes: z.string().trim().max(300, "Notes must be under 300 characters").optional(),
  date: z.string().regex(DATE_REGEX, "Date must be in YYYY-MM-DD format").optional(),
  timeSlot: z.string().regex(SLOT_REGEX, "Slot must use HH:MM-HH:MM format").optional(),
});

const bookingStatusSchema = z.object({
  status: z.enum(["approved", "completed", "cancelled"]),
});

const createCheckoutSchema = z.object({
  bookingId: z.string().trim().min(1, "Booking ID is required"),
});

function parseOrThrow(schema, payload) {
  const result = schema.safeParse(payload);
  if (!result.success) {
    const firstIssue = result.error.issues[0];
    const details = result.error.issues.map((issue) => ({
      field: issue.path.join("."),
      message: issue.message,
    }));
    const err = new Error(firstIssue ? firstIssue.message : "Validation failed");
    err.statusCode = 400;
    err.details = details;
    throw err;
  }
  return result.data;
}

module.exports = {
  registerSchema,
  loginSchema,
  googleLoginSchema,
  createTurfSchema,
  updateTurfSchema,
  dateParamSchema,
  createBookingSchema,
  updateBookingSchema,
  bookingStatusSchema,
  createCheckoutSchema,
  parseOrThrow,
};
