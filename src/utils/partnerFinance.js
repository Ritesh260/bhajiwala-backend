const Order = require("../models/Order");
const PartnerEarning = require("../models/PartnerEarning");
const EarningConfiguration = require("../models/EarningConfiguration");

const getEarningConfiguration = async () => EarningConfiguration.findOneAndUpdate(
  { key: "default" },
  { $setOnInsert: { key: "default" } },
  { upsert: true, new: true, setDefaultsOnInsert: true }
);

const localParts = (date, timezone) => {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone || "Asia/Kolkata",
    year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
  }).formatToParts(date);
  return Object.fromEntries(parts.map(({ type, value }) => [type, value]));
};

const localMidnightUtc = (year, month, day, timezone) => {
  const targetUtc = Date.UTC(year, month - 1, day, 0, 0, 0);
  const converted = localParts(new Date(targetUtc), timezone);
  const localClockAtCandidate = Date.UTC(Number(converted.year), Number(converted.month) - 1, Number(converted.day), Number(converted.hour), Number(converted.minute), Number(converted.second));
  return new Date(targetUtc - (localClockAtCandidate - targetUtc));
};

const getLocalPeriodBounds = (date, timezone) => {
  const parts = localParts(date, timezone);
  const year = Number(parts.year); const month = Number(parts.month); const day = Number(parts.day);
  const today = localMidnightUtc(year, month, day, timezone);
  const tomorrow = new Date(today.getTime() + 86400000);
  const weekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  const week = new Date(today); week.setUTCDate(week.getUTCDate() - ((weekday + 6) % 7));
  const monthStart = localMidnightUtc(year, month, 1, timezone);
  return { today, tomorrow, week, month: monthStart };
};

const createPartnerEarning = async (order, partnerId) => {
  const config = await getEarningConfiguration();
  const earningDate = order.deliveredAt || new Date();
  const parts = localParts(earningDate, config.timezone);
  const localMinute = Number(parts.hour) * 60 + Number(parts.minute);
  const peakHourBonus = (config.peakHours || []).reduce((total, slot) => {
    const toMinute = (value) => {
      const [hour, minute = 0] = String(value || "").split(":").map(Number);
      return Number.isFinite(hour) && Number.isFinite(minute) && hour >= 0 && hour < 24 && minute >= 0 && minute < 60 ? hour * 60 + minute : NaN;
    };
    const start = toMinute(slot.start);
    const end = toMinute(slot.end);
    const eligible = Number.isFinite(start) && Number.isFinite(end)
      && (start <= end ? localMinute >= start && localMinute < end : localMinute >= start || localMinute < end);
    return total + (eligible ? Number(slot.bonus || 0) : 0);
  }, 0);

  const dayStart = localMidnightUtc(Number(parts.year), Number(parts.month), Number(parts.day), config.timezone);
  const nextDay = new Date(dayStart.getTime() + 86400000);
  const dayCount = await Order.countDocuments({
    "deliveryPartner.partnerId": partnerId,
    orderStatus: "Delivered",
    deliveredAt: { $gte: dayStart, $lt: nextDay, $ne: earningDate },
  });
  const dailyTarget = (config.dailyTargets || []).find((target) => Number(target.deliveries) === dayCount + 1);

  const weekday = new Date(Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day))).getUTCDay();
  const weekStart = new Date(dayStart);
  weekStart.setUTCDate(weekStart.getUTCDate() - ((weekday + 6) % 7));
  const weekCount = await Order.countDocuments({
    "deliveryPartner.partnerId": partnerId,
    orderStatus: "Delivered",
    deliveredAt: { $gte: weekStart, $lt: nextDay, $ne: earningDate },
  });
  const weeklyTarget = (config.weeklyTargets || []).find((target) => Number(target.deliveries) === weekCount + 1);

  const baseEarning = Number(config.baseEarning || 0);
  const incentiveBonus = Number(dailyTarget?.bonus || 0) + Number(weeklyTarget?.bonus || 0);
  const distanceBonus = 0;
  const weightBonus = 0;
  const grossEarning = baseEarning + distanceBonus + weightBonus + peakHourBonus + incentiveBonus;

  const earningFields = {
      order: order._id,
      orderNumber: order.orderNumber,
      deliveryPartner: partnerId,
      baseEarning,
      distanceKm: null,
      distanceMethod: "unavailable",
      distanceRate: Number(config.extraPerKm || 0),
      distanceBonus,
      weightBonus,
      peakHourBonus,
      incentiveBonus,
      grossEarning,
      adjustment: 0,
      netEarning: grossEarning,
      earningDate,
      earningStatus: "Available",
      calculation: {
        configurationId: config._id,
        includedDistanceKm: config.includedDistanceKm,
        distanceMethod: "unavailable; no verified route distance is stored",
        weightMethod: "unavailable; products have no weight field",
        peakTimezone: config.timezone,
        dailyTarget: dailyTarget ? { deliveries: dailyTarget.deliveries, bonus: dailyTarget.bonus } : null,
        weeklyTarget: weeklyTarget ? { deliveries: weeklyTarget.deliveries, bonus: weeklyTarget.bonus } : null,
      },
    };
  try {
    return await PartnerEarning.findOneAndUpdate(
      { order: order._id, deliveryPartner: partnerId },
      { $setOnInsert: earningFields },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );
  } catch (error) {
    if (error.code === 11000) return PartnerEarning.findOne({ order: order._id, deliveryPartner: partnerId });
    throw error;
  }
};

module.exports = { getEarningConfiguration, createPartnerEarning, getLocalPeriodBounds };
