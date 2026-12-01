
const express = require("express");
const router = express.Router();

const protectUser = require("../middleware/authUserMiddleware");
const protectAdmin = require("../middleware/authMiddleware");

const {
  placeOrder,
  getMyOrders,
  getMyOrderById,
  cancelMyOrder,
  getAllOrders,
  getAdminOrderById,
  updateOrderStatus,
  updatePaymentStatus,
} = require("../controllers/orderController");

// Live tracking controller
const {
  assignDeliveryPartner,
  getCustomerOrderTracking,
} = require("../controllers/deliveryTrackingController");

// ==========================================
// ADMIN ROUTES
// ==========================================

router.get("/admin/all", protectAdmin, getAllOrders);

router.get(
  "/admin/:id",
  protectAdmin,
  getAdminOrderById
);

router.patch(
  "/admin/:id/status",
  protectAdmin,
  updateOrderStatus
);

router.patch(
  "/admin/:id/payment",
  protectAdmin,
  updatePaymentStatus
);

// Assign delivery partner to an order
router.patch(
  "/admin/:id/assign-partner",
  protectAdmin,
  assignDeliveryPartner
);

// ==========================================
// CUSTOMER ROUTES
// ==========================================

router.use(protectUser);

router.post("/place", placeOrder);

router.get("/my", getMyOrders);

// Customer live tracking
router.get(
  "/:id/tracking",
  getCustomerOrderTracking
);

router.get("/:id", getMyOrderById);

router.post("/:id/cancel", cancelMyOrder);

module.exports = router;
