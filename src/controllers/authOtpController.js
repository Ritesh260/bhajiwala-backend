const crypto = require("crypto");
const jwt = require("jsonwebtoken");
const User = require("../models/User");
const DeliveryPartner = require("../models/DeliveryPartner");
const AuthOtp = require("../models/AuthOtp");
const AuthRateLimit = require("../models/AuthRateLimit");
const sendEmail = require("../utils/sendEmail");
const otpEmail = require("../templates/emails/otpEmail");
const customerWelcomeEmail = require("../templates/emails/customerWelcomeEmail");
const partnerLoginEmail = require("../templates/emails/loginEmail");

const PHONE_RE = /^[6-9]\d{9}$/;
const OTP_TTL_MS = 5 * 60 * 1000;
const RESEND_MS = 60 * 1000;
const RATE_WINDOW_MS = 15 * 60 * 1000;
const GENERIC_REQUEST = "A verification code has been sent to your registered email address.";
const GENERIC_VERIFY = "The code is invalid or expired. Request a new code and try again.";

const hash = (value) => crypto.createHmac("sha256", process.env.JWT_USER_SECRET).update(value).digest("hex");
const hashOtp = (otp, phone, purpose) => hash(`${purpose}:${phone}:${otp}`);
const otpMatches = (otp, phone, purpose, storedHash) => {
  const candidate = Buffer.from(hashOtp(otp, phone, purpose), "hex");
  const stored = Buffer.from(storedHash || "", "hex");
  return candidate.length === stored.length && crypto.timingSafeEqual(candidate, stored);
};
const generateToken = (userId) => jwt.sign({ id: userId }, process.env.JWT_USER_SECRET, { expiresIn: "7d" });
const generatePartnerToken = (partner) => jwt.sign({ id: partner._id, role: "deliveryPartner" }, process.env.JWT_SECRET, { expiresIn: "7d" });
const publicUser = (user) => ({ _id: user._id, name: user.name, email: user.email, phone: user.phone, role: user.role });
const validPhone = (phone) => typeof phone === "string" && PHONE_RE.test(phone);
const validEmail = (email) => typeof email === "string" && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
const getIp = (req) => req.ip || req.socket?.remoteAddress || "unknown";
const maskEmail = (email = "") => {
  const [local, domain] = email.split("@");
  if (!local || !domain) return "";
  return `${local.slice(0, 1)}${"*".repeat(Math.max(2, Math.min(local.length - 1, 6)))}@${domain}`;
};

async function sendCustomerFirstLoginEmail(user) {
  const now = new Date();
  const claim = await User.findOneAndUpdate(
    {
      _id: user._id,
      firstLoginEmailSentAt: null,
      $or: [
        { firstLoginEmailClaimedAt: null },
        { firstLoginEmailClaimedAt: { $lt: new Date(now.getTime() - 10 * 60 * 1000) } },
      ],
    },
    { $set: { firstLoginEmailClaimedAt: now } },
    { new: true }
  ).select("name email");

  if (!claim) return;
  try {
    const result = await sendEmail({ to: claim.email, ...customerWelcomeEmail({ name: claim.name }) });
    if (result?.success) {
      await User.updateOne(
        { _id: claim._id, firstLoginEmailClaimedAt: now },
        { $set: { firstLoginEmailSentAt: new Date() }, $unset: { firstLoginEmailClaimedAt: 1 } }
      );
    } else {
      await User.updateOne({ _id: claim._id, firstLoginEmailClaimedAt: now }, { $unset: { firstLoginEmailClaimedAt: 1 } });
    }
  } catch (error) {
    await User.updateOne({ _id: claim._id, firstLoginEmailClaimedAt: now }, { $unset: { firstLoginEmailClaimedAt: 1 } });
    console.error("Customer welcome email failed:", error.message);
  }
}

async function enforceRateLimit(scope, value, maximum) {
  const now = Date.now();
  const windowId = Math.floor(now / RATE_WINDOW_MS);
  const key = `${scope}:${hash(`${value}:${windowId}`)}`;
  const expiresAt = new Date((windowId + 1) * RATE_WINDOW_MS + 60_000);
  let row;
  try {
    row = await AuthRateLimit.findOneAndUpdate(
      { key },
      { $inc: { count: 1 }, $setOnInsert: { expiresAt } },
      { new: true, upsert: true, setDefaultsOnInsert: true }
    );
  } catch (error) {
    if (error.code !== 11000) throw error;
    row = await AuthRateLimit.findOneAndUpdate({ key }, { $inc: { count: 1 } }, { new: true });
  }
  return row.count <= maximum;
}

async function allowedRequest(phone, req) {
  const [phoneAllowed, ipAllowed] = await Promise.all([
    enforceRateLimit("phone", phone, 5),
    enforceRateLimit("ip", getIp(req), 20),
  ]);
  return phoneAllowed && ipAllowed;
}

async function allowedVerification(phone, req) {
  const [phoneAllowed, ipAllowed] = await Promise.all([
    enforceRateLimit("otp-verify-phone", phone, 10),
    enforceRateLimit("otp-verify-ip", getIp(req), 20),
  ]);
  return phoneAllowed && ipAllowed;
}

async function issueOtp(identifier, purpose, req, registrationEmail = "") {
  let account;
  let phone;
  let email;
  let name;

  if (purpose === "registration") {
    phone = String(identifier || "").trim();
    email = String(registrationEmail || "").trim().toLowerCase();
    if (!validPhone(phone)) return { status: 400, message: "Enter a valid 10-digit Indian mobile number." };
    if (!validEmail(email)) return { status: 400, message: "Enter a valid email address." };
    if (await User.exists({ $or: [{ phone }, { email }] })) {
      return { status: 409, message: "This mobile number or email is already registered. Please login." };
    }
    name = "BhajiWala customer";
  } else if (purpose === "partner-login") {
    const value = String(identifier || "").trim();
    const query = value.includes("@")
      ? (validEmail(value) ? { email: value.toLowerCase() } : null)
      : (validPhone(value) ? { mobile: value } : null);
    if (!query) return { status: 400, message: "Enter your registered mobile number or email address." };
    account = await DeliveryPartner.findOne(query).select("_id fullName mobile email isActive");
    if (!account) return { status: 404, message: "No delivery partner account was found for those details." };
    if (!account.isActive) return { status: 403, message: "This delivery partner account is inactive." };
    phone = account.mobile;
    email = String(account.email || "").trim().toLowerCase();
    name = account.fullName;
  } else {
    phone = String(identifier || "").trim();
    if (!validPhone(phone)) return { status: 400, message: "Enter a valid 10-digit Indian mobile number." };
    account = await User.findOne({ phone, role: "customer" }).select("_id name email role isActive");
    if (!account) return { status: 404, message: "No customer account is registered with this mobile number." };
    if (!account.isActive) return { status: 403, message: "This customer account is inactive." };
    email = String(account.email || "").trim().toLowerCase();
    name = account.name;
  }

  if (!validEmail(email)) return { status: 422, message: "No valid email address is registered for this account. Contact support." };
  if (!(await allowedRequest(phone, req))) return { throttled: true };

  const existingChallenge = await AuthOtp.findOne({ phone, purpose, channel: "email" });
  if (existingChallenge && Date.now() - existingChallenge.lastSentAt.getTime() < RESEND_MS) {
    return { cooldown: true, retryAfterSeconds: Math.ceil((RESEND_MS - (Date.now() - existingChallenge.lastSentAt.getTime())) / 1000) };
  }

  const otp = crypto.randomInt(0, 1_000_000).toString().padStart(6, "0");
  const values = {
    phone,
    purpose,
    channel: "email",
    email,
    otpHash: hashOtp(otp, phone, purpose),
    expiresAt: new Date(Date.now() + OTP_TTL_MS),
    lastSentAt: new Date(),
    attempts: 0,
    ipHash: hash(getIp(req)),
  };

  // Replacing the challenge invalidates any previously issued code.
  await AuthOtp.findOneAndUpdate({ phone, purpose }, { $set: values }, { upsert: true, new: true, setDefaultsOnInsert: true });
  try {
    const result = await sendEmail({
      to: email,
      ...otpEmail({ name, otp, audience: purpose === "partner-login" ? "delivery partner" : "customer" }),
    });
    if (!result?.success) throw new Error("Email OTP delivery failed");
    return { sent: true, maskedEmail: maskEmail(email) };
  } catch {
    await AuthOtp.deleteOne({ phone, purpose, otpHash: values.otpHash });
    return { deliveryFailed: true };
  }
}

function sendRequestResult(res, result) {
  if (result.status) return res.status(result.status).json({ success: false, message: result.message });
  if (result.throttled) return res.status(429).json({ success: false, message: "Too many requests. Please try again later." });
  if (result.cooldown) return res.status(429).json({ success: false, message: "Please wait before requesting another code.", retryAfterSeconds: result.retryAfterSeconds });
  if (result.deliveryFailed) return res.status(503).json({ success: false, message: "We could not send the verification email. Please try again later." });
  return res.status(200).json({ success: true, message: GENERIC_REQUEST, maskedEmail: result.maskedEmail });
}

exports.requestLoginOtp = async (req, res) => {
  try { return sendRequestResult(res, await issueOtp(req.body?.phone, "login", req)); }
  catch (error) {
    console.error("Customer OTP request failed:", error.message);
    return res.status(500).json({ success: false, message: "Unable to process this request. Please try again." });
  }
};

exports.resendLoginOtp = exports.requestLoginOtp;

exports.verifyLoginOtp = async (req, res) => {
  try {
    const { phone, otp } = req.body || {};
    if (!validPhone(phone) || typeof otp !== "string" || !/^\d{6}$/.test(otp)) return res.status(400).json({ success: false, message: GENERIC_VERIFY });
    if (!(await allowedVerification(phone, req))) return res.status(429).json({ success: false, message: "Too many attempts. Please request a new code later." });
    const user = await User.findOne({ phone, role: "customer" });
    if (!user || !user.isActive) return res.status(400).json({ success: false, message: GENERIC_VERIFY });
    const challenge = await AuthOtp.findOne({ phone, purpose: "login", channel: "email" }).select("+otpHash");
    if (!challenge || challenge.expiresAt <= new Date()) return res.status(400).json({ success: false, message: GENERIC_VERIFY });
    if (challenge.email !== String(user.email || "").trim().toLowerCase()) {
      await AuthOtp.deleteOne({ _id: challenge._id });
      return res.status(400).json({ success: false, message: "The registered email has changed. Request a new code." });
    }
    if (challenge.attempts >= 5) {
      await AuthOtp.deleteOne({ _id: challenge._id });
      return res.status(429).json({ success: false, message: "Too many attempts. Request a new code." });
    }
    if (!otpMatches(otp, phone, "login", challenge.otpHash)) {
      const updated = await AuthOtp.findOneAndUpdate({ _id: challenge._id, attempts: challenge.attempts }, { $inc: { attempts: 1 } }, { new: true });
      if (!updated || updated.attempts >= 5) await AuthOtp.deleteOne({ _id: challenge._id });
      return res.status(400).json({ success: false, message: GENERIC_VERIFY });
    }
    const consumed = await AuthOtp.deleteOne({ _id: challenge._id, otpHash: challenge.otpHash, expiresAt: { $gt: new Date() } });
    if (consumed.deletedCount !== 1) return res.status(400).json({ success: false, message: GENERIC_VERIFY });
    if (!user.emailVerified) { user.emailVerified = true; await user.save(); }
    await sendCustomerFirstLoginEmail(user);
    return res.json({ success: true, message: "Login successful", token: generateToken(user._id), user: publicUser(user) });
  } catch (error) {
    console.error("Customer OTP verification failed:", error.message);
    return res.status(500).json({ success: false, message: "Unable to verify this code. Please try again." });
  }
};

exports.requestRegistrationOtp = async (req, res) => {
  try { return sendRequestResult(res, await issueOtp(req.body?.phone, "registration", req, req.body?.email)); }
  catch (error) {
    console.error("Registration OTP request failed:", error.message);
    return res.status(500).json({ success: false, message: "Unable to process this request. Please try again." });
  }
};

exports.verifyRegistrationOtp = async (req, res) => {
  try {
    const { name, phone, email, password, otp } = req.body || {};
    if (!validPhone(phone) || typeof otp !== "string" || !/^\d{6}$/.test(otp)) return res.status(400).json({ success: false, message: GENERIC_VERIFY });
    if (typeof name !== "string" || !name.trim() || name.trim().length > 100 || typeof email !== "string" || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) || typeof password !== "string" || password.length < 6 || password.length > 128) {
      return res.status(400).json({ success: false, message: "Please provide valid registration details." });
    }
    if (!(await allowedVerification(phone, req))) return res.status(429).json({ success: false, message: "Too many attempts. Please try again later." });
    const challenge = await AuthOtp.findOne({ phone, purpose: "registration", channel: "email" }).select("+otpHash");
    const cleanEmail = typeof email === "string" ? email.trim().toLowerCase() : "";
    if (!challenge || challenge.email !== cleanEmail || challenge.expiresAt <= new Date() || !otpMatches(otp, phone, "registration", challenge.otpHash)) {
      if (challenge && challenge.expiresAt > new Date()) {
        const updated = await AuthOtp.findOneAndUpdate({ _id: challenge._id, attempts: challenge.attempts }, { $inc: { attempts: 1 } }, { new: true });
        if (!updated || updated.attempts >= 5) await AuthOtp.deleteOne({ _id: challenge._id });
      }
      return res.status(400).json({ success: false, message: GENERIC_VERIFY });
    }
    if (challenge.attempts >= 5) { await AuthOtp.deleteOne({ _id: challenge._id }); return res.status(429).json({ success: false, message: "Too many attempts. Request a new code." }); }
    if (await User.exists({ $or: [{ phone }, { email: cleanEmail }] })) {
      await AuthOtp.deleteOne({ _id: challenge._id });
      return res.status(409).json({ success: false, message: "This mobile number or email is already registered. Please login." });
    }
    const consumed = await AuthOtp.deleteOne({ _id: challenge._id, otpHash: challenge.otpHash, expiresAt: { $gt: new Date() } });
    if (consumed.deletedCount !== 1) return res.status(400).json({ success: false, message: GENERIC_VERIFY });
    const user = await User.create({ name: name.trim(), phone, email: cleanEmail, password, emailVerified: true });
    await sendCustomerFirstLoginEmail(user);
    return res.status(201).json({ success: true, message: "Account created successfully", token: generateToken(user._id), user: publicUser(user) });
  } catch (error) {
    if (error.code === 11000) return res.status(409).json({ success: false, message: "This mobile number or email is already registered. Please login." });
    console.error("Customer registration verification failed:", error.message);
    return res.status(500).json({ success: false, message: "Unable to complete registration. Please try again." });
  }
};

exports.requestPartnerLoginOtp = async (req, res) => {
  try { return sendRequestResult(res, await issueOtp(req.body?.identifier, "partner-login", req)); }
  catch (error) {
    console.error("Delivery partner OTP request failed:", error.message);
    return res.status(500).json({ success: false, message: "Unable to process this request. Please try again." });
  }
};

exports.resendPartnerLoginOtp = exports.requestPartnerLoginOtp;

exports.verifyPartnerLoginOtp = async (req, res) => {
  try {
    const { identifier, otp } = req.body || {};
    const value = typeof identifier === "string" ? identifier.trim() : "";
    const partnerQuery = value.includes("@")
      ? (validEmail(value) ? { email: value.toLowerCase() } : null)
      : (validPhone(value) ? { mobile: value } : null);
    if (!partnerQuery || typeof otp !== "string" || !/^\d{6}$/.test(otp)) return res.status(400).json({ success: false, message: "Enter your registered mobile/email and the 6-digit code." });
    const partner = await DeliveryPartner.findOne(partnerQuery);
    if (!partner) return res.status(404).json({ success: false, message: "No delivery partner account was found for those details." });
    if (!partner.isActive) return res.status(403).json({ success: false, message: "This delivery partner account is inactive." });
    const mobile = partner.mobile;
    if (!(await allowedVerification(mobile, req))) return res.status(429).json({ success: false, message: "Too many attempts. Please request a new code later." });
    const challenge = await AuthOtp.findOne({ phone: mobile, purpose: "partner-login", channel: "email" }).select("+otpHash");
    if (!challenge || challenge.expiresAt <= new Date()) return res.status(400).json({ success: false, message: GENERIC_VERIFY });
    if (challenge.email !== String(partner.email || "").trim().toLowerCase()) {
      await AuthOtp.deleteOne({ _id: challenge._id });
      return res.status(400).json({ success: false, message: "The registered email has changed. Request a new code." });
    }
    if (challenge.attempts >= 5) {
      await AuthOtp.deleteOne({ _id: challenge._id });
      return res.status(429).json({ success: false, message: "Too many attempts. Request a new code." });
    }
    if (!otpMatches(otp, mobile, "partner-login", challenge.otpHash)) {
      const updated = await AuthOtp.findOneAndUpdate({ _id: challenge._id, attempts: challenge.attempts }, { $inc: { attempts: 1 } }, { new: true });
      if (!updated || updated.attempts >= 5) await AuthOtp.deleteOne({ _id: challenge._id });
      return res.status(400).json({ success: false, message: GENERIC_VERIFY });
    }
    const consumed = await AuthOtp.deleteOne({ _id: challenge._id, otpHash: challenge.otpHash, expiresAt: { $gt: new Date() } });
    if (consumed.deletedCount !== 1) return res.status(400).json({ success: false, message: GENERIC_VERIFY });
    if (!partner.emailVerified) { partner.emailVerified = true; await partner.save(); }

    const loginTime = new Date().toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" });
    await sendEmail({
      to: partner.email,
      ...partnerLoginEmail({
        fullName: partner.fullName,
        loginTime,
        device: req.get?.("user-agent") || req.headers?.["user-agent"] || "Not available",
        ipAddress: req.ip || "Not available",
      }),
    });

    const token = generatePartnerToken(partner);
    return res.status(200).json({
      success: true,
      message: "Login successful",
      token,
      applicationStatus: partner.applicationStatus,
      data: {
        id: partner._id,
        fullName: partner.fullName,
        mobile: partner.mobile,
        email: partner.email,
        applicationStatus: partner.applicationStatus,
      },
    });
  } catch (error) {
    console.error("Delivery partner OTP verification failed:", error.message);
    return res.status(500).json({ success: false, message: "Unable to verify this code. Please try again." });
  }
};

exports.legacyCustomerAuthDisabled = (_req, res) => res.status(410).json({ success: false, message: "Customer sign in now uses an email verification code. Please update your app." });
