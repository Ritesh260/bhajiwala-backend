
const mongoose = require("mongoose");

const Order = require("../models/Order");
const DeliveryPartner = require("../models/DeliveryPartner");

const {
  offerNextPartner,
  offerTimers,
} = require("../utils/deliveryDispatch");

const getCurrentOrderOffer = async (req, res) => {
  try {
    const partnerId = req.deliveryPartner._id;
    const order = await Order.findOne({
      "dispatch.status": "Offering",
      "dispatch.currentPartnerId": partnerId,
      "dispatch.offerExpiresAt": { $gt: new Date() },
      orderStatus: { $nin: ["Delivered", "Cancelled", "Picked Up", "Out for Delivery"] },
      "deliveryPartner.partnerId": null,
      "deliveryPartner.assignmentStatus": { $in: ["Unassigned", "Rejected"] },
    }).select("orderNumber items totalAmount deliveryAddress dispatch");

    if (!order) return res.status(200).json({ success: true, offer: null });

    const distanceKm = (() => {
      const partnerLocation = req.deliveryPartner.currentLocation;
      const address = order.deliveryAddress;
      if (!partnerLocation || !address || !Number.isFinite(partnerLocation.latitude) || !Number.isFinite(partnerLocation.longitude) || !Number.isFinite(address.latitude) || !Number.isFinite(address.longitude)) return null;
      const radians = (value) => value * Math.PI / 180;
      const dLat = radians(address.latitude - partnerLocation.latitude);
      const dLon = radians(address.longitude - partnerLocation.longitude);
      const a = Math.sin(dLat / 2) ** 2 + Math.cos(radians(partnerLocation.latitude)) * Math.cos(radians(address.latitude)) * Math.sin(dLon / 2) ** 2;
      return Number((6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))).toFixed(2));
    })();

    return res.status(200).json({
      success: true,
      offer: {
        orderId: order._id.toString(),
        orderNumber: order.orderNumber,
        items: order.items,
        totalAmount: order.totalAmount,
        deliveryAddress: order.deliveryAddress,
        distanceKm,
        expiresAt: order.dispatch.offerExpiresAt,
      },
    });
  } catch (error) {
    console.error("Get Current Delivery Offer Error:", error.message);
    return res.status(500).json({ success: false, message: "Unable to fetch current delivery offer" });
  }
};

// ==========================================
// ACCEPT ORDER OFFER
// ==========================================

const acceptOrderOffer = async (req, res) => {
  try {
    const partnerId = req.deliveryPartner._id;
    const { id: orderId } = req.params;

    if (!mongoose.Types.ObjectId.isValid(orderId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid order ID",
      });
    }

    const now = new Date();

    // STEP 1: Reserve partner atomically
    const partner = await DeliveryPartner.findOneAndUpdate(
      {
        _id: partnerId,
        isActive: true,
        isOnline: true,
        applicationStatus: "approved",
        activeOrder: null,
      },
      {
        $set: {
          activeOrder: orderId,
        },
      },
      { new: true }
    );

    if (!partner) {
      return res.status(409).json({
        success: false,
        message:
          "You already have an active order or are unavailable",
      });
    }

    // STEP 2: Atomically claim the order
    const order = await Order.findOneAndUpdate(
      {
        _id: orderId,
        "dispatch.status": "Offering",
        "dispatch.currentPartnerId": partnerId,
        "dispatch.offerExpiresAt": { $gt: now },
        orderStatus: { $nin: ["Delivered", "Cancelled", "Picked Up", "Out for Delivery"] },
        "deliveryPartner.partnerId": null,
        "deliveryPartner.assignmentStatus": {
          $in: ["Unassigned", "Rejected"],
        },
      },
      {
        $set: {
          "dispatch.status": "Assigned",
          "dispatch.currentPartnerId": null,
          "dispatch.offeredAt": null,
          "dispatch.offerExpiresAt": null,

          orderStatus: "Confirmed",

          "deliveryPartner.partnerId": partner._id,
          "deliveryPartner.name": partner.fullName,
          "deliveryPartner.phone": partner.mobile,
          "deliveryPartner.vehicleType": partner.vehicleType,
          "deliveryPartner.vehicleNumber": partner.vehicleNumber,

          "deliveryPartner.profilePhoto":
            partner.documents?.profilePhoto?.url || "",

          "deliveryPartner.assignmentStatus": "Accepted",
          "deliveryPartner.assignedAt": now,
          "deliveryPartner.acceptedAt": now,
          "deliveryPartner.rejectedAt": null,
          "deliveryPartner.rejectionReason": "",
        },

        $push: {
          statusHistory: {
            status: "Confirmed",
            note: "Delivery partner accepted the order",
            updatedAt: now,
          },
        },
      },
      {
        new: true,
        runValidators: true,
      }
    );

    // STEP 3: Release partner if order could not be claimed
    if (!order) {
      await DeliveryPartner.updateOne(
        {
          _id: partnerId,
          activeOrder: orderId,
        },
        {
          $set: {
            activeOrder: null,
          },
        }
      );

      return res.status(409).json({
        success: false,
        message:
          "This offer has expired or is no longer available",
      });
    }

    // STEP 4: Update dispatch history
    await Order.updateOne(
      {
        _id: orderId,
        "dispatch.status": "Assigned",
      },
      {
        $set: {
          "dispatch.history.$[offer].status": "Accepted",
          "dispatch.history.$[offer].respondedAt": now,
        },
      },
      {
        arrayFilters: [
          {
            "offer.partnerId": partnerId,
            "offer.status": "Offered",
          },
        ],
      }
    );

    // STEP 5: Stop offer expiry timer
    const timer = offerTimers.get(orderId.toString());

    if (timer) {
      clearTimeout(timer);
      offerTimers.delete(orderId.toString());
    }

    const io = req.app.get("io");

    // STEP 6: Notify customer
    if (io) {
      io.to(`order:${orderId}`).emit("order:accepted", {
        orderId: order._id,
        orderNumber: order.orderNumber,
        orderStatus: order.orderStatus,
        deliveryPartner: order.deliveryPartner,
      });

      // Notify partner
      io.to(`partner:${partnerId}`).emit(
        "delivery:offer-accepted",
        {
          orderId: order._id,
          orderNumber: order.orderNumber,
        }
      );
    }

    return res.status(200).json({
      success: true,
      message: "Order accepted successfully",
      order,
    });

  } catch (error) {
    console.error("Accept Order Offer Error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to accept order offer",
    });
  }
};

// ==========================================
// REJECT ORDER OFFER
// ==========================================

const rejectOrderOffer = async (req, res) => {
  try {
    const partnerId = req.deliveryPartner._id;
    const { id: orderId } = req.params;

    const {
      reason = "Partner rejected the offer",
    } = req.body || {};

    if (!mongoose.Types.ObjectId.isValid(orderId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid order ID",
      });
    }

    const now = new Date();

    // STEP 1: Atomically reject current offer
    const order = await Order.findOneAndUpdate(
      {
        _id: orderId,
        "dispatch.status": "Offering",
        "dispatch.currentPartnerId": partnerId,
        "dispatch.offerExpiresAt": { $gt: now },
        orderStatus: { $nin: ["Delivered", "Cancelled", "Picked Up", "Out for Delivery"] },
        "deliveryPartner.partnerId": null,
        "deliveryPartner.assignmentStatus": { $in: ["Unassigned", "Rejected"] },
      },
      {
        $set: {
          "dispatch.status": "Searching",
          "dispatch.currentPartnerId": null,
          "dispatch.offeredAt": null,
          "dispatch.offerExpiresAt": null,
          "dispatch.history.$[offer].status": "Rejected",
          "dispatch.history.$[offer].respondedAt": now,
          "dispatch.history.$[offer].rejectionReason": reason,
        },
      },
      {
        new: true,
        arrayFilters: [
          {
            "offer.partnerId": partnerId,
            "offer.status": "Offered",
          },
        ],
      }
    );

    if (!order) {
      return res.status(409).json({
        success: false,
        message:
          "This offer has expired or is no longer available",
      });
    }

    // STEP 2: Stop expiry timer
    const timer = offerTimers.get(orderId.toString());

    if (timer) {
      clearTimeout(timer);
      offerTimers.delete(orderId.toString());
    }

    const io = req.app.get("io");

    // STEP 3: Notify rejecting partner
    if (io) {
      io.to(`partner:${partnerId}`).emit(
        "delivery:offer-rejected",
        {
          orderId,
        }
      );
    }

    // STEP 4: Find next nearest partner
    await offerNextPartner(orderId, io);

    return res.status(200).json({
      success: true,
      message:
        "Offer rejected. Searching for the next delivery partner.",
    });

  } catch (error) {
    console.error("Reject Order Offer Error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to reject order offer",
    });
  }
};

module.exports = {
  getCurrentOrderOffer,
  acceptOrderOffer,
  rejectOrderOffer,
};
