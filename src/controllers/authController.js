const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const Admin = require("../models/Admin");
const cloudinary = require("../config/cloudinary");

// ==========================================
// CREATE ADMIN
// ==========================================

const createAdmin = async (req, res) => {
  try {
    const { name, email, password, phone } = req.body;

    // Check required fields
    if (!name || !email || !password) {
      return res.status(400).json({
        success: false,
        message: "Name, email and password are required",
      });
    }

    // Check if admin already exists
    const existingAdmin = await Admin.findOne({
      email: email.toLowerCase(),
    });

    if (existingAdmin) {
      return res.status(409).json({
        success: false,
        message: "Admin already exists",
      });
    }

    // Hash password
    const hashedPassword = await bcrypt.hash(password, 12);

    // Create admin
    const admin = await Admin.create({
      name,
      email: email.toLowerCase(),
      password: hashedPassword,
      phone,
    });

    res.status(201).json({
      success: true,
      message: "Admin created successfully",
      admin: {
        id: admin._id,
        name: admin.name,
        email: admin.email,
        phone: admin.phone,
        role: admin.role,
      },
    });
  } catch (error) {
    console.error("Create Admin Error:", error.message);

    res.status(500).json({
      success: false,
      message: "Server error",
    });
  }
};

// ==========================================
// ADMIN LOGIN
// ==========================================

const loginAdmin = async (req, res) => {
  try {
    const { email, password } = req.body;

    // Check required fields
    if (!email || !password) {
      return res.status(400).json({
        success: false,
        message: "Email and password are required",
      });
    }

    // Find admin
    const admin = await Admin.findOne({
      email: email.toLowerCase(),
    });

    if (!admin) {
      return res.status(401).json({
        success: false,
        message: "Invalid email or password",
      });
    }

    // Compare password
    const isPasswordValid = await bcrypt.compare(
      password,
      admin.password
    );

    if (!isPasswordValid) {
      return res.status(401).json({
        success: false,
        message: "Invalid email or password",
      });
    }

    // Generate JWT
    const token = jwt.sign(
      {
        id: admin._id,
        role: admin.role,
      },
      process.env.JWT_SECRET,
      {
        expiresIn: "1d",
      }
    );

    // Send response
    res.status(200).json({
      success: true,
      message: "Login successful",
      token,
      admin: {
        id: admin._id,
        name: admin.name,
        email: admin.email,
        phone: admin.phone,
        profileImage: admin.profileImage,
        role: admin.role,
      },
    });
  } catch (error) {
    console.error("Login Error:", error.message);

    res.status(500).json({
      success: false,
      message: "Server error",
    });
  }
};
const updateMe = async (req, res) => {
  try {
    const admin = req.admin;
    const { name, email, phone } = req.body;

    if (name !== undefined) {
      if (!String(name).trim()) {
        return res.status(400).json({ success: false, message: "Name is required" });
      }
      admin.name = String(name).trim();
    }
    if (email !== undefined) {
      const normalizedEmail = String(email).trim().toLowerCase();
      const duplicate = await Admin.findOne({ email: normalizedEmail, _id: { $ne: admin._id } });
      if (duplicate) {
        return res.status(409).json({ success: false, message: "Email is already in use" });
      }
      admin.email = normalizedEmail;
    }
    if (phone !== undefined) admin.phone = String(phone).trim();

    let oldProfileImagePublicId = "";
    if (req.body.removeProfileImage === "true") {
      oldProfileImagePublicId = admin.profileImagePublicId;
      admin.profileImage = "";
      admin.profileImagePublicId = "";
    }
    if (req.file) {
      const uploaded = await new Promise((resolve, reject) => {
        const stream = cloudinary.uploader.upload_stream(
          { folder: "bhajiwala/admin-profiles", resource_type: "image" },
          (error, result) => error ? reject(error) : resolve(result)
        );
        stream.end(req.file.buffer);
      });
      if (!oldProfileImagePublicId) oldProfileImagePublicId = admin.profileImagePublicId;
      admin.profileImage = uploaded.secure_url;
      admin.profileImagePublicId = uploaded.public_id;
    }

    await admin.save();
    if (oldProfileImagePublicId) {
      cloudinary.uploader.destroy(oldProfileImagePublicId, { resource_type: "image" }).catch((cleanupError) => {
        console.error("Profile image cleanup failed:", cleanupError.message);
      });
    }

    return res.json({
      success: true,
      message: "Profile updated",
      admin: {
        id: admin._id,
        name: admin.name,
        email: admin.email,
        phone: admin.phone,
        profileImage: admin.profileImage,
        role: admin.role,
      },
    });
  } catch (error) {
    console.error("Update Admin Profile Error:", error);
    return res.status(500).json({ success: false, message: "Failed to update profile" });
  }
};
const changePassword = async (req, res) => {
  try {
    const { currentPassword, newPassword } = req.body;
    if (!currentPassword || !newPassword || String(newPassword).length < 6) {
      return res.status(400).json({
        success: false,
        message: "Current password and a new password of at least 6 characters are required",
      });
    }
    const admin = await Admin.findById(req.admin._id);
    if (!admin) return res.status(404).json({ success: false, message: "Admin account not found" });
    const valid = await bcrypt.compare(currentPassword, admin.password);
    if (!valid) {
      return res.status(400).json({ success: false, message: "Current password is incorrect" });
    }
    admin.password = await bcrypt.hash(newPassword, 12);
    await admin.save();
    return res.json({ success: true, message: "Password updated successfully" });
  } catch (error) {
    console.error("Change Admin Password Error:", error);
    return res.status(500).json({ success: false, message: "Failed to change password" });
  }
};
const getMe = async (req, res) => {
  try {
    res.status(200).json({
      success: true,
      admin: {
        id: req.admin._id,
        name: req.admin.name,
        email: req.admin.email,
        phone: req.admin.phone,
        profileImage: req.admin.profileImage,
        role: req.admin.role,
      },
    });
  } catch (error) {
    console.error("Get Me Error:", error.message);

    res.status(500).json({
      success: false,
      message: "Server error",
    });
  }
};
// ==========================================
// EXPORT
// ==========================================

module.exports = {
  createAdmin,
  loginAdmin,
  getMe,
  updateMe,
  changePassword,
};