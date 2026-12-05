const Order = require("../models/Order");
const Product = require("../models/Products");
const Category = require("../models/Category");
const User = require("../models/User");
const StoreSettings = require("../models/StoreSettings");
const PartnerPayout = require("../models/PartnerPayout");
const Refund = require("../models/Refund");

const startOfDay = (date) => {
  const value = new Date(date);
  value.setHours(0, 0, 0, 0);
  return value;
};

const getDateRange = (period, now) => {
  let start;
  let end;
  let previousStart;
  let previousEnd;

  if (period === "year") {
    start = new Date(now.getFullYear(), 0, 1);
    end = new Date(now.getFullYear() + 1, 0, 1);
    previousStart = new Date(now.getFullYear() - 1, 0, 1);
    previousEnd = start;
  } else if (period === "month") {
    start = new Date(now.getFullYear(), now.getMonth(), 1);
    end = new Date(now.getFullYear(), now.getMonth() + 1, 1);
    previousStart = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    previousEnd = start;
  } else {
    start = startOfDay(now);
    const weekday = (start.getDay() + 6) % 7;
    start.setDate(start.getDate() - weekday);
    end = new Date(start);
    end.setDate(end.getDate() + 7);
    previousStart = new Date(start);
    previousStart.setDate(previousStart.getDate() - 7);
    previousEnd = start;
  }

  return { start, end, previousStart, previousEnd };
};

const sumRevenue = async (start, end) => {
  const [result] = await Order.aggregate([
    { $match: { createdAt: { $gte: start, $lt: end }, orderStatus: { $ne: "Cancelled" } } },
    { $group: { _id: null, revenue: { $sum: "$totalAmount" }, orders: { $sum: 1 } } },
  ]);
  return { revenue: result?.revenue || 0, orders: result?.orders || 0 };
};

const percentageChange = (current, previous) => {
  if (!previous) return current ? 100 : 0;
  return Number((((current - previous) / previous) * 100).toFixed(1));
};

const getAdminDashboardSummary = async (req, res) => {
  try {
    const period = ["week", "month", "year"].includes(req.query.period)
      ? req.query.period
      : "week";
    const now = new Date();
    const selectedYear = Number(req.query.year) || now.getFullYear();
    const range = period === "year"
      ? {
          start: new Date(selectedYear, 0, 1),
          end: new Date(selectedYear + 1, 0, 1),
          previousStart: new Date(selectedYear - 1, 0, 1),
          previousEnd: new Date(selectedYear, 0, 1),
        }
      : getDateRange(period, now);
    const { start, end, previousStart, previousEnd } = range;
    const yearStart = new Date(selectedYear, 0, 1);
    const yearEnd = new Date(selectedYear + 1, 0, 1);

    const storeSettings = await StoreSettings.findOne({ key: "default" }).select("lowStockThreshold").lean();
    const lowStockThreshold = Math.max(0, Number(storeSettings?.lowStockThreshold ?? 10));

    const [
      currentTotals,
      previousTotals,
      activeProducts,
      customerCount,
      newCustomers,
      previousNewCustomers,
      recentOrders,
      recentCustomers,
      monthlyRevenue,
      distribution,
      productSales,
      lowStockProducts,
    ] = await Promise.all([
      sumRevenue(start, end),
      sumRevenue(previousStart, previousEnd),
      Product.countDocuments({ status: "Active" }),
      User.countDocuments({ role: "customer", isActive: true }),
      User.countDocuments({ role: "customer", isActive: true, createdAt: { $gte: start, $lt: end } }),
      User.countDocuments({ role: "customer", isActive: true, createdAt: { $gte: previousStart, $lt: previousEnd } }),
      Order.find().sort({ createdAt: -1 }).limit(6).populate("user", "name email").lean(),
      User.find({ role: "customer", isActive: true }).select("name email phone createdAt").sort({ createdAt: -1 }).limit(5).lean(),
      Order.aggregate([
        { $match: { createdAt: { $gte: yearStart, $lt: yearEnd }, orderStatus: { $ne: "Cancelled" } } },
        { $group: { _id: { $month: "$createdAt" }, revenue: { $sum: "$totalAmount" } } },
      ]),
      Category.aggregate([
        {
          $lookup: {
            from: Product.collection.name,
            let: { categoryId: "$_id" },
            pipeline: [
              { $match: { $expr: { $eq: ["$category", "$$categoryId"] }, status: "Active" } },
              { $count: "count" },
            ],
            as: "activeProducts",
          },
        },
        { $project: { name: 1, value: { $ifNull: [{ $arrayElemAt: ["$activeProducts.count", 0] }, 0] } } },
        { $match: { value: { $gt: 0 } } },
        { $sort: { value: -1, name: 1 } },
      ]),
      Order.aggregate([
        { $match: { createdAt: { $gte: start, $lt: end }, orderStatus: { $ne: "Cancelled" } } },
        { $unwind: "$items" },
        {
          $group: {
            _id: "$items.product",
            name: { $first: "$items.productName" },
            image: { $first: "$items.productImage" },
            sales: { $sum: "$items.quantity" },
            revenue: { $sum: "$items.lineTotal" },
          },
        },
        { $sort: { sales: -1 } },
        { $limit: 5 },
      ]),
      Product.find({ status: "Active", stock: { $lte: lowStockThreshold } })
        .populate("category", "name")
        .sort({ stock: 1, name: 1 })
        .limit(6)
        .lean(),
    ]);

    const customerIds = recentCustomers.map((customer) => customer._id);
    const customerOrderTotals = customerIds.length
      ? await Order.aggregate([
          { $match: { user: { $in: customerIds }, orderStatus: { $ne: "Cancelled" } } },
          { $group: { _id: "$user", orders: { $sum: 1 }, spent: { $sum: "$totalAmount" } } },
        ])
      : [];
    const customerTotals = new Map(customerOrderTotals.map((item) => [String(item._id), item]));
    const customers = recentCustomers.map((customer) => ({
      ...customer,
      ...(customerTotals.get(String(customer._id)) || { orders: 0, spent: 0 }),
    }));

    const salesByProductId = productSales.map((item) => item._id).filter(Boolean);
    const productDetails = salesByProductId.length
      ? await Product.find({ _id: { $in: salesByProductId } }).select("category").populate("category", "name").lean()
      : [];
    const productCategories = new Map(productDetails.map((item) => [String(item._id), item.category?.name || "Uncategorized"]));
    const topProducts = productSales.map((item) => ({
      ...item,
      category: productCategories.get(String(item._id)) || "Uncategorized",
    }));

    const sales = [];
    if (period === "year") {
      const totals = new Map(monthlyRevenue.map((item) => [item._id, item.revenue]));
      for (let month = 0; month < 12; month += 1) {
        sales.push({
          name: new Date(selectedYear, month, 1).toLocaleString("en", { month: "short" }),
          sales: totals.get(month + 1) || 0,
        });
      }
    } else {
      const dayCount = period === "month" ? new Date(end.getFullYear(), end.getMonth(), 0).getDate() : 7;
      const firstDate = period === "month" ? start : start;
      const orders = await Order.find({
        createdAt: { $gte: start, $lt: end },
        orderStatus: { $ne: "Cancelled" },
      }).select("createdAt totalAmount").lean();
      const totals = new Map();
      for (const order of orders) {
        const date = new Date(order.createdAt);
        const key = date.getFullYear() + "-" + date.getMonth() + "-" + date.getDate();
        totals.set(key, (totals.get(key) || 0) + Number(order.totalAmount || 0));
      }
      for (let day = 0; day < dayCount; day += 1) {
        const date = new Date(firstDate);
        date.setDate(date.getDate() + day);
        const key = date.getFullYear() + "-" + date.getMonth() + "-" + date.getDate();
        sales.push({
          name: period === "week"
            ? date.toLocaleString("en", { weekday: "short" })
            : String(date.getDate()),
          sales: totals.get(key) || 0,
        });
      }
    }

    const recentActivity = [];
    for (const order of recentOrders) {
      recentActivity.push({
        id: "order-" + order._id,
        title: "New order received",
        description: (order.orderNumber || "Order") + " from " + (order.user?.name || order.deliveryAddress?.fullName || "Customer"),
        createdAt: order.createdAt,
        type: "order",
        href: "/dashboard/orders/" + order._id,
      });
      for (const event of order.statusHistory || []) {
        recentActivity.push({
          id: "order-status-" + order._id + "-" + new Date(event.updatedAt).getTime(),
          title: "Order " + String(event.status || "").toLowerCase(),
          description: (order.orderNumber || "Order") + (event.note ? " - " + event.note : ""),
          createdAt: event.updatedAt,
          type: "order",
          href: "/dashboard/orders/" + order._id,
        });
      }
    }

    const [newProducts, newestCustomers, pendingOrders, pendingPayouts, pendingRefunds] = await Promise.all([
      Product.find().select("name createdAt").sort({ createdAt: -1 }).limit(5).lean(),
      User.find({ role: "customer", isActive: true }).select("name createdAt").sort({ createdAt: -1 }).limit(5).lean(),
      Order.find({ orderStatus: { $in: ["Pending", "Confirmed"] } })
        .sort({ createdAt: -1 }).limit(4).populate("user", "name").lean(),
      PartnerPayout.find({ status: { $in: ["Requested", "Approved", "Processing"] } }).sort({ requestedAt: -1 }).limit(4).populate("deliveryPartner", "fullName").lean(),
      Refund.find({ status: { $in: ["Requested", "Approved", "Processing"] } }).sort({ createdAt: -1 }).limit(4).lean(),
    ]);
    for (const product of newProducts) {
      recentActivity.push({
        id: "product-" + product._id,
        title: "Product added",
        description: product.name,
        createdAt: product.createdAt,
        type: "product",
        href: "/dashboard/products",
      });
    }
    for (const customer of newestCustomers) {
      recentActivity.push({
        id: "customer-" + customer._id,
        title: "Customer registered",
        description: customer.name,
        createdAt: customer.createdAt,
        type: "customer",
        href: "/dashboard/customers/" + customer._id,
      });
    }
    recentActivity.sort((left, right) => new Date(right.createdAt) - new Date(left.createdAt));

    const notifications = [
      ...pendingOrders.map((order) => ({
        id: "pending-" + order._id,
        title: "Order needs attention",
        description: (order.orderNumber || "Order") + " from " + (order.user?.name || order.deliveryAddress?.fullName || "Customer"),
        createdAt: order.createdAt,
        type: "order",
        href: "/dashboard/orders/" + order._id,
      })),
      ...lowStockProducts.map((product) => ({
        id: "stock-" + product._id,
        title: "Low stock",
        description: product.name + " has " + product.stock + " " + product.unit + " left",
        createdAt: product.updatedAt || product.createdAt,
        type: "product",
        href: "/dashboard/products",
      })),
      ...pendingPayouts.map((payout) => ({
        id: "payout-" + payout._id,
        title: "Partner payout " + String(payout.status).toLowerCase(),
        description: (payout.deliveryPartner?.fullName || "Partner") + " · ₹" + payout.amount,
        createdAt: payout.updatedAt || payout.createdAt,
        type: "finance",
        href: "/dashboard/finance",
      })),
      ...pendingRefunds.map((refund) => ({
        id: "refund-" + refund._id,
        title: "Refund " + String(refund.status).toLowerCase(),
        description: refund.orderNumber + " · ₹" + refund.amount,
        createdAt: refund.updatedAt || refund.createdAt,
        type: "finance",
        href: "/dashboard/finance",
      })),
    ].sort((left, right) => new Date(right.createdAt) - new Date(left.createdAt));

    return res.json({
      success: true,
      generatedAt: now,
      period,
      year: selectedYear,
      overview: {
        revenue: currentTotals.revenue,
        revenueChange: percentageChange(currentTotals.revenue, previousTotals.revenue),
        orders: currentTotals.orders,
        ordersChange: percentageChange(currentTotals.orders, previousTotals.orders),
        activeProducts,
        customers: customerCount,
        newCustomers,
        customerChange: percentageChange(newCustomers, previousNewCustomers),
      },
      sales,
      revenueByMonth: salesForYear(monthlyRevenue, selectedYear),
      distribution,
      recentOrders: recentOrders.map((order) => ({
        ...order,
        itemCount: (order.items || []).reduce((total, item) => total + Number(item.quantity || 0), 0),
      })),
      recentCustomers: customers,
      topProducts,
      lowStockProducts,
      lowStockThreshold,
      activities: recentActivity.slice(0, 8),
      notifications: notifications.slice(0, 8),
    });
  } catch (error) {
    console.error("Admin Dashboard Summary Error:", error);
    return res.status(500).json({ success: false, message: "Failed to load dashboard summary" });
  }
};

const salesForYear = (monthlyRevenue, selectedYear) => {
  const totals = new Map(monthlyRevenue.map((item) => [item._id, item.revenue]));
  return Array.from({ length: 12 }, (_, month) => ({
    name: new Date(selectedYear, month, 1).toLocaleString("en", { month: "short" }),
    revenue: totals.get(month + 1) || 0,
  }));
};

module.exports = { getAdminDashboardSummary };
