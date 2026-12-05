const express = require("express");

const {
  createAdmin,
  loginAdmin,
  getMe,
  updateMe,
  changePassword,
} = require("../controllers/authController");

const protect = require("../middleware/authMiddleware");
const upload = require("../middleware/uploadMiddleware");

const router = express.Router();

router.post("/create-admin", createAdmin);

router.post("/login", loginAdmin);

router.get("/me", protect, getMe);
router.put("/me", protect, upload.single("profileImage"), updateMe);
router.put("/password", protect, changePassword);

module.exports = router;