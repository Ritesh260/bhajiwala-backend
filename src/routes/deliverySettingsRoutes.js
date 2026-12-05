const express = require("express");
const protectAdmin = require("../middleware/authMiddleware");
const {
  getDeliverySettings,
  updateDeliverySettings,
} = require("../controllers/deliverySettingsController");

const router = express.Router();
router.get("/", getDeliverySettings);
router.put("/", protectAdmin, updateDeliverySettings);
module.exports = router;