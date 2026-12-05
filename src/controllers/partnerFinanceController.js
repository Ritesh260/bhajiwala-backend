const mongoose = require("mongoose");
const PartnerEarning = require("../models/PartnerEarning");
const PartnerPayout = require("../models/PartnerPayout");
const CODSettlement = require("../models/CODSettlement");
const DeliveryPartner = require("../models/DeliveryPartner");
const Order = require("../models/Order");
const Refund = require("../models/Refund");
const { getEarningConfiguration, getLocalPeriodBounds } = require("../utils/partnerFinance");

const partnerIdFrom = (req) => req.deliveryPartner?._id;
const maskedNumber = (value) => value ? `••••${String(value).slice(-4)}` : "";

exports.getPartnerFinancialSummary = async (req, res) => {
  try {
    const partnerId = partnerIdFrom(req);
    const now = new Date();
    const configuration = await getEarningConfiguration();
    const periods = getLocalPeriodBounds(now, configuration.timezone);
    const [earningTotals, todayTotals, weekMonthTotals, lifetimeBreakdown, deliveries, payouts, payoutTotals, cod] = await Promise.all([
      PartnerEarning.aggregate([
        { $match: { deliveryPartner: partnerId } },
        { $group: { _id: "$earningStatus", amount: { $sum: "$netEarning" }, available: { $sum: { $subtract: ["$netEarning", { $add: [{ $ifNull: ["$reservedAmount", 0] }, { $ifNull: ["$paidAmount", 0] }] }] } }, reserved: { $sum: { $ifNull: ["$reservedAmount", 0] } }, paid: { $sum: { $ifNull: ["$paidAmount", 0] } }, count: { $sum: 1 } } },
      ]),
      PartnerEarning.aggregate([
        { $match: { deliveryPartner: partnerId, earningDate: { $gte: periods.today, $lt: periods.tomorrow } } },
        { $group: { _id: null, amount: { $sum: "$netEarning" }, deliveries: { $sum: 1 }, base: { $sum: "$baseEarning" }, distance: { $sum: "$distanceBonus" }, weight: { $sum: "$weightBonus" }, peak: { $sum: "$peakHourBonus" }, incentives: { $sum: "$incentiveBonus" } } },
      ]),
      PartnerEarning.aggregate([
        { $match: { deliveryPartner: partnerId, earningDate: { $gte: periods.month, $lt: periods.tomorrow } } },
        { $group: { _id: null, month: { $sum: "$netEarning" }, week: { $sum: { $cond: [{ $gte: ["$earningDate", periods.week] }, "$netEarning", 0] } } } },
      ]),
      PartnerEarning.aggregate([
        { $match: { deliveryPartner: partnerId } },
        { $group: { _id: null, base: { $sum: "$baseEarning" }, distance: { $sum: "$distanceBonus" }, weight: { $sum: "$weightBonus" }, peak: { $sum: "$peakHourBonus" }, incentives: { $sum: "$incentiveBonus" } } },
      ]),
      Order.countDocuments({ "deliveryPartner.partnerId": partnerId, orderStatus: "Delivered" }),
      PartnerPayout.find({ deliveryPartner: partnerId }).sort({ createdAt: -1 }).limit(10).lean(),
      PartnerPayout.aggregate([{ $match: { deliveryPartner: partnerId } }, { $group: { _id: "$status", amount: { $sum: "$amount" } } }]),
      CODSettlement.aggregate([
        { $match: { deliveryPartner: partnerId } },
        { $group: { _id: null, collected: { $sum: "$cashCollected" }, remitted: { $sum: "$amountRemitted" }, outstanding: { $sum: { $subtract: ["$amountToRemit", "$amountRemitted"] } } } },
      ]),
    ]);
    const totals = Object.fromEntries(earningTotals.map((row) => [row._id, row]));
    const summary = todayTotals[0] || {};
    const periodsTotal = weekMonthTotals[0] || {};
    const payoutAmounts = Object.fromEntries(payoutTotals.map((row) => [row._id, row.amount]));
    return res.json({ success: true, summary: {
      todayEarnings: summary.amount || 0,
      weekEarnings: periodsTotal.week || 0,
      monthEarnings: periodsTotal.month || 0,
      todayDeliveries: summary.deliveries || 0,
      totalDeliveries: deliveries,
      totalEarnings: (totals.Available?.amount || 0) + (totals.Reserved?.amount || 0) + (totals.Paid?.amount || 0),
      availableBalance: Object.values(totals).reduce((sum, row) => sum + Number(row.available || 0), 0),
      pendingBalance: Object.values(totals).reduce((sum, row) => sum + Number(row.reserved || 0), 0),
      paidAmount: Object.values(totals).reduce((sum, row) => sum + Number(row.paid || 0), 0),
      totalWithdrawals: Number(payoutAmounts.Paid || 0),
      payoutSchedule: configuration.payoutSchedule || "manual",
      nextPayoutDate: null,
      todayBreakdown: { base: summary.base || 0, distance: summary.distance || 0, weight: summary.weight || 0, peak: summary.peak || 0, incentives: summary.incentives || 0 },
      lifetimeBreakdown: lifetimeBreakdown[0] || { base: 0, distance: 0, weight: 0, peak: 0, incentives: 0 },
      cod: cod[0] || { collected: 0, remitted: 0, outstanding: 0 },
      payouts,
    } });
  } catch (error) {
    console.error("Partner financial summary error:", error);
    return res.status(500).json({ success: false, message: "Unable to load financial summary" });
  }
};

exports.getPartnerEarnings = async (req, res) => {
  try {
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 20));
    const filter = { deliveryPartner: partnerIdFrom(req) };
    if (req.query.from || req.query.to) filter.earningDate = {};
    if (req.query.from) filter.earningDate.$gte = new Date(req.query.from);
    if (req.query.to) filter.earningDate.$lte = new Date(req.query.to);
    const [earnings, total] = await Promise.all([
      PartnerEarning.find(filter).sort({ earningDate: -1 }).skip((page - 1) * limit).limit(limit).lean(),
      PartnerEarning.countDocuments(filter),
    ]);
    return res.json({ success: true, earnings, page, pages: Math.ceil(total / limit), total });
  } catch (error) {
    console.error("Partner earnings error:", error);
    return res.status(500).json({ success: false, message: "Unable to load earning history" });
  }
};

exports.getPartnerDeliveryHistory = async (req, res) => {
  try {
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 20));
    const filter = { "deliveryPartner.partnerId": partnerIdFrom(req) };
    if (req.query.status && ["Delivered", "Cancelled"].includes(req.query.status)) filter.orderStatus = req.query.status;
    if (req.query.search) filter.$or = [
      { orderNumber: new RegExp(String(req.query.search).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i") },
      { "deliveryAddress.fullName": new RegExp(String(req.query.search).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i") },
    ];
    const [orders, total] = await Promise.all([
      Order.find(filter).select("orderNumber orderStatus statusHistory deliveryAddress totalAmount paymentMethod paymentStatus deliveredAt cancelledAt cancellation createdAt").populate("user", "name").sort({ updatedAt: -1 }).skip((page - 1) * limit).limit(limit).lean(),
      Order.countDocuments(filter),
    ]);
    return res.json({ success: true, orders, page, pages: Math.ceil(total / limit), total });
  } catch (error) {
    console.error("Partner delivery history error:", error);
    return res.status(500).json({ success: false, message: "Unable to load delivery history" });
  }
};

exports.getPartnerNotifications = async (req, res) => {
  try {
    const partnerId = partnerIdFrom(req);
    const [orders, earnings, payouts, issues] = await Promise.all([
      Order.find({ "deliveryPartner.partnerId": partnerId }).select("orderNumber orderStatus statusHistory createdAt updatedAt").sort({ updatedAt: -1 }).limit(20).lean(),
      PartnerEarning.find({ deliveryPartner: partnerId }).select("orderNumber netEarning earningDate").sort({ earningDate: -1 }).limit(10).lean(),
      PartnerPayout.find({ deliveryPartner: partnerId }).select("amount status reason updatedAt").sort({ updatedAt: -1 }).limit(10).lean(),
      Order.find({ "deliveryIssueReports.partner": partnerId }).select("orderNumber deliveryIssueReports").sort({ updatedAt: -1 }).limit(10).lean(),
    ]);
    const notifications = [];
    for (const order of orders) {
      for (const event of order.statusHistory || []) notifications.push({ id: `order-${order._id}-${new Date(event.updatedAt).getTime()}`, title: `Order ${String(event.status).toLowerCase()}`, message: `${order.orderNumber}: ${event.note || event.status}`, createdAt: event.updatedAt, type: "order" });
    }
    for (const earning of earnings) notifications.push({ id: `earning-${earning._id}`, title: "Delivery earning credited", message: `${earning.orderNumber}: ₹${earning.netEarning}`, createdAt: earning.earningDate, type: "wallet" });
    for (const payout of payouts) notifications.push({ id: `payout-${payout._id}`, title: `Payout ${String(payout.status).toLowerCase()}`, message: `₹${payout.amount}${payout.reason ? `: ${payout.reason}` : ""}`, createdAt: payout.updatedAt, type: "wallet" });
    for (const order of issues) for (const issue of order.deliveryIssueReports || []) if (String(issue.partner) === String(partnerId)) notifications.push({ id: `issue-${issue._id}`, title: "Delivery issue update", message: `${order.orderNumber}: ${issue.issue} (${issue.status})`, createdAt: issue.createdAt, type: "order" });
    notifications.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    return res.json({ success: true, notifications: notifications.slice(0, 50) });
  } catch (error) {
    console.error("Partner notifications error:", error);
    return res.status(500).json({ success: false, message: "Unable to load notifications" });
  }
};

exports.requestPartnerPayout = async (req, res) => {
  const session = await mongoose.startSession();
  try {
    const amount = Number(req.body.amount);
    if (!Number.isFinite(amount) || amount <= 0) return res.status(400).json({ success: false, message: "Enter a valid payout amount" });
    const partner = await DeliveryPartner.findById(partnerIdFrom(req)).select("accountHolder accountNumber ifscCode bankName bankVerificationStatus");
    if (!partner?.accountNumber || !partner.ifscCode) return res.status(400).json({ success: false, message: "Complete your bank details before requesting a payout" });
    if (partner.bankVerificationStatus !== "verified") return res.status(400).json({ success: false, message: "Your bank details must be verified by admin before requesting a payout" });
    const config = await getEarningConfiguration();
    if (amount < config.minimumPayout) return res.status(400).json({ success: false, message: `Minimum payout is ₹${config.minimumPayout}` });
    if (config.maximumPayout > 0 && amount > config.maximumPayout) return res.status(400).json({ success: false, message: `Maximum payout is ₹${config.maximumPayout}` });
    let payout;
    await session.withTransaction(async () => {
      const eligible = await PartnerEarning.find({ deliveryPartner: partner._id, earningStatus: { $nin: ["Paid", "Reversed"] } }).sort({ earningDate: 1, _id: 1 }).session(session);
      let reserved = 0; const allocations = [];
      for (const earning of eligible) {
        const available = Math.max(0, Number(earning.netEarning) - Number(earning.reservedAmount || 0) - Number(earning.paidAmount || 0));
        const allocation = Math.min(available, Math.round((amount - reserved) * 100) / 100);
        if (allocation <= 0) continue;
        const result = await PartnerEarning.updateOne(
          { _id: earning._id, $expr: { $lte: [{ $add: [{ $ifNull: ["$reservedAmount", 0] }, { $ifNull: ["$paidAmount", 0] }, allocation] }, "$netEarning"] } },
          { $inc: { reservedAmount: allocation } }, { session }
        );
        if (result.modifiedCount) { reserved = Math.round((reserved + allocation) * 100) / 100; allocations.push({ earning: earning._id, amount: allocation }); }
        if (reserved >= amount) break;
      }
      if (reserved !== amount) throw Object.assign(new Error("Payout amount exceeds available delivered earnings"), { statusCode: 400 });
      [payout] = await PartnerPayout.create([{
        deliveryPartner: partner._id, amount, allocations, earningIds: allocations.map((row) => row.earning),
        bankSnapshot: { accountHolder: partner.accountHolder, bankName: partner.bankName, maskedAccountNumber: maskedNumber(partner.accountNumber), ifscCode: partner.ifscCode, verificationStatus: partner.bankVerificationStatus },
      }], { session });
    });
    req.app.get("io")?.to("admin").emit("admin:payout-requested", { payoutId: payout._id, amount, deliveryPartner: partner._id });
    return res.status(201).json({ success: true, payout });
  } catch (error) {
    console.error("Partner payout request error:", error);
    return res.status(error.statusCode || 500).json({ success: false, message: error.message || "Unable to request payout" });
  } finally { await session.endSession(); }
};

exports.getPartnerPayouts = async (req, res) => {
  const payouts = await PartnerPayout.find({ deliveryPartner: partnerIdFrom(req) }).sort({ createdAt: -1 }).lean();
  return res.json({ success: true, payouts });
};

exports.getPartnerCOD = async (req, res) => {
  const settlements = await CODSettlement.find({ deliveryPartner: partnerIdFrom(req) }).sort({ createdAt: -1 }).lean();
  const totals = settlements.reduce((acc, row) => ({ collected: acc.collected + row.cashCollected, remitted: acc.remitted + row.amountRemitted, outstanding: acc.outstanding + row.amountToRemit - row.amountRemitted }), { collected: 0, remitted: 0, outstanding: 0 });
  return res.json({ success: true, totals, settlements });
};

exports.getAdminFinancialOverview = async (req, res) => {
  try {
    const [sales, earnings, payouts, cod, refunds] = await Promise.all([
      Order.aggregate([{ $group: { _id: null, orders: { $sum: 1 }, delivered: { $sum: { $cond: [{ $eq: ["$orderStatus", "Delivered"] }, 1, 0] } }, cancelled: { $sum: { $cond: [{ $eq: ["$orderStatus", "Cancelled"] }, 1, 0] } }, grossSales: { $sum: { $cond: [{ $eq: ["$orderStatus", "Delivered"] }, "$subtotal", 0] } }, deliveryCharges: { $sum: { $cond: [{ $eq: ["$orderStatus", "Delivered"] }, "$deliveryCharge", 0] } }, discounts: { $sum: { $cond: [{ $eq: ["$orderStatus", "Delivered"] }, { $add: ["$productDiscount", "$couponDiscount"] }, 0] } }, codSales: { $sum: { $cond: [{ $and: [{ $eq: ["$orderStatus", "Delivered"] }, { $eq: ["$paymentMethod", "COD"] }, { $eq: ["$paymentStatus", "Paid"] }] }, "$totalAmount", 0] } }, onlinePaidSales: { $sum: { $cond: [{ $and: [{ $eq: ["$paymentMethod", "Online"] }, { $eq: ["$paymentStatus", "Paid"] }] }, "$totalAmount", 0] } }, pendingPayments: { $sum: { $cond: [{ $eq: ["$paymentStatus", "Pending"] }, "$totalAmount", 0] } } } }]),
      PartnerEarning.aggregate([{ $group: { _id: null, total: { $sum: "$netEarning" }, base: { $sum: "$baseEarning" }, distance: { $sum: "$distanceBonus" }, weight: { $sum: "$weightBonus" }, peak: { $sum: "$peakHourBonus" }, incentives: { $sum: "$incentiveBonus" } } }]),
      PartnerPayout.aggregate([{ $group: { _id: "$status", amount: { $sum: "$amount" }, count: { $sum: 1 } } }]),
      CODSettlement.aggregate([{ $group: { _id: null, collected: { $sum: "$cashCollected" }, remitted: { $sum: "$amountRemitted" }, outstanding: { $sum: { $subtract: ["$amountToRemit", "$amountRemitted"] } } } }]),
      Order.aggregate([{ $match: { paymentStatus: "Refunded" } }, { $group: { _id: null, amount: { $sum: "$paymentDetails.amount" }, count: { $sum: 1 } } }]),
    ]);
    return res.json({ success: true, sales: sales[0] || {}, partnerEarnings: earnings[0] || {}, payouts, cod: cod[0] || {}, refunds: refunds[0] || {}, margin: { available: false, reason: "Product cost and operating expense records are not complete for historical orders." } });
  } catch (error) {
    console.error("Admin financial overview error:", error);
    return res.status(500).json({ success: false, message: "Unable to load financial overview" });
  }
};

exports.getAdminEarningConfiguration = async (_req, res) => res.json({ success: true, configuration: await getEarningConfiguration() });

exports.updateAdminEarningConfiguration = async (req, res) => {
  const allowed = ["baseEarning", "includedDistanceKm", "extraPerKm", "weightBonusSlabs", "peakHours", "dailyTargets", "weeklyTargets", "joiningBonus", "referralBonus", "minimumPayout", "maximumPayout", "payoutSchedule", "timezone"];
  const updates = {};
  for (const key of allowed) if (req.body[key] !== undefined) updates[key] = req.body[key];
  for (const key of ["baseEarning", "includedDistanceKm", "extraPerKm", "joiningBonus", "referralBonus", "minimumPayout", "maximumPayout"]) {
    if (updates[key] !== undefined && (!Number.isFinite(Number(updates[key])) || Number(updates[key]) < 0)) return res.status(400).json({ success: false, message: `${key} must be non-negative` });
  }
  try {
    const configuration = await require("../models/EarningConfiguration").findOneAndUpdate({ key: "default" }, { $set: updates, $setOnInsert: { key: "default" } }, { upsert: true, new: true, runValidators: true, setDefaultsOnInsert: true });
    return res.json({ success: true, configuration });
  } catch (error) {
    return res.status(400).json({ success: false, message: error.message || "Invalid earning configuration" });
  }
};

exports.getAdminPayouts = async (req, res) => {
  const filter = {};
  if (req.query.status) filter.status = req.query.status;
  const payouts = await PartnerPayout.find(filter).populate("deliveryPartner", "fullName mobile").sort({ createdAt: -1 }).lean();
  return res.json({ success: true, payouts });
};

exports.updatePartnerBankVerification = async (req, res) => {
  const { status } = req.body;
  if (!["verified", "rejected"].includes(status)) return res.status(400).json({ success: false, message: "Choose verified or rejected" });
  const partner = await DeliveryPartner.findById(req.params.partnerId);
  if (!partner) return res.status(404).json({ success: false, message: "Delivery partner not found" });
  partner.bankVerificationStatus = status;
  partner.bankVerifiedAt = status === "verified" ? new Date() : null;
  await partner.save();
  return res.json({ success: true, bankVerificationStatus: partner.bankVerificationStatus, bankVerifiedAt: partner.bankVerifiedAt });
};

exports.getAdminPartnerBankAccounts = async (_req, res) => {
  const partners = await DeliveryPartner.find({ accountNumber: { $exists: true, $ne: "" } })
    .select("fullName mobile accountHolder accountNumber bankName ifscCode bankVerificationStatus bankVerifiedAt")
    .select("+accountNumber").sort({ updatedAt: -1 }).lean();
  return res.json({ success: true, bankAccounts: partners.map((partner) => ({
    _id: partner._id, fullName: partner.fullName, mobile: partner.mobile,
    accountHolder: partner.accountHolder, accountNumber: maskedNumber(partner.accountNumber),
    bankName: partner.bankName, ifscCode: partner.ifscCode,
    verificationStatus: partner.bankVerificationStatus || "pending", verifiedAt: partner.bankVerifiedAt || null,
  })) });
};

exports.updateAdminPayout = async (req, res) => {
  const session = await mongoose.startSession();
  try {
    const { action, reason = "", adminNotes = "", utr = "" } = req.body;
    let payout;
    await session.withTransaction(async () => {
      payout = await PartnerPayout.findById(req.params.id).session(session);
      if (!payout) throw Object.assign(new Error("Payout request not found"), { statusCode: 404 });
      if (action === "approve" && payout.status === "Requested") payout.status = "Approved";
      else if (action === "processing" && payout.status === "Approved") payout.status = "Processing";
      else if (["reject", "fail"].includes(action) && ["Requested", "Approved", "Processing"].includes(payout.status)) {
        payout.status = action === "reject" ? "Rejected" : "Failed";
        payout.reason = String(reason).trim();
        for (const allocation of payout.allocations) {
          const changed = await PartnerEarning.updateOne({ _id: allocation.earning, reservedAmount: { $gte: allocation.amount } }, { $inc: { reservedAmount: -allocation.amount } }, { session });
          if (!changed.modifiedCount) throw new Error("Unable to release reserved earning balance");
        }
      } else if (action === "paid" && ["Approved", "Processing"].includes(payout.status)) {
        if (String(utr).trim().length < 4) throw Object.assign(new Error("Enter the bank transfer UTR/reference before marking paid"), { statusCode: 400 });
        payout.status = "Paid"; payout.utr = String(utr).trim(); payout.paidAt = new Date();
        for (const allocation of payout.allocations) {
          const changed = await PartnerEarning.updateOne({ _id: allocation.earning, reservedAmount: { $gte: allocation.amount } }, { $inc: { reservedAmount: -allocation.amount, paidAmount: allocation.amount } }, { session });
          if (!changed.modifiedCount) throw new Error("Unable to settle reserved earning balance");
        }
      } else throw Object.assign(new Error("Invalid payout state transition"), { statusCode: 409 });
      payout.adminNotes = String(adminNotes).trim(); payout.reviewedAt = new Date(); payout.processedBy = req.admin._id;
      await payout.save({ session });
    });
    req.app.get("io")?.to(`partner:${payout.deliveryPartner}`).emit("partner:payout-updated", { payoutId: payout._id, status: payout.status, deliveryPartner: payout.deliveryPartner });
    return res.json({ success: true, payout });
  } catch (error) {
    console.error("Admin payout update error:", error);
    return res.status(error.statusCode || 500).json({ success: false, message: error.message || "Unable to update payout" });
  } finally { await session.endSession(); }
};

exports.recordCODRemittance = async (req, res) => {
  const session = await mongoose.startSession();
  try {
    const { deliveryPartnerId, amount, method, reference = "", note = "" } = req.body;
    const remittanceAmount = Number(amount);
    if (!mongoose.isValidObjectId(deliveryPartnerId) || !Number.isFinite(remittanceAmount) || remittanceAmount <= 0 || !["Cash", "Bank", "UPI"].includes(method)) return res.status(400).json({ success: false, message: "Valid partner, amount, and remittance method are required" });
    let updated = [];
    await session.withTransaction(async () => {
      const rows = await CODSettlement.find({ deliveryPartner: deliveryPartnerId, status: { $in: ["Outstanding", "Partially Settled"] } }).sort({ createdAt: 1 }).session(session);
      const available = rows.reduce((sum, row) => sum + row.amountToRemit - row.amountRemitted, 0);
      if (remittanceAmount > available) throw new Error("Remittance exceeds outstanding COD balance");
      let remaining = remittanceAmount;
      for (const row of rows) {
        if (!remaining) break;
        const due = row.amountToRemit - row.amountRemitted;
        const applied = Math.min(remaining, due);
        row.amountRemitted += applied;
        row.remittances.push({ amount: applied, method, reference: String(reference).trim(), note: String(note).trim(), recordedBy: req.admin._id });
        row.status = row.amountRemitted >= row.amountToRemit ? "Settled" : "Partially Settled";
        await row.save({ session });
        remaining -= applied;
        updated.push(row._id);
      }
    });
    req.app.get("io")?.emit("partner:cod-settlement-updated", { deliveryPartner: deliveryPartnerId });
    return res.json({ success: true, message: "COD remittance recorded", updatedSettlementIds: updated });
  } catch (error) {
    return res.status(400).json({ success: false, message: error.message || "Unable to record COD remittance" });
  } finally { await session.endSession(); }
};

exports.getAdminCODSettlements = async (req, res) => {
  const filter = {};
  if (req.query.deliveryPartnerId && mongoose.isValidObjectId(req.query.deliveryPartnerId)) filter.deliveryPartner = req.query.deliveryPartnerId;
  if (req.query.status) filter.status = req.query.status;
  const [settlements, summary] = await Promise.all([
    CODSettlement.find(filter).populate("deliveryPartner", "fullName mobile").sort({ createdAt: -1 }).limit(500).lean(),
    CODSettlement.aggregate([{ $match: filter }, { $group: { _id: null, collected: { $sum: "$cashCollected" }, remitted: { $sum: "$amountRemitted" }, outstanding: { $sum: { $subtract: ["$amountToRemit", "$amountRemitted"] } } } }]),
  ]);
  return res.json({ success: true, settlements, summary: summary[0] || {} });
};

exports.getAdminPartnerEarnings = async (req, res) => {
  const filter = {};
  if (req.query.deliveryPartnerId && mongoose.isValidObjectId(req.query.deliveryPartnerId)) filter.deliveryPartner = req.query.deliveryPartnerId;
  const earnings = await PartnerEarning.find(filter).populate("deliveryPartner", "fullName mobile").sort({ earningDate: -1 }).limit(500).lean();
  return res.json({ success: true, earnings });
};

exports.getPartnerBankDetails = async (req, res) => {
  const partner = await DeliveryPartner.findById(partnerIdFrom(req)).select("accountHolder accountNumber ifscCode bankName bankVerificationStatus bankVerifiedAt").select("+accountNumber").lean();
  if (!partner) return res.status(404).json({ success: false, message: "Delivery partner not found" });
  return res.json({ success: true, bankDetails: {
    accountHolder: partner.accountHolder,
    accountNumber: maskedNumber(partner.accountNumber),
    ifscCode: partner.ifscCode,
    bankName: partner.bankName,
    verificationStatus: partner.bankVerificationStatus || "pending",
    verifiedAt: partner.bankVerifiedAt || null,
  } });
};

exports.updatePartnerBankDetails = async (req, res) => {
  const { accountHolder, accountNumber, ifscCode, bankName } = req.body;
  const normalizedAccount = String(accountNumber || "").replace(/\s/g, "");
  const normalizedIfsc = String(ifscCode || "").trim().toUpperCase();
  if (!String(accountHolder || "").trim() || !/^\d{8,20}$/.test(normalizedAccount) || !/^[A-Z]{4}0[A-Z0-9]{6}$/.test(normalizedIfsc) || !String(bankName || "").trim()) {
    return res.status(400).json({ success: false, message: "Enter a valid account holder, 8–20 digit account number, IFSC code, and bank name" });
  }
  const partner = await DeliveryPartner.findById(partnerIdFrom(req)).select("+accountNumber");
  partner.accountHolder = String(accountHolder).trim();
  partner.accountNumber = normalizedAccount;
  partner.ifscCode = normalizedIfsc;
  partner.bankName = String(bankName).trim();
  partner.bankVerificationStatus = "pending";
  partner.bankVerifiedAt = null;
  await partner.save();
  return res.json({ success: true, message: "Bank details saved and queued for verification", bankDetails: { accountHolder: partner.accountHolder, accountNumber: maskedNumber(partner.accountNumber), ifscCode: partner.ifscCode, bankName: partner.bankName, verificationStatus: partner.bankVerificationStatus } });
};

exports.reportDeliveryIssue = async (req, res) => {
  const { issue, details = "" } = req.body;
  const allowed = ["Customer unavailable", "Wrong address", "Vehicle issue", "Unable to deliver", "Other"];
  if (!allowed.includes(issue) || String(details).length > 1000) return res.status(400).json({ success: false, message: "Choose a valid issue and keep details under 1000 characters" });
  const order = await Order.findOne({ _id: req.params.id, "deliveryPartner.partnerId": partnerIdFrom(req), orderStatus: { $nin: ["Delivered", "Cancelled"] } });
  if (!order) return res.status(404).json({ success: false, message: "Active order not found" });
  order.deliveryIssueReports.push({ partner: partnerIdFrom(req), issue, details: String(details).trim() });
  await order.save();
  req.app.get("io")?.to("admin").emit("admin:delivery-issue-reported", { orderId: order._id, orderNumber: order.orderNumber, issue });
  return res.status(201).json({ success: true, message: "Issue sent to admin for review" });
};

exports.getAdminDeliveryIssues = async (_req, res) => {
  const orders = await Order.find({ "deliveryIssueReports.status": { $in: ["Open", "Reviewed"] } })
    .select("orderNumber orderStatus deliveryIssueReports deliveryPartner")
    .populate("deliveryPartner.partnerId", "fullName mobile")
    .sort({ updatedAt: -1 }).limit(300).lean();
  const issues = orders.flatMap((order) => (order.deliveryIssueReports || []).filter((issue) => issue.status !== "Resolved").map((issue) => ({ ...issue, orderId: order._id, orderNumber: order.orderNumber, orderStatus: order.orderStatus, partner: issue.partner || order.deliveryPartner?.partnerId })));
  return res.json({ success: true, issues });
};

exports.resolveDeliveryIssue = async (req, res) => {
  const order = await Order.findById(req.params.orderId);
  if (!order) return res.status(404).json({ success: false, message: "Order not found" });
  const issue = order.deliveryIssueReports.id(req.params.issueId);
  if (!issue) return res.status(404).json({ success: false, message: "Delivery issue not found" });
  issue.status = "Resolved";
  await order.save();
  req.app.get("io")?.to(`partner:${issue.partner}`).emit("partner:delivery-issue-updated", { orderId: order._id, issueId: issue._id, status: issue.status });
  return res.json({ success: true, issue });
};

exports.getAdminRefunds = async (req, res) => {
  const filter = {};
  if (req.query.status) filter.status = req.query.status;
  const refunds = await Refund.find(filter).populate("customer", "name email phone").sort({ createdAt: -1 }).limit(300).lean();
  return res.json({ success: true, refunds });
};

exports.updateAdminRefund = async (req, res) => {
  const session = await mongoose.startSession();
  try {
    const { action, reason = "", adminNotes = "", gatewayReference = "" } = req.body;
    const transitions = { approve: ["Requested", "Approved"], reject: ["Requested", "Rejected"], processing: ["Approved", "Processing"], refunded: ["Processing", "Refunded"], fail: ["Processing", "Failed"] };
    const transition = transitions[action];
    if (!transition) return res.status(400).json({ success: false, message: "Invalid refund action" });
    if (action === "refunded" && String(gatewayReference).trim().length < 3) return res.status(400).json({ success: false, message: "A confirmed gateway refund reference is required" });
    let refund; let previous;
    await session.withTransaction(async () => {
      refund = await Refund.findById(req.params.id).session(session);
      if (!refund) throw Object.assign(new Error("Refund request not found"), { statusCode: 404 });
      if (refund.status !== transition[0]) throw Object.assign(new Error("Invalid refund state transition"), { statusCode: 409 });
      previous = refund.status;
      refund.status = transition[1];
      refund.adminNotes = String(adminNotes).trim();
      if (reason) refund.reason = `${refund.reason}\nAdmin: ${String(reason).trim()}`;
      if (action === "refunded") refund.gatewayReference = String(gatewayReference).trim();
      refund.history.push({ status: refund.status, note: refund.adminNotes || String(reason).trim(), updatedBy: req.admin._id });
      await refund.save({ session });
      if (action === "refunded") {
        const order = await Order.findOne({ _id: refund.order, paymentStatus: { $ne: "Refunded" } }).session(session);
        if (!order) throw Object.assign(new Error("Order is missing or already refunded"), { statusCode: 409 });
        order.paymentStatus = "Refunded";
        order.paymentDetails.refundId = refund.gatewayReference;
        order.paymentDetails.refundedAt = new Date();
        order.paymentHistory.push({ paymentMethod: order.paymentMethod, paymentStatus: "Refunded", amount: refund.amount, transactionId: refund.gatewayReference, note: "Refund transfer confirmed", updatedBy: req.admin._id });
        await order.save({ session });
      }
    });
    req.app.get("io")?.to(`order:${refund.order}`).emit("order:refund-updated", { orderId: refund.order, refundId: refund._id, status: refund.status });
    return res.json({ success: true, refund, previousStatus: previous });
  } catch (error) {
    return res.status(error.statusCode || 500).json({ success: false, message: error.message || "Unable to update refund" });
  } finally { await session.endSession(); }
};

exports.requestOrderRefund = async (req, res) => {
  const reason = String(req.body.reason || "").trim();
  if (reason.length < 3 || reason.length > 500) return res.status(400).json({ success: false, message: "Provide a refund reason between 3 and 500 characters" });
  const order = await Order.findOne({ _id: req.params.id, user: req.user.id });
  if (!order) return res.status(404).json({ success: false, message: "Order not found" });
  if (!(["Delivered", "Cancelled"].includes(order.orderStatus)) || order.paymentStatus !== "Paid") return res.status(400).json({ success: false, message: "Only paid delivered or cancelled orders can be submitted for refund review" });
  try {
    const existing = await Refund.findOne({ order: order._id });
    if (existing) return res.status(409).json({ success: false, message: "A refund request already exists for this order", refund: existing });
    const refund = await Refund.create({ order: order._id, orderNumber: order.orderNumber, customer: req.user.id, requestedBy: req.user.id, reason, amount: order.totalAmount, history: [{ status: "Requested", note: reason, updatedBy: req.user.id }] });
    req.app.get("io")?.to("admin").emit("admin:refund-requested", { orderId: order._id, refundId: refund._id, orderNumber: order.orderNumber });
    return res.status(201).json({ success: true, refund });
  } catch (error) {
    if (error.code === 11000) return res.status(409).json({ success: false, message: "A refund request already exists for this order" });
    throw error;
  }
};
