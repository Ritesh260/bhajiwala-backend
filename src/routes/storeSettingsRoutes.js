const express = require("express");
const protectAdmin = require("../middleware/authMiddleware");
const upload = require("../middleware/uploadMiddleware");
const {
  getPublicStoreSettings,
  getAdminStoreSettings,
  updateStoreSettings,
} = require("../controllers/storeSettingsController");

const router = express.Router();

router.get("/", getPublicStoreSettings);
router.get("/admin", protectAdmin, getAdminStoreSettings);
router.put("/", protectAdmin, upload.single("logo"), updateStoreSettings);

module.exports = router;