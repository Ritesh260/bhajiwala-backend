const Gallery = require("../models/Gallery");
const cloudinary = require("../config/cloudinary");

const uploadImage = (file) =>
  new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
      { folder: "bhajiwala/gallery", resource_type: "image" },
      (error, result) => (error ? reject(error) : resolve(result))
    );
    stream.end(file.buffer);
  });

const removeImage = async (publicId) => {
  if (!publicId) return;
  try {
    await cloudinary.uploader.destroy(publicId, { resource_type: "image" });
  } catch (error) {
    console.error("Gallery image cleanup failed:", error.message);
  }
};

const getGallery = async (req, res) => {
  try {
    const gallery = await Gallery.find({ status: "Active" }).sort({ order: 1, createdAt: -1 });
    res.json({ success: true, count: gallery.length, gallery });
  } catch (error) {
    res.status(500).json({ success: false, message: "Failed to fetch gallery" });
  }
};

const getAdminGallery = async (req, res) => {
  try {
    const gallery = await Gallery.find().sort({ order: 1, createdAt: -1 });
    res.json({ success: true, count: gallery.length, gallery });
  } catch (error) {
    res.status(500).json({ success: false, message: "Failed to fetch gallery" });
  }
};

const getGalleryItem = async (req, res) => {
  try {
    const item = await Gallery.findById(req.params.id);
    if (!item) return res.status(404).json({ success: false, message: "Gallery item not found" });
    res.json({ success: true, item });
  } catch (error) {
    res.status(400).json({ success: false, message: "Invalid gallery item ID" });
  }
};

const createGalleryItem = async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ success: false, message: "An image is required" });
    }
    const uploaded = await uploadImage(req.file);
    const item = await Gallery.create({
      title: req.body.title || "",
      caption: req.body.caption || "",
      alt: req.body.alt || req.body.title || "",
      status: req.body.status || "Active",
      order: Number(req.body.order) || 0,
      image: uploaded.secure_url,
      imagePublicId: uploaded.public_id,
    });
    res.status(201).json({ success: true, message: "Gallery item created", item });
  } catch (error) {
    console.error("Create Gallery Item Error:", error);
    res.status(500).json({ success: false, message: "Failed to create gallery item" });
  }
};

const updateGalleryItem = async (req, res) => {
  try {
    const item = await Gallery.findById(req.params.id);
    if (!item) return res.status(404).json({ success: false, message: "Gallery item not found" });

    for (const field of ["title", "caption", "alt", "status"]) {
      if (req.body[field] !== undefined) item[field] = req.body[field];
    }
    if (req.body.order !== undefined) item.order = Number(req.body.order) || 0;

    let previousImageId = "";
    if (req.file) {
      const uploaded = await uploadImage(req.file);
      previousImageId = item.imagePublicId;
      item.image = uploaded.secure_url;
      item.imagePublicId = uploaded.public_id;
    }

    await item.save();
    if (previousImageId) await removeImage(previousImageId);
    res.json({ success: true, message: "Gallery item updated", item });
  } catch (error) {
    console.error("Update Gallery Item Error:", error);
    res.status(500).json({ success: false, message: "Failed to update gallery item" });
  }
};

const deleteGalleryItem = async (req, res) => {
  try {
    const item = await Gallery.findById(req.params.id);
    if (!item) return res.status(404).json({ success: false, message: "Gallery item not found" });
    await item.deleteOne();
    await removeImage(item.imagePublicId);
    res.json({ success: true, message: "Gallery item deleted" });
  } catch (error) {
    console.error("Delete Gallery Item Error:", error);
    res.status(500).json({ success: false, message: "Failed to delete gallery item" });
  }
};

module.exports = {
  getGallery,
  getAdminGallery,
  getGalleryItem,
  createGalleryItem,
  updateGalleryItem,
  deleteGalleryItem,
};