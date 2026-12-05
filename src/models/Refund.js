const mongoose = require("mongoose");

const refundSchema = new mongoose.Schema({
  order: { type: mongoose.Schema.Types.ObjectId, ref: "Order", required: true, unique: true },
  orderNumber: { type: String, required: true },
  customer: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  requestedBy: { type: mongoose.Schema.Types.ObjectId, default: null },
  reason: { type: String, required: true, trim: true },
  adminNotes: { type: String, default: "" },
  amount: { type: Number, required: true, min: 0 },
  status: { type: String, enum: ["Requested", "Approved", "Rejected", "Processing", "Refunded", "Failed"], default: "Requested", index: true },
  gatewayReference: { type: String, default: "" },
  history: [{ status: String, note: String, updatedBy: mongoose.Schema.Types.ObjectId, createdAt: { type: Date, default: Date.now } }],
}, { timestamps: true });

refundSchema.index({ customer: 1, createdAt: -1 });
module.exports = mongoose.model("Refund", refundSchema);
