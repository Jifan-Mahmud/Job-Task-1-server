const { ObjectId } = require("mongodb");
const { getDB } = require("../config/db");
const { verifyAuthToken, AUTH_COOKIE_NAME } = require("../utils/jwt");
const { HttpError } = require("../utils/httpError");

function extractToken(req) {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith("Bearer ")) {
    return authHeader.slice(7).trim();
  }
  if (req.cookies && req.cookies[AUTH_COOKIE_NAME]) {
    return req.cookies[AUTH_COOKIE_NAME];
  }
  return null;
}

function sanitizeUser(user) {
  if (!user) return null;
  return {
    id: String(user._id),
    name: user.name,
    email: user.email,
    phone: user.phone || "",
    avatarUrl: user.avatarUrl || "",
    role: user.role,
    provider: user.provider || "credentials",
    isBlocked: Boolean(user.isBlocked),
    createdAt: user.createdAt,
  };
}

async function resolveUserFromToken(token) {
  const payload = await verifyAuthToken(token);
  const userId = payload.sub;
  if (!userId || !ObjectId.isValid(userId)) {
    throw new HttpError(401, "Invalid session token.");
  }

  const db = getDB();
  const user = await db.collection("users").findOne(
    { _id: new ObjectId(userId) },
    { projection: { passwordHash: 0 } }
  );

  if (!user) {
    throw new HttpError(401, "Account not found for this token.");
  }

  if (user.isBlocked) {
    throw new HttpError(403, "Your account has been suspended by an administrator.");
  }

  return user;
}

async function verifyJWT(req, _res, next) {
  try {
    const token = extractToken(req);
    if (!token) {
      throw new HttpError(401, "Authentication required. Please log in.");
    }
    const user = await resolveUserFromToken(token);
    req.user = sanitizeUser(user);
    req.userDoc = user;
    next();
  } catch (error) {
    if (error.statusCode) {
      return next(error);
    }
    return next(new HttpError(401, "Invalid or expired session token."));
  }
}

async function optionalAuth(req, _res, next) {
  try {
    const token = extractToken(req);
    if (!token) {
      return next();
    }
    const user = await resolveUserFromToken(token);
    req.user = sanitizeUser(user);
    req.userDoc = user;
  } catch {
    // Public routes continue without user if token is missing or invalid
  }
  return next();
}

function verifyRole(...allowedRoles) {
  return (req, _res, next) => {
    if (!req.user) {
      return next(new HttpError(401, "Authentication required."));
    }
    if (!allowedRoles.includes(req.user.role)) {
      return next(
        new HttpError(403, "You do not have permission to perform this action.")
      );
    }
    return next();
  };
}

const verifyAdmin = verifyRole("admin");
const verifyOwner = verifyRole("owner", "admin");
const verifyPlayer = verifyRole("player", "owner", "admin");

module.exports = {
  extractToken,
  sanitizeUser,
  verifyJWT,
  optionalAuth,
  verifyRole,
  verifyAdmin,
  verifyOwner,
  verifyPlayer,
};
