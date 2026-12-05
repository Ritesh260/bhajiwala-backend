const DeliverySettings = require("../models/DeliverySettings");

exports.getDeliverySettings = async (req, res) => {
  try {
    const settings = await DeliverySettings.findOneAndUpdate(
      { key: "default" },
      { $setOnInsert: { key: "default" } },
      { new: true, upsert: true, setDefaultsOnInsert: true }
    );
    return res.json({ success: true, settings });
  } catch (error) {
    console.error("Get Delivery Settings Error:", error);
    return res.status(500).json({ success: false, message: "Failed to fetch delivery settings" });
  }
};

exports.updateDeliverySettings = async (req, res) => {
  try {
    const numericFields = [
      "deliveryCharge", "freeDeliveryThreshold", "deliveryRadiusKm", "estimatedDeliveryMinutes",
    ];
    const booleanFields = [
      "isFreeDeliveryEnabled", "cashOnDelivery", "autoAssignDeliveryPartner", "sameDayDelivery",
    ];
    const update = {};
    for (const field of numericFields) {
      if (req.body[field] === undefined) continue;
      const value = Number(req.body[field]);
      if (!Number.isFinite(value) || value < 0) {
        return res.status(400).json({ success: false, message: "Invalid " + field });
      }
      update[field] = value;
    }
    for (const field of booleanFields) {
      if (req.body[field] === undefined) continue;
      if (typeof req.body[field] !== "boolean") {
        return res.status(400).json({ success: false, message: field + " must be true or false" });
      }
      update[field] = req.body[field];
    }
    const settings = await DeliverySettings.findOneAndUpdate(
      { key: "default" },
      { $set: update, $setOnInsert: { key: "default" } },
      { new: true, upsert: true, runValidators: true }
    );
    return res.json({ success: true, message: "Delivery settings updated", settings });
  } catch (error) {
    console.error("Update Delivery Settings Error:", error);
    return res.status(500).json({ success: false, message: "Failed to update delivery settings" });
  }
};