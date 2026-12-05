const mongoose = require("mongoose");

const earningConfigurationSchema = new mongoose.Schema({
  key: { type: String, default: "default", unique: true },
  baseEarning: { type: Number, default: 20, min: 0 },
  includedDistanceKm: { type: Number, default: 2, min: 0 },
  extraPerKm: { type: Number, default: 5, min: 0 },
  weightBonusSlabs: [{ minKg: { type: Number, min: 0 }, bonus: { type: Number, min: 0 } }],
  peakHours: [{ start: String, end: String, bonus: { type: Number, min: 0 } }],
  dailyTargets: [{ deliveries: { type: Number, min: 1 }, bonus: { type: Number, min: 0 } }],
  weeklyTargets: [{ deliveries: { type: Number, min: 1 }, bonus: { type: Number, min: 0 } }],
  joiningBonus: { type: Number, default: 0, min: 0 },
  referralBonus: { type: Number, default: 0, min: 0 },
  minimumPayout: { type: Number, default: 500, min: 0 },
  maximumPayout: { type: Number, default: 0, min: 0 },
  payoutSchedule: { type: String, default: "manual" },
  timezone: { type: String, default: "Asia/Kolkata" },
}, { timestamps: true });

module.exports = mongoose.model("EarningConfiguration", earningConfigurationSchema);
