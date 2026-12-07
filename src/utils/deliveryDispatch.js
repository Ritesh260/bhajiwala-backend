
const Order = require("../models/Order");
const DeliveryPartner = require("../models/DeliveryPartner");

const OFFER_TIME = 30 * 1000;
const LOCATION_MAX_AGE = 5 * 60 * 1000;

const offerTimers = new Map();

// Calculate distance between two coordinates
const calculateDistance = (lat1, lon1, lat2, lon2) => {
  const toRad = (value) => (value * Math.PI) / 180;
  const R = 6371;

  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);

  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLon / 2) ** 2;

  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
};

// Validate coordinates properly
const isValidCoordinate = (latitude, longitude) => {
  if (
    latitude === null ||
    latitude === undefined ||
    longitude === null ||
    longitude === undefined ||
    latitude === "" ||
    longitude === ""
  ) {
    return false;
  }

  const lat = Number(latitude);
  const lng = Number(longitude);

  return (
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180
  );
};

// Schedule automatic offer expiry
const scheduleOfferExpiry = (orderId, partnerId, expiresAt, io) => {
  const key = orderId.toString();

  if (offerTimers.has(key)) {
    clearTimeout(offerTimers.get(key));
  }

  const remainingTime = Math.max(
    0,
    new Date(expiresAt).getTime() - Date.now()
  );

  const timer = setTimeout(async () => {
    try {
      const currentTime = new Date();

      const result = await Order.updateOne(
        {
          _id: orderId,
          "dispatch.status": "Offering",
          "dispatch.currentPartnerId": partnerId,
          "dispatch.offerExpiresAt": { $lte: currentTime },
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
            "dispatch.history.$[offer].status": "Expired",
            "dispatch.history.$[offer].respondedAt": currentTime,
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

      if (result.modifiedCount > 0) {
        io.to(`partner:${partnerId}`).emit(
          "delivery:offer-expired",
          { orderId: orderId.toString() }
        );

        console.log(`Offer expired for partner ${partnerId}`);

        await offerNextPartner(orderId, io);
      }
    } catch (error) {
      console.error("Offer Expiry Error:", error.message);
    } finally {
      offerTimers.delete(key);
    }
  }, remainingTime);

  offerTimers.set(key, timer);
};

// Find and send offer to nearest partner
const offerNextPartner = async (orderId, io) => {
  try {
    const order = await Order.findById(orderId);

    if (!order) return;

    if (
      order.dispatch?.status !== "Searching" ||
      ["Delivered", "Cancelled", "Picked Up", "Out for Delivery"].includes(order.orderStatus) ||
      order.deliveryPartner?.partnerId ||
      !["Unassigned", "Rejected"].includes(order.deliveryPartner?.assignmentStatus || "Unassigned")
    ) {
      return;
    }

    const rawLatitude = order.deliveryAddress?.latitude;
    const rawLongitude = order.deliveryAddress?.longitude;

    if (!isValidCoordinate(rawLatitude, rawLongitude)) {
      await Order.updateOne(
        {
          _id: orderId,
          "dispatch.status": "Searching",
        },
        {
          $set: {
            "dispatch.status": "Exhausted",
            "dispatch.currentPartnerId": null,
            "dispatch.offerExpiresAt": null,
          },
        }
      );

      console.log("Dispatch stopped: Customer coordinates missing or invalid");
      return;
    }

    const latitude = Number(rawLatitude);
    const longitude = Number(rawLongitude);

    const radiusKm = order.dispatch.radiusKm || 5;

    const alreadyOffered = (order.dispatch.offeredPartnerIds || []).map(
      (id) => id.toString()
    );

    const recentLocationTime = new Date(
      Date.now() - LOCATION_MAX_AGE
    );

    const partners = await DeliveryPartner.find({
      isActive: true,
      isOnline: true,
      applicationStatus: "approved",
      activeOrder: null,
      "currentLocation.latitude": { $ne: null },
      "currentLocation.longitude": { $ne: null },
      "currentLocation.lastUpdated": { $gte: recentLocationTime },
      _id: { $nin: alreadyOffered },
    }).select(
      "_id fullName mobile vehicleType vehicleNumber currentLocation"
    );

    const nearbyPartners = partners
      .filter((partner) =>
        isValidCoordinate(
          partner.currentLocation?.latitude,
          partner.currentLocation?.longitude
        )
      )
      .map((partner) => {
        const distance = calculateDistance(
          latitude,
          longitude,
          Number(partner.currentLocation.latitude),
          Number(partner.currentLocation.longitude)
        );

        return { partner, distance };
      })
      .filter((item) => item.distance <= radiusKm)
      .sort((a, b) => a.distance - b.distance);

    if (!nearbyPartners.length) {
      // Keep searching so the next partner GPS/availability update can retry.
      // Marking this Exhausted here made orders disappear permanently when
      // partners came online or shared a fresh GPS fix after checkout.
      await Order.updateOne(
        { _id: orderId, "dispatch.status": "Searching" },
        {
          $set: {
            "dispatch.currentPartnerId": null,
            "dispatch.offeredAt": null,
            "dispatch.offerExpiresAt": null,
          },
        }
      );

      console.log(`No nearby available delivery partner yet for order ${orderId}; it remains queued`);
      return;
    }

    const { partner, distance } = nearbyPartners[0];

    const now = new Date();
    const expiresAt = new Date(now.getTime() + OFFER_TIME);

    // Atomic claim: only one dispatch call can offer this order
    const updatedOrder = await Order.findOneAndUpdate(
      {
        _id: orderId,
        "dispatch.status": "Searching",
        orderStatus: { $nin: ["Delivered", "Cancelled", "Picked Up", "Out for Delivery"] },
        "deliveryPartner.partnerId": null,
        "deliveryPartner.assignmentStatus": { $in: ["Unassigned", "Rejected"] },
      },
      {
        $set: {
          "dispatch.status": "Offering",
          "dispatch.currentPartnerId": partner._id,
          "dispatch.offeredAt": now,
          "dispatch.offerExpiresAt": expiresAt,
        },
        $inc: {
          "dispatch.attemptCount": 1,
        },
        $addToSet: {
          "dispatch.offeredPartnerIds": partner._id,
        },
        $push: {
          "dispatch.history": {
            partnerId: partner._id,
            status: "Offered",
            offeredAt: now,
          },
        },
      },
      { new: true }
    );

    // Another dispatch call may already have claimed the order
    if (!updatedOrder) return;

    io.to(`partner:${partner._id}`).emit("delivery:order-offer", {
      orderId: updatedOrder._id.toString(),
      orderNumber: updatedOrder.orderNumber,
      items: updatedOrder.items,
      totalAmount: updatedOrder.totalAmount,
      deliveryAddress: updatedOrder.deliveryAddress,
      distanceKm: Number(distance.toFixed(2)),
      expiresAt,
    });

    console.log(
      `Order ${updatedOrder.orderNumber} offered to ${partner.fullName}`
    );

    scheduleOfferExpiry(orderId, partner._id, expiresAt, io);
  } catch (error) {
    console.error("Delivery Dispatch Error:", error.message);
  }
};

// Start automatic dispatch after order placement
const startDeliveryDispatch = async (orderId, io) => {
  const result = await Order.updateOne(
    {
      _id: orderId,
      "dispatch.status": "NotStarted",
      orderStatus: { $nin: ["Delivered", "Cancelled", "Picked Up", "Out for Delivery"] },
      "deliveryPartner.partnerId": null,
      "deliveryPartner.assignmentStatus": { $in: ["Unassigned", "Rejected"] },
    },
    {
      $set: {
        "dispatch.status": "Searching",
      },
    }
  );

  if (result.modifiedCount > 0) {
    await offerNextPartner(orderId, io);
  }
};

// Recover pending dispatches after server restart
const recoverDeliveryDispatches = async (io) => {
  try {
    const pendingOrders = await Order.find({
      "dispatch.status": { $in: ["Searching", "Offering"] },
      orderStatus: { $nin: ["Delivered", "Cancelled", "Picked Up", "Out for Delivery"] },
      "deliveryPartner.partnerId": null,
      "deliveryPartner.assignmentStatus": { $in: ["Unassigned", "Rejected"] },
    }).select("_id dispatch");

    console.log(
      `Recovering ${pendingOrders.length} pending delivery dispatches`
    );

    for (const order of pendingOrders) {
      const dispatch = order.dispatch;

      if (dispatch.status === "Searching") {
        await offerNextPartner(order._id, io);
        continue;
      }

      if (!dispatch.currentPartnerId || !dispatch.offerExpiresAt) {
        await Order.updateOne(
          {
            _id: order._id,
            "dispatch.status": "Offering",
          },
          {
            $set: {
              "dispatch.status": "Searching",
              "dispatch.currentPartnerId": null,
              "dispatch.offeredAt": null,
              "dispatch.offerExpiresAt": null,
            },
          }
        );

        await offerNextPartner(order._id, io);
        continue;
      }

      if (new Date(dispatch.offerExpiresAt).getTime() <= Date.now()) {
        const result = await Order.updateOne(
          {
            _id: order._id,
            "dispatch.status": "Offering",
            "dispatch.currentPartnerId": dispatch.currentPartnerId,
            "dispatch.offerExpiresAt": { $lte: new Date() },
          },
          {
            $set: {
              "dispatch.status": "Searching",
              "dispatch.currentPartnerId": null,
              "dispatch.offeredAt": null,
              "dispatch.offerExpiresAt": null,
              "dispatch.history.$[offer].status": "Expired",
              "dispatch.history.$[offer].respondedAt": new Date(),
            },
          },
          {
            arrayFilters: [
              {
                "offer.partnerId": dispatch.currentPartnerId,
                "offer.status": "Offered",
              },
            ],
          }
        );

        if (result.modifiedCount > 0) {
          io.to(`partner:${dispatch.currentPartnerId}`).emit(
            "delivery:offer-expired",
            { orderId: order._id.toString() }
          );

          await offerNextPartner(order._id, io);
        }
      } else {
        // Resume the remaining timer
        scheduleOfferExpiry(
          order._id,
          dispatch.currentPartnerId,
          dispatch.offerExpiresAt,
          io
        );
      }
    }

    console.log("Pending delivery dispatch recovery completed");
  } catch (error) {
    console.error("Dispatch Recovery Error:", error.message);
  }
};

module.exports = {
  startDeliveryDispatch,
  offerNextPartner,
  recoverDeliveryDispatches,
  offerTimers,
};
