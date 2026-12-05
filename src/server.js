
const dns = require("dns");

dns.setServers([
  "8.8.8.8",
  "1.1.1.1",
]);

const dotenv = require("dotenv");
dotenv.config();

const express = require("express");
const cors = require("cors");
const http = require("http");
const mongoose = require("mongoose");
const { Server } = require("socket.io");

const connectDB = require("./config/db");
const Order = require("./models/Order");
const socketAuth = require("./middleware/socketAuth");

const {
  recoverDeliveryDispatches,
} = require("./utils/deliveryDispatch");

// ==========================================
// ROUTES
// ==========================================

const authRoutes = require("./routes/authRoutes");
const cartRoutes = require("./routes/cartRoutes");
const wishlistRoutes = require("./routes/wishlistRoutes");
const categoryRoutes = require("./routes/categoryRoutes");
const storeSettingsRoutes = require("./routes/storeSettingsRoutes");
const galleryRoutes = require("./routes/galleryRoutes");
const productRoutes = require("./routes/productRoutes");
const offerRoutes = require("./routes/offerRoutes");
const couponRoutes = require("./routes/couponRoutes");
const comboRoutes = require("./routes/comboRoutes");
const seasonalOfferRoutes = require("./routes/seasonalOfferRoutes");

const userProfileRoutes = require("./routes/userProfileRoutes");
const addressRoutes = require("./routes/addressRoutes");
const deliverySettingsRoutes = require("./routes/deliverySettingsRoutes");
const checkoutRoutes = require("./routes/checkoutRoutes");
const orderRoutes = require("./routes/orderRoutes");
const deliveryPartnerRoutes = require("./routes/deliveryPartnerRoutes");
const adminDeliveryPartnerRoutes = require("./routes/adminDeliveryPartnerRoutes");
const adminDashboardRoutes = require("./routes/adminDashboardRoutes");
const partnerFinanceRoutes = require("./routes/partnerFinanceRoutes");
const adminFinanceRoutes = require("./routes/adminFinanceRoutes");

// ==========================================
// APP
// ==========================================

const app = express();
const server = http.createServer(app);

// ==========================================
// MIDDLEWARE
// ==========================================

app.use(cors());
app.use(express.json());

// ==========================================
// SOCKET.IO
// ==========================================

const io = new Server(server, {
  cors: {
    origin: "*",
    methods: ["GET", "POST"],
  },
});

// Make Socket.IO available inside controllers
app.set("io", io);

// ==========================================
// SOCKET AUTHENTICATION
// ==========================================

io.use(socketAuth);

// ==========================================
// SOCKET CONNECTION
// ==========================================

io.on("connection", (socket) => {
  const { id, role } = socket.user;

  console.log(`${role} connected:`, id);

  // CUSTOMER ORDER TRACKING ROOM
  socket.on("order:join", async (orderId, callback) => {
    try {
      if (role !== "customer") {
        return callback?.({
          success: false,
          message: "Only customers can join tracking rooms",
        });
      }

      if (!mongoose.Types.ObjectId.isValid(orderId)) {
        return callback?.({
          success: false,
          message: "Invalid order ID",
        });
      }

      const order = await Order.findOne({
        _id: orderId,
        user: id,
      }).select("_id");

      if (!order) {
        return callback?.({
          success: false,
          message: "Order not found or access denied",
        });
      }

      socket.join(`order:${order._id}`);

      console.log(
        `Customer ${id} joined order room ${order._id}`
      );

      callback?.({
        success: true,
        message: "Order tracking connected",
      });
    } catch (error) {
      console.error("Order Join Error:", error);

      callback?.({
        success: false,
        message: "Unable to join order tracking",
      });
    }
  });

  // DISCONNECT
  socket.on("disconnect", () => {
    console.log(`${role} disconnected:`, id);
  });
});

// ==========================================
// ROUTES
// ==========================================

app.use("/api/auth", authRoutes);
app.use("/api/user/auth", require("./routes/authUserRoutes"));

app.use("/api/categories", categoryRoutes);
app.use("/api/store-settings", storeSettingsRoutes);
app.use("/api/gallery", galleryRoutes);
app.use("/api/products", productRoutes);

app.use("/api/offers/combos", comboRoutes);
app.use("/api/offers/seasonal", seasonalOfferRoutes);
app.use("/api/offers", offerRoutes);

app.use("/api/coupons", couponRoutes);

app.use("/api/user/cart", cartRoutes);
app.use("/api/user/wishlist", wishlistRoutes);

app.use("/api/user/profile", userProfileRoutes);
app.use("/api/user/addresses", addressRoutes);

app.use("/api/delivery-settings", deliverySettingsRoutes);
app.use("/api/user/checkout", checkoutRoutes);
app.use("/api/user/orders", orderRoutes);

app.use("/api/delivery-partners", deliveryPartnerRoutes);
app.use("/api/admin/delivery-partners", adminDeliveryPartnerRoutes);
app.use("/api/admin/dashboard", adminDashboardRoutes);
app.use("/api/delivery-partners/finance", partnerFinanceRoutes);
app.use("/api/admin/finance", adminFinanceRoutes);

// ==========================================
// HOME
// ==========================================

app.get("/", (req, res) => {
  res.json({
    success: true,
    message: "BhajiWala Backend API is running",
    socket: "Connected",
  });
});

// ==========================================
// ERROR HANDLER
// ==========================================

app.use((err, req, res, next) => {
  console.error("Backend Error:", err);

  res.status(err.status || 500).json({
    success: false,
    message: err.message || "Internal Server Error",
  });
});

// ==========================================
// DATABASE + DISPATCH RECOVERY
// ==========================================

const startServer = async () => {
  try {
    await connectDB();

    console.log("MongoDB connection ready");

    // Recover pending delivery dispatches after restart
    await recoverDeliveryDispatches(io);

    console.log("Delivery dispatch recovery completed");

    // Start server only after database and recovery
    const PORT = process.env.PORT || 5000;

    server.listen(PORT, () => {
      console.log(
        `BhajiWala Backend running on port ${PORT}`
      );

      console.log(
        "Socket.IO server initialized successfully"
      );
    });
  } catch (error) {
    console.error("Server Initialization Error:", error);
    process.exit(1);
  }
};

startServer();
