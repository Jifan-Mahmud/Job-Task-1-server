function notFoundHandler(req, res) {
  res.status(404).json({
    success: false,
    message: `Route not found: ${req.method} ${req.originalUrl}`,
  });
}

function errorHandler(err, req, res, _next) {
  // MongoDB duplicate key error (e.g., email already exists or double booking race condition)
  if (err && err.code === 11000) {
    const keyPattern = err.keyPattern || {};
    if (keyPattern.turfId || keyPattern.timeSlot) {
      return res.status(409).json({
        success: false,
        message: "This slot has already been booked. Please choose another time.",
      });
    }
    if (keyPattern.email) {
      return res.status(409).json({
        success: false,
        message: "An account with this email already exists.",
      });
    }
    return res.status(409).json({
      success: false,
      message: "A record with the same unique value already exists.",
    });
  }

  // Invalid MongoDB ObjectId string
  if (err && err.name === "BSONError") {
    return res.status(400).json({
      success: false,
      message: "Invalid resource identifier.",
    });
  }

  const statusCode = err.statusCode || 500;
  const message =
    statusCode >= 500 && statusCode !== 503
      ? "Something went wrong on the server."
      : err.message;

  if (statusCode >= 500 && statusCode !== 503) {
    console.error("[Server Error]", err);
  }

  return res.status(statusCode).json({
    success: false,
    message,
    ...(err.details ? { details: err.details } : {}),
  });
}

module.exports = { notFoundHandler, errorHandler };
