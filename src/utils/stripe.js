const Stripe = require("stripe");
const { env } = require("../config/env");
const { HttpError } = require("./httpError");

let stripeInstance = null;

function getStripe() {
  if (!env.stripeSecretKey) {
    throw new HttpError(
      503,
      "Stripe is not configured on the server yet. Move STRIPE_SECRET_KEY to server-side/.env and restart the server."
    );
  }
  if (!stripeInstance) {
    stripeInstance = new Stripe(env.stripeSecretKey);
  }
  return stripeInstance;
}

module.exports = { getStripe };
