const mongoose = require("mongoose");

const codSettlementSchema = new mongoose.Schema({
  order: { type: mongoose.Schema.Types.ObjectId, ref: "Order", required: true },
  orderNumber: { type: String, required: true },
  deliveryPartner: { type: mongoose.Schema.Types.ObjectId, ref: "DeliveryPartner", required: true, index: true },
  cashCollected: { type: Number, required: true, min: 0 },
  partnerEarning: { type: Number, default: 0, min: 0 },
  amountToRemit: { type: Number, required: true, min: 0 },
  amountRemitted: { type: Number, default: 0, min: 0 },
  status: { type: String, enum: ["Outstanding", "Partially Settled", "Settled", "Disputed"], default: "Outstanding", index: true },
  remittances: [{ amount: Number, method: { type: String, enum: ["Cash", "Bank", "UPI"] }, reference: String, note: String, recordedBy: { type: mongoose.Schema.Types.ObjectId, ref: "Admin" }, recordedAt: { type: Date, default: Date.now } }],
}, { timestamps: true });

codSettlementSchema.index({ order: 1 }, { unique: true });
codSettlementSchema.index({ deliveryPartner: 1, status: 1, createdAt: -1 });
module.exports = mongoose.model("CODSettlement", codSettlementSchema);
