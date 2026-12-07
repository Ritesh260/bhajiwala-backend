
const express = require("express");
const router = express.Router();

const { getMe } = require("../controllers/authUserController");
const otpAuth = require("../controllers/authOtpController");

const protect = require("../middleware/authUserMiddleware");

// Signup
// Keep the legacy paths explicit while requiring email OTP authentication.
router.post("/register", otpAuth.legacyCustomerAuthDisabled);

// Login
router.post("/login", otpAuth.legacyCustomerAuthDisabled);
router.post("/request-otp", otpAuth.requestLoginOtp);
router.post("/resend-otp", otpAuth.resendLoginOtp);
router.post("/verify-otp", otpAuth.verifyLoginOtp);
router.post("/registration/request-otp", otpAuth.requestRegistrationOtp);
router.post("/registration/verify-otp", otpAuth.verifyRegistrationOtp);

// Logged In User Profile
router.get("/me", protect, getMe);

module.exports = router;
