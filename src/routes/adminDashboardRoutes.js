const express = require("express");
const protectAdmin = require("../middleware/authMiddleware");
const { getAdminDashboardSummary } = require("../controllers/adminDashboardController");

const router = express.Router();

router.get("/summary", protectAdmin, getAdminDashboardSummary);

module.exports = router;