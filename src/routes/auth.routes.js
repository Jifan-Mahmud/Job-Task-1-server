const express = require("express");
const bcrypt = require("bcryptjs");
const { OAuth2Client } = require("google-auth-library");
const { ObjectId } = require("mongodb");
const { getDB } = require("../config/db");
const { env } = require("../config/env");
const {
  signAuthToken,
  AUTH_COOKIE_NAME,
  getAuthCookieOptions,
} = require("../utils/jwt");
const {
  registerSchema,
  loginSchema,
  googleLoginSchema,
  parseOrThrow,
} = require("../utils/validators");
const { verifyJWT, sanitizeUser } = require("../middleware/auth");
const { HttpError } = require("../utils/httpError");

const router = express.Router();
const googleClient = new OAuth2Client();

router.post("/register", async (req, res, next) => {
  try {
    const input = parseOrThrow(registerSchema, req.body);
    const db = getDB();
    const users = db.collection("users");

    const existing = await users.findOne({ email: input.email });
    if (existing) {
      throw new HttpError(409, "An account with this email already exists.");
    }

    const passwordHash = await bcrypt.hash(input.password, 10);
    const now = new Date();
    const doc = {
      name: input.name,
      email: input.email,
      passwordHash,
      phone: input.phone || "",
      avatarUrl: "",
      role: input.role,
      provider: "credentials",
      isBlocked: false,
      createdAt: now,
      updatedAt: now,
    };

    const result = await users.insertOne(doc);
    const createdUser = { ...doc, _id: result.insertedId };
    const token = await signAuthToken(createdUser);

    res.cookie(AUTH_COOKIE_NAME, token, getAuthCookieOptions());
    return res.status(201).json({
      success: true,
      message: "Account created successfully.",
      token,
      user: sanitizeUser(createdUser),
    });
  } catch (error) {
    return next(error);
  }
});

router.post("/login", async (req, res, next) => {
  try {
    const input = parseOrThrow(loginSchema, req.body);
    const db = getDB();
    const users = db.collection("users");

    const user = await users.findOne({ email: input.email });
    if (!user || !user.passwordHash) {
      throw new HttpError(401, "Invalid email or password.");
    }

    const passwordMatches = await bcrypt.compare(input.password, user.passwordHash);
    if (!passwordMatches) {
      throw new HttpError(401, "Invalid email or password.");
    }

    if (user.isBlocked) {
      throw new HttpError(403, "Your account has been suspended by an administrator.");
    }

    const token = await signAuthToken(user);
    res.cookie(AUTH_COOKIE_NAME, token, getAuthCookieOptions());

    return res.json({
      success: true,
      message: "Signed in successfully.",
      token,
      user: sanitizeUser(user),
    });
  } catch (error) {
    return next(error);
  }
});

router.post("/google", async (req, res, next) => {
  try {
    const input = parseOrThrow(googleLoginSchema, req.body);
    if (!env.googleClientId) {
      throw new HttpError(
        503,
        "Google sign-in is not configured yet. Set GOOGLE_CLIENT_ID in server environment."
      );
    }

    const ticket = await googleClient.verifyIdToken({
      idToken: input.credential,
      audience: env.googleClientId,
    });
    const payload = ticket.getPayload();

    if (!payload || !payload.email || !payload.email_verified) {
      throw new HttpError(401, "Could not verify your Google account email.");
    }

    const email = payload.email.toLowerCase().trim();
    const db = getDB();
    const users = db.collection("users");
    const now = new Date();

    let user = await users.findOne({ email });
    if (!user) {
      const doc = {
        name: payload.name || email.split("@")[0],
        email,
        passwordHash: null,
        phone: "",
        avatarUrl: payload.picture || "",
        role: "player",
        provider: "google",
        googleSub: payload.sub,
        isBlocked: false,
        createdAt: now,
        updatedAt: now,
      };
      const result = await users.insertOne(doc);
      user = { ...doc, _id: result.insertedId };
    } else if (user.isBlocked) {
      throw new HttpError(403, "Your account has been suspended by an administrator.");
    } else if (!user.avatarUrl && payload.picture) {
      await users.updateOne(
        { _id: user._id },
        { $set: { avatarUrl: payload.picture, updatedAt: now } }
      );
      user.avatarUrl = payload.picture;
    }

    const token = await signAuthToken(user);
    res.cookie(AUTH_COOKIE_NAME, token, getAuthCookieOptions());

    return res.json({
      success: true,
      message: "Signed in with Google.",
      token,
      user: sanitizeUser(user),
    });
  } catch (error) {
    if (error.statusCode) return next(error);
    return next(new HttpError(401, "Invalid Google sign-in token."));
  }
});

router.post("/logout", (_req, res) => {
  res.clearCookie(AUTH_COOKIE_NAME, {
    ...getAuthCookieOptions(),
    maxAge: 0,
  });
  res.json({
    success: true,
    message: "Signed out successfully.",
  });
});

router.get("/me", verifyJWT, (req, res) => {
  res.json({
    success: true,
    user: req.user,
  });
});

router.patch("/me", verifyJWT, async (req, res, next) => {
  try {
    const name = typeof req.body?.name === "string" ? req.body.name.trim() : "";
    const phone = typeof req.body?.phone === "string" ? req.body.phone.trim() : "";

    if (name.length < 2 || name.length > 80) {
      throw new HttpError(400, "Name must be between 2 and 80 characters.");
    }
    if (phone.length > 24) {
      throw new HttpError(400, "Phone number is too long.");
    }

    const db = getDB();
    await db.collection("users").updateOne(
      { _id: new ObjectId(req.user.id) },
      { $set: { name, phone, updatedAt: new Date() } }
    );

    const updated = await db
      .collection("users")
      .findOne({ _id: new ObjectId(req.user.id) }, { projection: { passwordHash: 0 } });

    return res.json({
      success: true,
      message: "Profile updated.",
      user: sanitizeUser(updated),
    });
  } catch (error) {
    return next(error);
  }
});

module.exports = router;
