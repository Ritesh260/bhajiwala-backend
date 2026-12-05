const mongoose = require("mongoose");

const partnerEarningSchema = new mongoose.Schema({
  order: { type: mongoose.Schema.Types.ObjectId, ref: "Order", required: true },
  orderNumber: { type: String, required: true },
  deliveryPartner: { type: mongoose.Schema.Types.ObjectId, ref: "DeliveryPartner", required: true },
  baseEarning: { type: Number, required: true, min: 0 },
  distanceKm: { type: Number, default: null, min: 0 },
  distanceMethod: { type: String, default: "unavailable" },
  distanceRate: { type: Number, default: 0, min: 0 },
  distanceBonus: { type: Number, default: 0, min: 0 },
  weightBonus: { type: Number, default: 0, min: 0 },
  peakHourBonus: { type: Number, default: 0, min: 0 },
  incentiveBonus: { type: Number, default: 0, min: 0 },
  grossEarning: { type: Number, required: true, min: 0 },
  adjustment: { type: Number, default: 0 },
  netEarning: { type: Number, required: true },
  reservedAmount: { type: Number, default: 0, min: 0 },
  paidAmount: { type: Number, default: 0, min: 0 },
  calculation: { type: mongoose.Schema.Types.Mixed, default: {} },
  earningDate: { type: Date, required: true },
  earningStatus: { type: String, enum: ["Available", "Reserved", "Paid", "Reversed"], default: "Available", index: true },
}, { timestamps: true });

partnerEarningSchema.index({ order: 1, deliveryPartner: 1 }, { unique: true });
partnerEarningSchema.index({ deliveryPartner: 1, earningDate: -1 });
module.exports = mongoose.model("PartnerEarning", partnerEarningSchema);
