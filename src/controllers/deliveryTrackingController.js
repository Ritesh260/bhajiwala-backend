
const mongoose = require("mongoose");

const Order = require("../models/Order");
const DeliveryPartner = require("../models/DeliveryPartner");
const CODSettlement = require("../models/CODSettlement");
const { createPartnerEarning } = require("../utils/partnerFinance");
const Refund = require("../models/Refund");

const FINAL_STATUSES = ["Delivered", "Cancelled"];

const getPartnerId = (req) => req.deliveryPartner?._id;


const emitOrderUpdate = (req, order, eventName) => {
  const io = req.app.get("io");

  if (!io || !order) return;

  const update = {
    orderId: order._id,
    orderNumber: order.orderNumber,
    orderStatus: order.orderStatus,
    assignmentStatus: order.deliveryPartner?.assignmentStatus,
    statusHistory: order.statusHistory,

    // PAYMENT INFORMATION
    paymentMethod: order.paymentMethod,
    paymentStatus: order.paymentStatus,
    paymentDetails: {
      provider: order.paymentDetails?.provider || "",
      transactionId: order.paymentDetails?.transactionId || "",
      amount: order.paymentDetails?.amount || 0,
      currency: order.paymentDetails?.currency || "INR",
      paidAt: order.paymentDetails?.paidAt || null,
    },
    cancellation: order.cancellation,

    deliveredAt: order.deliveredAt,

    deliveryPartner: {
      partnerId: order.deliveryPartner?.partnerId,
      name: order.deliveryPartner?.name,
      phone: order.deliveryPartner?.phone,
      vehicleType: order.deliveryPartner?.vehicleType,
      vehicleNumber: order.deliveryPartner?.vehicleNumber,
      profilePhoto: order.deliveryPartner?.profilePhoto,

      trackingLatitude: order.deliveryPartner?.trackingLatitude,
      trackingLongitude: order.deliveryPartner?.trackingLongitude,

      heading: order.deliveryPartner?.heading,
      speed: order.deliveryPartner?.speed,
      accuracy: order.deliveryPartner?.accuracy,

      locationUpdatedAt: order.deliveryPartner?.locationUpdatedAt,
      estimatedDelivery: order.deliveryPartner?.estimatedDelivery,
    },

    updatedAt: new Date(),
  };

  io.to(`order:${order._id}`).emit(eventName, update);

  console.log(
    `Socket event emitted: ${eventName} | Order: ${order.orderNumber}`
  );
};

const {
  offerNextPartner,
} = require("../utils/deliveryDispatch");

const isValidCoordinate = (latitude, longitude) =>
  typeof latitude === "number" &&
  typeof longitude === "number" &&
  Number.isFinite(latitude) &&
  Number.isFinite(longitude) &&
  latitude >= -90 &&
  latitude <= 90 &&
  longitude >= -180 &&
  longitude <= 180;

// ============================================
// ADMIN: ASSIGN DELIVERY PARTNER
// PATCH /api/user/orders/admin/:id/assign-partner
// ============================================

exports.assignDeliveryPartner = async (req, res) => {
  try {
    const { partnerId } = req.body;
    const { id } = req.params;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid order ID",
      });
    }

    if (!mongoose.Types.ObjectId.isValid(partnerId)) {
      return res.status(400).json({
        success: false,
        message: "Valid partner ID is required",
      });
    }

    const order = await Order.findById(id);

    if (!order) {
      return res.status(404).json({
        success: false,
        message: "Order not found",
      });
    }

    if ([...FINAL_STATUSES, "Picked Up", "Out for Delivery"].includes(order.orderStatus)) {
      return res.status(400).json({
        success: false,
        message: "This order is already closed",
      });
    }

    if (
      order.deliveryPartner?.assignmentStatus === "Accepted" &&
      String(order.deliveryPartner.partnerId) !== String(partnerId)
    ) {
      return res.status(409).json({
        success: false,
        message: "Accepted delivery assignment cannot be replaced directly",
      });
    }

    const partner = await DeliveryPartner.findOneAndUpdate(
      {
        _id: partnerId,
        isActive: true,
        applicationStatus: "approved",
        $or: [
          { activeOrder: null },
          { activeOrder: order._id },
        ],
      },
      {
        $set: {
          activeOrder: order._id,
        },
      },
      {
        new: true,
      }
    );

    if (!partner) {
      return res.status(409).json({
        success: false,
        message: "Partner is unavailable or already has an active order",
      });
    }

    // Release previous partner if reassigned
    const previousPartnerId = order.deliveryPartner?.partnerId;

    if (
      previousPartnerId &&
      String(previousPartnerId) !== String(partner._id)
    ) {
      await DeliveryPartner.updateOne(
        {
          _id: previousPartnerId,
          activeOrder: order._id,
        },
        {
          $set: {
            activeOrder: null,
          },
        }
      );
    }

    order.deliveryPartner = {
      partnerId: partner._id,
      name: partner.fullName,
      phone: partner.mobile,
      vehicleType: partner.vehicleType,
      vehicleNumber: partner.vehicleNumber,
      profilePhoto: partner.documents?.profilePhoto?.url || "",

      trackingLatitude: partner.currentLocation?.latitude ?? null,
      trackingLongitude: partner.currentLocation?.longitude ?? null,
      heading: partner.currentLocation?.heading ?? null,
      speed: partner.currentLocation?.speed ?? null,
      accuracy: partner.currentLocation?.accuracy ?? null,
      locationUpdatedAt: partner.currentLocation?.lastUpdated ?? null,

      estimatedDelivery: null,
      assignmentStatus: "Assigned",
      assignedAt: new Date(),
      acceptedAt: null,
      rejectedAt: null,
      rejectionReason: "",
    };

    await order.save();

    return res.status(200).json({
      success: true,
      message: "Delivery partner assigned successfully",
      order,
    });
  } catch (error) {
    console.error("Assign Delivery Partner Error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to assign delivery partner",
    });
  }
};

// ============================================
// PARTNER: GET ASSIGNED ORDER
// GET /api/delivery-partners/assigned-order
// ============================================

exports.getAssignedOrder = async (req, res) => {
  try {
    const partnerId = getPartnerId(req);

    const order = await Order.findOne({
      "deliveryPartner.partnerId": partnerId,
      "deliveryPartner.assignmentStatus": {
        $in: ["Assigned", "Accepted"],
      },
      orderStatus: {
        $nin: FINAL_STATUSES,
      },
    }).sort({ updatedAt: -1 });

    return res.status(200).json({
      success: true,
      order: order || null,
    });
  } catch (error) {
    console.error("Get Assigned Order Error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to fetch assigned order",
    });
  }
};

// ============================================
// PARTNER: ACCEPT ORDER
// PATCH /api/delivery-partners/orders/:id/accept
// ============================================

exports.acceptAssignedOrder = async (req, res) => {
  try {
    const partnerId = getPartnerId(req);

    const order = await Order.findOneAndUpdate(
      {
        _id: req.params.id,
        "deliveryPartner.partnerId": partnerId,
        "deliveryPartner.assignmentStatus": "Assigned",
        orderStatus: { $nin: FINAL_STATUSES },
      },
      {
        $set: {
          "deliveryPartner.assignmentStatus": "Accepted",
          "deliveryPartner.acceptedAt": new Date(),
        },
      },
      { new: true }
    );

    if (!order) {
      return res.status(404).json({
        success: false,
        message: "Assigned order not found or already responded",
      });
    }

   if (order.orderStatus === "Pending") {
  order.orderStatus = "Confirmed";

  order.statusHistory.push({
    status: "Confirmed",
    note: "Delivery partner accepted the order",
    updatedBy: partnerId,
  });

  await order.save();
}

// Notify customer through Socket.IO
emitOrderUpdate(req, order, "order:accepted");

    return res.status(200).json({
      success: true,
      message: "Order accepted successfully",
      order,
    });
  } catch (error) {
    console.error("Accept Assigned Order Error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to accept order",
    });
  }
};

// ============================================
// PARTNER: REJECT ORDER
// PATCH /api/delivery-partners/orders/:id/reject
// ============================================

exports.rejectAssignedOrder = async (req, res) => {
  try {
    const partnerId = getPartnerId(req);
    const reason = String(req.body.reason || "").trim();

    const order = await Order.findOneAndUpdate(
      {
        _id: req.params.id,
        "deliveryPartner.partnerId": partnerId,
        "deliveryPartner.assignmentStatus": "Assigned",
      },
      {
        $set: {
          "deliveryPartner.assignmentStatus": "Rejected",
          "deliveryPartner.rejectedAt": new Date(),
          "deliveryPartner.rejectionReason": reason,
        },
      },
      { new: true }
    );

    if (!order) {
      return res.status(404).json({
        success: false,
        message: "Assigned order not found or already responded",
      });
    }

    await DeliveryPartner.updateOne(
      {
        _id: partnerId,
        activeOrder: order._id,
      },
      {
        $set: {
          activeOrder: null,
        },
      }
    );

    return res.status(200).json({
      success: true,
      message: "Order rejected. Admin can assign another partner.",
    });
  } catch (error) {
    console.error("Reject Assigned Order Error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to reject order",
    });
  }
};

// ============================================
// PARTNER: UPDATE LIVE GPS LOCATION
// PATCH /api/delivery-partners/location
// ============================================




exports.updatePartnerLocation = async (req, res) => {
  try {
    const partnerId = getPartnerId(req);

    const {
      latitude,
      longitude,
      heading,
      speed,
      accuracy,
    } = req.body;

    if (!isValidCoordinate(latitude, longitude)) {
      return res.status(400).json({
        success: false,
        message: "Valid latitude and longitude are required",
      });
    }

    const latitudeValue = Number(latitude);
    const longitudeValue = Number(longitude);

    const safeNumber = (value) => {
      if (value === null || value === undefined || value === "") {
        return null;
      }

      const number = Number(value);
      return Number.isFinite(number) ? number : null;
    };

    const now = new Date();

    const partner = await DeliveryPartner.findOneAndUpdate(
      { _id: partnerId },
      {
        $set: {
          "currentLocation.latitude": latitudeValue,
          "currentLocation.longitude": longitudeValue,
          "currentLocation.heading": safeNumber(heading),
          "currentLocation.speed": safeNumber(speed),
          "currentLocation.accuracy": safeNumber(accuracy),
          "currentLocation.lastUpdated": now,
        },
      },
      { new: true, runValidators: true }
    );

    if (!partner) {
      return res.status(404).json({
        success: false,
        message: "Partner not found",
      });
    }

    let updatedOrder = null;

    // UPDATE ACTIVE ORDER GPS
    if (partner.activeOrder) {
      updatedOrder = await Order.findOneAndUpdate(
        {
          _id: partner.activeOrder,
          "deliveryPartner.partnerId": partner._id,
          orderStatus: { $nin: FINAL_STATUSES },
        },
        {
          $set: {
            "deliveryPartner.trackingLatitude": latitudeValue,
            "deliveryPartner.trackingLongitude": longitudeValue,
            "deliveryPartner.heading": partner.currentLocation.heading,
            "deliveryPartner.speed": partner.currentLocation.speed,
            "deliveryPartner.accuracy": partner.currentLocation.accuracy,
            "deliveryPartner.locationUpdatedAt": now,
          },
        },
        {
          returnDocument: "after",
        }
      );

      if (updatedOrder) {
        emitOrderUpdate(
          req,
          updatedOrder,
          "order:location-updated"
        );
      }
    }

    // RETRY SEARCHING ORDERS WHEN PARTNER IS AVAILABLE
    if (
      partner.isOnline === true &&
      partner.isActive === true &&
      partner.applicationStatus === "approved" &&
      !partner.activeOrder
    ) {
      const io = req.app.get("io");

      if (io) {
        const searchingOrders = await Order.find({
          "dispatch.status": "Searching",
          "deliveryAddress.latitude": { $type: "number" },
          "deliveryAddress.longitude": { $type: "number" },
          orderStatus: { $nin: FINAL_STATUSES },
        }).select("_id");

        for (const order of searchingOrders) {
          try {
            await offerNextPartner(order._id, io);
          } catch (dispatchError) {
            console.error(
              "GPS Dispatch Retry Error:",
              order._id,
              dispatchError
            );
          }
        }

        if (searchingOrders.length > 0) {
          console.log(
            `GPS updated: Retrying ${searchingOrders.length} searching orders`
          );
        }
      }
    }

    console.log("PARTNER GPS UPDATED:", {
      partnerId,
      latitude: latitudeValue,
      longitude: longitudeValue,
      isOnline: partner.isOnline,
      orderId: updatedOrder?._id || null,
    });

    return res.status(200).json({
      success: true,
      message: "Location updated successfully",
      location: partner.currentLocation,
      isOnline: partner.isOnline,
      orderUpdated: Boolean(updatedOrder),
    });

  } catch (error) {
    console.error("Update Partner Location Error:", error.message);

    return res.status(500).json({
      success: false,
      message: "Unable to update location",
    });
  }
};



// ============================================
// PARTNER: UPDATE ORDER DELIVERY STATUS
// PATCH /api/delivery-partners/orders/:id/status
// ============================================

// ============================================
// PARTNER: UPDATE ORDER DELIVERY STATUS
// PATCH /api/delivery-partners/orders/:id/status
// ============================================

exports.updatePartnerOrderStatus = async (req, res) => {
  try {
    const partnerId = getPartnerId(req);
    const { status, cashCollected } = req.body;

    const order = await Order.findOne({
      _id: req.params.id,
      "deliveryPartner.partnerId": partnerId,
      "deliveryPartner.assignmentStatus": "Accepted",
    });

    if (!order) {
      return res.status(404).json({
        success: false,
        message: "Accepted order not found",
      });
    }

    if (order.orderStatus === "Delivered" && status === "Delivered") {
      const earning = await createPartnerEarning(order, partnerId);
      if (order.paymentMethod === "COD" && order.paymentStatus === "Paid") {
        try {
          await CODSettlement.findOneAndUpdate(
            { order: order._id },
            { $setOnInsert: { order: order._id, orderNumber: order.orderNumber, deliveryPartner: partnerId, cashCollected: order.totalAmount, partnerEarning: earning.netEarning, amountToRemit: Math.max(0, order.totalAmount - earning.netEarning) } },
            { upsert: true, new: true, setDefaultsOnInsert: true }
          );
        } catch (settlementError) {
          if (settlementError.code !== 11000) throw settlementError;
        }
      }
      return res.json({ success: true, message: "Delivery and financial records already completed", order, earning });
    }

    const allowedTransitions = {
      Confirmed: ["Preparing"],
      Preparing: ["Ready for Pickup"],
      "Ready for Pickup": ["Picked Up"],
      "Picked Up": ["Out for Delivery"],
      "Out for Delivery": ["Delivered"],
    };

    const allowed = allowedTransitions[order.orderStatus] || [];

    if (!allowed.includes(status)) {
      return res.status(400).json({
        success: false,
        message: `Cannot change status from ${order.orderStatus} to ${status}`,
      });
    }

    // ========================================
    // PAYMENT CHECK BEFORE DELIVERY COMPLETION
    // ========================================

    if (status === "Delivered") {
      // COD: Partner must explicitly confirm cash collection
      if (order.paymentMethod === "COD") {
        if (cashCollected !== true) {
          return res.status(400).json({
            success: false,
            message: "Please confirm that cash has been collected from the customer",
            requiresCashConfirmation: true,
          });
        }

        if (order.paymentStatus !== "Pending") {
          return res.status(400).json({
            success: false,
            message: `COD payment cannot be collected because payment status is ${order.paymentStatus}`,
          });
        }

        order.paymentStatus = "Paid";

        order.paymentDetails = {
          ...(order.paymentDetails?.toObject?.() || order.paymentDetails || {}),
          provider: "Cash on Delivery",
          amount: order.totalAmount,
          currency: "INR",
          paidAt: new Date(),
          failureReason: "",
        };

        order.paymentHistory.push({
          paymentMethod: "COD",
          paymentStatus: "Paid",
          amount: order.totalAmount,
          note: "Cash collected and confirmed by delivery partner",
          updatedBy: partnerId,
          updatedAt: new Date(),
        });
      }

      // Online: Payment must already be verified by the payment gateway
      if (order.paymentMethod === "Online" && order.paymentStatus !== "Paid") {
        return res.status(400).json({
          success: false,
          message: "Online payment is not verified yet. Order cannot be marked as delivered.",
        });
      }
    }

    // ========================================
    // UPDATE ORDER STATUS
    // ========================================

    order.orderStatus = status;

    order.statusHistory.push({
      status,
      note:
        status === "Delivered"
          ? "Order delivered successfully"
          : "Status updated by delivery partner",
      updatedBy: partnerId,
    });

    // ========================================
    // DELIVERY COMPLETED
    // ========================================

    if (status === "Delivered") {
      order.deliveredAt = new Date();

      await DeliveryPartner.updateOne(
        {
          _id: partnerId,
          activeOrder: order._id,
        },
        {
          $set: {
            activeOrder: null,
          },
        }
      );
    }

    await order.save();

    let earning = null;
    if (status === "Delivered") {
      earning = await createPartnerEarning(order, partnerId);
      if (order.paymentMethod === "COD") {
        try {
          await CODSettlement.findOneAndUpdate(
            { order: order._id },
            { $setOnInsert: { order: order._id, orderNumber: order.orderNumber, deliveryPartner: partnerId, cashCollected: order.totalAmount, partnerEarning: earning.netEarning, amountToRemit: Math.max(0, order.totalAmount - earning.netEarning) } },
            { upsert: true, new: true, setDefaultsOnInsert: true }
          );
        } catch (settlementError) {
          if (settlementError.code !== 11000) throw settlementError;
        }
      }
    }

    // Notify customer through Socket.IO
    emitOrderUpdate(req, order, "order:status-updated");
    if (earning) req.app.get("io")?.to(`partner:${partnerId}`).emit("partner:earning-credited", { orderId: order._id, orderNumber: order.orderNumber, amount: earning.netEarning });

    return res.status(200).json({
      success: true,
      message:
        status === "Delivered"
          ? "Order delivered and payment status updated successfully"
          : "Order status updated successfully",
      order,
      earning,
    });
  } catch (error) {
    console.error("Update Partner Order Status Error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to update order status",
    });
  }
};

// ============================================
// CUSTOMER: GET OWN ORDER TRACKING
// GET /api/user/orders/:id/tracking
// ============================================

exports.getCustomerOrderTracking = async (req, res) => {
  try {
   const order = await Order.findOne({
  _id: req.params.id,
  user: req.user.id,
}).select(
  "orderNumber orderStatus statusHistory deliveryAddress deliveryPartner items totalAmount paymentMethod paymentStatus paymentDetails createdAt deliveredAt cancelledAt cancellation"
);

    if (!order) {
      return res.status(404).json({
        success: false,
        message: "Order not found",
      });
    }

    const refund = await Refund.findOne({ order: order._id }).select("status amount reason gatewayReference updatedAt").lean();
    return res.status(200).json({
      success: true,
      order: { ...order.toObject(), refund: refund || null },
    });
  } catch (error) {
    console.error("Get Customer Order Tracking Error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to fetch tracking details",
    });
  }
};
