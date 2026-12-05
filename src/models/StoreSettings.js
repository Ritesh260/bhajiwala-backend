const mongoose = require("mongoose");
const storeSettingsSchema = new mongoose.Schema(
  {
    key: { type: String, default: "default", unique: true },
    storeName: { type: String, default: "BhajiWala", trim: true },
    ownerName: { type: String, default: "", trim: true },
    lowStockThreshold: { type: Number, default: 10, min: 0 },
    supportEmail: { type: String, default: "", trim: true },
    supportPhone: { type: String, default: "", trim: true },
    address: { type: String, default: "", trim: true },
    gstNumber: { type: String, default: "", trim: true },
    fssaiNumber: { type: String, default: "", trim: true },
    openingTime: { type: String, default: "" },
    closingTime: { type: String, default: "" },
    mapsLink: { type: String, default: "" },
    logo: { type: String, default: "" },
    logoPublicId: { type: String, default: "" },
    payment: {
      cashOnDelivery: { type: Boolean, default: true },
      upi: { type: Boolean, default: false },
      razorpay: { type: Boolean, default: false },
      wallet: { type: Boolean, default: false },
    },
    notifications: {
      newOrder: { type: Boolean, default: true },
      deliveryAssigned: { type: Boolean, default: true },
      lowStock: { type: Boolean, default: true },
      email: { type: Boolean, default: true },
      sms: { type: Boolean, default: false },
    },
    seoTitle: { type: String, default: "" },
    seoDescription: { type: String, default: "" },
    social: {
      facebook: { type: String, default: "" },
      instagram: { type: String, default: "" },
      whatsapp: { type: String, default: "" },
      youtube: { type: String, default: "" },
    },
  },
  { timestamps: true }
);
module.exports = mongoose.model("StoreSettings", storeSettingsSchema);