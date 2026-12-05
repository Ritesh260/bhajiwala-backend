const express = require("express");
const upload = require("../middleware/uploadMiddleware");
const protectAdmin = require("../middleware/authMiddleware");
const {
  getGallery,
  getAdminGallery,
  getGalleryItem,
  createGalleryItem,
  updateGalleryItem,
  deleteGalleryItem,
} = require("../controllers/galleryController");

const router = express.Router();

router.get("/", getGallery);
router.get("/admin/all", protectAdmin, getAdminGallery);
router.get("/:id", protectAdmin, getGalleryItem);
router.post("/", protectAdmin, upload.single("image"), createGalleryItem);
router.put("/:id", protectAdmin, upload.single("image"), updateGalleryItem);
router.delete("/:id", protectAdmin, deleteGalleryItem);

module.exports = router;