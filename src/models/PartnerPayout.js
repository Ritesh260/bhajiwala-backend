const mongoose = require("mongoose");

const partnerPayoutSchema = new mongoose.Schema({
  deliveryPartner: { type: mongoose.Schema.Types.ObjectId, ref: "DeliveryPartner", required: true, index: true },
  amount: { type: Number, required: true, min: 1 },
  status: { type: String, enum: ["Requested", "Approved", "Processing", "Paid", "Rejected", "Failed"], default: "Requested", index: true },
  requestedAt: { type: Date, default: Date.now },
  reviewedAt: { type: Date, default: null },
  paidAt: { type: Date, default: null },
  reason: { type: String, default: "" },
  adminNotes: { type: String, default: "" },
  utr: { type: String, default: "" },
  bankSnapshot: { accountHolder: String, bankName: String, maskedAccountNumber: String, ifscCode: String, verificationStatus: String },
  earningIds: [{ type: mongoose.Schema.Types.ObjectId, ref: "PartnerEarning" }],
  allocations: [{ earning: { type: mongoose.Schema.Types.ObjectId, ref: "PartnerEarning", required: true }, amount: { type: Number, required: true, min: 0.01 } }],
  processedBy: { type: mongoose.Schema.Types.ObjectId, ref: "Admin", default: null },
}, { timestamps: true });

partnerPayoutSchema.index({ deliveryPartner: 1, createdAt: -1 });
module.exports = mongoose.model("PartnerPayout", partnerPayoutSchema);
