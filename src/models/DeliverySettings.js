const mongoose = require("mongoose");
const deliverySettingsSchema = new mongoose.Schema(
  {
    key: { type: String, default: "default", unique: true, required: true },
    deliveryCharge: { type: Number, default: 30, min: 0 },
    isFreeDeliveryEnabled: { type: Boolean, default: false },
    freeDeliveryThreshold: { type: Number, default: 0, min: 0 },
    deliveryRadiusKm: { type: Number, default: 8, min: 0 },
    estimatedDeliveryMinutes: { type: Number, default: 30, min: 0 },
    cashOnDelivery: { type: Boolean, default: true },
    autoAssignDeliveryPartner: { type: Boolean, default: true },
    sameDayDelivery: { type: Boolean, default: false },
  },
  { timestamps: true }
);
module.exports = mongoose.model("DeliverySettings", deliverySettingsSchema);