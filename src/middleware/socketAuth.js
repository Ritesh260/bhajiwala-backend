
const jwt = require("jsonwebtoken");
const User = require("../models/User");
const DeliveryPartner = require("../models/DeliveryPartner");
const Admin = require("../models/Admin");

const socketAuth = async (socket, next) => {
  try {
    const token = socket.handshake.auth?.token;

    if (!token) {
      return next(new Error("Authentication required"));
    }

    const decoded = jwt.decode(token);

    if (!decoded || !decoded.id) {
      return next(new Error("Invalid token"));
    }

    // DELIVERY PARTNER
    if (decoded.role === "deliveryPartner") {
      const partnerToken = jwt.verify(
        token,
        process.env.JWT_SECRET
      );

      const partner = await DeliveryPartner.findById(
        partnerToken.id
      ).select("_id applicationStatus isActive");

      if (
        !partner ||
        !partner.isActive ||
        partner.applicationStatus !== "approved"
      ) {
        return next(new Error("Delivery partner not authorized"));
      }

      socket.user = {
        id: String(partner._id),
        role: "deliveryPartner",
      };

      socket.join(`partner:${partner._id}`);

      return next();
    }

    if (decoded.role === "admin") {
      const adminToken = jwt.verify(token, process.env.JWT_SECRET);
      const admin = await Admin.findById(adminToken.id).select("_id role");
      if (!admin) return next(new Error("Admin not authorized"));
      socket.user = { id: String(admin._id), role: "admin" };
      socket.join("admin");
      return next();
    }

    // CUSTOMER
    const userToken = jwt.verify(
      token,
      process.env.JWT_USER_SECRET
    );

    const user = await User.findById(
      userToken.id
    ).select("_id role isActive");

    if (!user || !user.isActive) {
      return next(new Error("User not found or inactive"));
    }

    socket.user = {
      id: String(user._id),
      role: "customer",
    };

    return next();

  } catch (error) {
    console.error("Socket Authentication Error:", error.message);
    return next(new Error("Invalid or expired token"));
  }
};

module.exports = socketAuth;
