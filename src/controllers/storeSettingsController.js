const StoreSettings = require("../models/StoreSettings");
const cloudinary = require("../config/cloudinary");

const findSettings = () =>
  StoreSettings.findOneAndUpdate(
    { key: "default" },
    { $setOnInsert: { key: "default" } },
    { new: true, upsert: true, setDefaultsOnInsert: true }
  );

const getPublicStoreSettings = async (req, res) => {
  try {
    const settings = await findSettings();
    return res.json({
      success: true,
      settings: { storeName: settings.storeName, logo: settings.logo },
    });
  } catch (error) {
    console.error("Get Public Store Settings Error:", error);
    return res.status(500).json({ success: false, message: "Failed to fetch store branding" });
  }
};

const getAdminStoreSettings = async (req, res) => {
  try {
    const settings = await findSettings();
    return res.json({ success: true, settings });
  } catch (error) {
    console.error("Get Admin Store Settings Error:", error);
    return res.status(500).json({ success: false, message: "Failed to fetch store settings" });
  }
};

const updateStoreSettings = async (req, res) => {
  try {
    const settings = await findSettings();
    const scalarFields = [
      "storeName", "ownerName", "supportEmail", "supportPhone", "address",
      "gstNumber", "fssaiNumber", "openingTime", "closingTime", "mapsLink",
      "seoTitle", "seoDescription",
    ];
    if (req.body.lowStockThreshold !== undefined) {
      const threshold = Number(req.body.lowStockThreshold);
      if (!Number.isFinite(threshold) || threshold < 0) {
        return res.status(400).json({ success: false, message: "Low-stock threshold must be a non-negative number" });
      }
      settings.lowStockThreshold = threshold;
    }
    for (const field of scalarFields) {
      if (req.body[field] !== undefined) settings[field] = req.body[field];
    }

    const groupFields = {
      payment: ["cashOnDelivery", "upi", "razorpay", "wallet"],
      notifications: ["newOrder", "deliveryAssigned", "lowStock", "email", "sms"],
      social: ["facebook", "instagram", "whatsapp", "youtube"],
    };
    for (const group of ["payment", "notifications", "social"]) {
      if (req.body[group] === undefined) continue;
      let values = req.body[group];
      if (typeof values === "string") values = JSON.parse(values);
      if (!values || typeof values !== "object" || Array.isArray(values)) {
        return res.status(400).json({ success: false, message: "Invalid " + group + " settings" });
      }
      const groupDocument = settings[group];
      for (const [key, value] of Object.entries(values)) {
        if (groupFields[group].includes(key)) {
          groupDocument[key] = value;
        }
      }
    }

    let oldLogoPublicId = "";
    if (req.body.removeLogo === "true") {
      oldLogoPublicId = settings.logoPublicId;
      settings.logo = "";
      settings.logoPublicId = "";
    }
    if (req.file) {
      const uploaded = await new Promise((resolve, reject) => {
        const stream = cloudinary.uploader.upload_stream(
          { folder: "bhajiwala/store", resource_type: "image" },
          (error, result) => error ? reject(error) : resolve(result)
        );
        stream.end(req.file.buffer);
      });
      if (!oldLogoPublicId) oldLogoPublicId = settings.logoPublicId;
      settings.logo = uploaded.secure_url;
      settings.logoPublicId = uploaded.public_id;
    }

    await settings.save();
    if (oldLogoPublicId) {
      cloudinary.uploader.destroy(oldLogoPublicId, { resource_type: "image" }).catch((error) => {
        console.error("Old store logo cleanup failed:", error.message);
      });
    }
    return res.json({ success: true, message: "Store settings saved", settings });
  } catch (error) {
    console.error("Update Store Settings Error:", error);
    return res.status(500).json({ success: false, message: "Failed to save store settings" });
  }
};

module.exports = { getPublicStoreSettings, getAdminStoreSettings, updateStoreSettings };