const mongoose = require("mongoose");

const gallerySchema = new mongoose.Schema(
  {
    title: { type: String, trim: true, default: "" },
    caption: { type: String, trim: true, default: "" },
    alt: { type: String, trim: true, default: "" },
    image: { type: String, required: true },
    imagePublicId: { type: String, default: "" },
    status: { type: String, enum: ["Active", "Inactive"], default: "Active" },
    order: { type: Number, default: 0 },
  },
  { timestamps: true }
);

module.exports = mongoose.model("Gallery", gallerySchema);