const { SignJWT, jwtVerify } = require("jose-cjs");
const { env } = require("../config/env");

function getSecretKey() {
  return new TextEncoder().encode(env.jwtSecret);
}

/**
 * Creates a signed HS256 JWT containing only minimal non-sensitive identity claims.
 * Roles are also re-verified from MongoDB inside verifyJWT so role changes or blocks
 * take effect immediately.
 */
async function signAuthToken(user) {
  const secretKey = getSecretKey();
  return new SignJWT({
    role: user.role,
    email: user.email,
  })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(String(user._id))
    .setIssuedAt()
    .setExpirationTime(env.jwtExpiresIn)
    .sign(secretKey);
}

/**
 * Verifies signature, algorithm, and expiration of a JWT issued by this server.
 */
async function verifyAuthToken(token) {
  const secretKey = getSecretKey();
  const { payload } = await jwtVerify(token, secretKey, {
    algorithms: ["HS256"],
  });
  return payload;
}

const AUTH_COOKIE_NAME = "fieldbook_token";

function getAuthCookieOptions() {
  return {
    httpOnly: true,
    secure: env.isProd,
    sameSite: env.isProd ? "none" : "lax",
    path: "/",
    maxAge: 7 * 24 * 60 * 60 * 1000, // 7 days
  };
}

module.exports = {
  signAuthToken,
  verifyAuthToken,
  AUTH_COOKIE_NAME,
  getAuthCookieOptions,
};
