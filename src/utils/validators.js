const { z } = require("zod");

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
  parseOrThrow,
};
