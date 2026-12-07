const mongoose = require("mongoose");

const authOtpSchema = new mongoose.Schema({
  phone: { type: String, required: true },
  purpose: { type: String, enum: ["login", "registration", "partner-login"], required: true },
  channel: { type: String, enum: ["email"], required: true },
  email: { type: String, required: true, lowercase: true, trim: true },
  otpHash: { type: String, required: true, select: false },
  expiresAt: { type: Date, required: true, expires: 0 },
  lastSentAt: { type: Date, required: true },
  attempts: { type: Number, default: 0 },
  ipHash: { type: String, required: true },
}, { timestamps: true });

authOtpSchema.index({ phone: 1, purpose: 1 }, { unique: true });

module.exports = mongoose.model("AuthOtp", authOtpSchema);
