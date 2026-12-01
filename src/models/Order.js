
const mongoose = require("mongoose");

// ============================================
// ORDER ITEM SCHEMA
// ============================================

const orderItemSchema = new mongoose.Schema(
  {
    product: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Product",
      required: true,
    },

    productName: {
      type: String,
      required: true,
    },

    productImage: {
      type: String,
      default: "",
    },

    variantId: {
      type: mongoose.Schema.Types.ObjectId,
      default: null,
    },

    unit: {
      type: String,
      required: true,
    },

    unitValue: {
      type: Number,
      required: true,
    },

    originalPrice: {
      type: Number,
      required: true,
      min: 0,
    },

    sellingPrice: {
      type: Number,
      required: true,
      min: 0,
    },

    quantity: {
      type: Number,
      required: true,
      min: 1,
    },

    lineTotal: {
      type: Number,
      required: true,
      min: 0,
    },

    stockConsumption: {
      type: Number,
      required: true,
      min: 0,
    },
  },
  { _id: true }
);

// ============================================
// DELIVERY ADDRESS SNAPSHOT
// ============================================

const addressSnapshotSchema = new mongoose.Schema(
  {
    fullName: String,
    phone: String,
    addressType: String,
    houseNo: String,
    area: String,
    landmark: String,
    city: String,
    state: String,
    pincode: String,

    // Customer delivery location coordinates
    latitude: {
      type: Number,
      default: null,
    },

    longitude: {
      type: Number,
      default: null,
    },
  },
  { _id: false }
);

// ============================================
// ORDER STATUS HISTORY
// ============================================

const statusHistorySchema = new mongoose.Schema(
  {
    status: {
      type: String,
      required: true,
    },

    note: {
      type: String,
      default: "",
    },

    updatedBy: {
      type: mongoose.Schema.Types.ObjectId,
      default: null,
    },

    updatedAt: {
      type: Date,
      default: Date.now,
    },
  },
  { _id: false }
);


// ============================================
// AUTOMATIC DELIVERY DISPATCH
// ============================================

const dispatchHistorySchema = new mongoose.Schema(
  {
    partnerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "DeliveryPartner",
      required: true,
    },

    status: {
      type: String,
      enum: ["Offered", "Rejected", "Expired", "Accepted"],
      required: true,
    },

    offeredAt: {
      type: Date,
      default: Date.now,
    },

    respondedAt: {
      type: Date,
      default: null,
    },

    rejectionReason: {
      type: String,
      default: "",
    },
  },
  { _id: false }
);

const dispatchSchema = new mongoose.Schema(
  {
    status: {
      type: String,
      enum: [
        "NotStarted",
        "Searching",
        "Offering",
        "Assigned",
        "Exhausted",
        "Cancelled",
      ],
      default: "NotStarted",
    },

    currentPartnerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "DeliveryPartner",
      default: null,
    },

    offeredAt: {
      type: Date,
      default: null,
    },

    offerExpiresAt: {
      type: Date,
      default: null,
    },

    attemptCount: {
      type: Number,
      default: 0,
    },

    radiusKm: {
      type: Number,
      default: 5,
    },

    offeredPartnerIds: {
      type: [
        {
          type: mongoose.Schema.Types.ObjectId,
          ref: "DeliveryPartner",
        },
      ],
      default: [],
    },

    history: {
      type: [dispatchHistorySchema],
      default: [],
    },
  },
  { _id: false }
);

// ============================================
// DELIVERY PARTNER TRACKING
// ============================================

const deliveryPartnerSchema = new mongoose.Schema(
  {
    partnerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "DeliveryPartner",
      default: null,
    },

    name: {
      type: String,
      default: "",
    },

    phone: {
      type: String,
      default: "",
    },

    vehicleType: {
      type: String,
      default: "",
    },

    vehicleNumber: {
      type: String,
      default: "",
    },

    profilePhoto: {
      type: String,
      default: "",
    },

    // Live GPS coordinates
    trackingLatitude: {
      type: Number,
      default: null,
    },

    trackingLongitude: {
      type: Number,
      default: null,
    },

    // GPS direction
    heading: {
      type: Number,
      default: null,
    },

    // GPS speed
    speed: {
      type: Number,
      default: null,
    },

    // GPS accuracy
    accuracy: {
      type: Number,
      default: null,
    },

    // Last GPS update
    locationUpdatedAt: {
      type: Date,
      default: null,
    },

    // Estimated delivery time
    estimatedDelivery: {
      type: Date,
      default: null,
    },

    // Assignment information
    assignmentStatus: {
      type: String,
      enum: [
        "Unassigned",
        "Assigned",
        "Accepted",
        "Rejected",
      ],
      default: "Unassigned",
    },

    assignedAt: {
      type: Date,
      default: null,
    },

    acceptedAt: {
      type: Date,
      default: null,
    },

    rejectedAt: {
      type: Date,
      default: null,
    },

    rejectionReason: {
      type: String,
      default: "",
    },
  },
  { _id: false }
);

// ============================================
// MAIN ORDER SCHEMA
// ============================================

const orderSchema = new mongoose.Schema(
  {
    orderNumber: {
      type: String,
      required: true,
      unique: true,
    },

    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },

    items: {
      type: [orderItemSchema],
      required: true,
    },

    deliveryAddress: {
      type: addressSnapshotSchema,
      required: true,
    },

    coupon: {
      code: {
        type: String,
        default: "",
      },

      discountType: {
        type: String,
        default: "",
      },

      discountAmount: {
        type: Number,
        default: 0,
      },
    },

    subtotal: {
      type: Number,
      required: true,
      min: 0,
    },

    productDiscount: {
      type: Number,
      default: 0,
      min: 0,
    },

    couponDiscount: {
      type: Number,
      default: 0,
      min: 0,
    },

    deliveryCharge: {
      type: Number,
      default: 0,
      min: 0,
    },

    totalAmount: {
      type: Number,
      required: true,
      min: 0,
    },

    // COD payment
    paymentMethod: {
      type: String,
      enum: ["COD"],
      default: "COD",
    },

    paymentStatus: {
      type: String,
      enum: ["Pending", "Paid", "Failed", "Refunded"],
      default: "Pending",
    },

    // Order Status
    orderStatus: {
      type: String,
      enum: [
        "Pending",
        "Confirmed",
        "Preparing",
        "Ready for Pickup",
        "Picked Up",
        "Out for Delivery",
        "Delivered",
        "Cancelled",
      ],
      default: "Pending",
    },

    statusHistory: {
      type: [statusHistorySchema],
      default: [],
    },

    // Delivery Partner Information
    deliveryPartner: {
      type: deliveryPartnerSchema,
      default: () => ({}),
    },
// Automatic Delivery Dispatch
dispatch: {
  type: dispatchSchema,
  default: () => ({}),
},
    notes: {
      type: String,
      default: "",
    },

    cancelledAt: {
      type: Date,
      default: null,
    },

    deliveredAt: {
      type: Date,
      default: null,
    },
  },
  { timestamps: true }
);

// ============================================
// DATABASE INDEXES
// ============================================

orderSchema.index({ user: 1, createdAt: -1 });

orderSchema.index({ orderStatus: 1, createdAt: -1 });

orderSchema.index({ "deliveryPartner.partnerId": 1 });

orderSchema.index({ "deliveryPartner.assignmentStatus": 1 });
orderSchema.index({ "dispatch.currentPartnerId": 1 });
orderSchema.index({ "dispatch.status": 1 });
module.exports = mongoose.model("Order", orderSchema);
