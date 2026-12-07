
const express = require("express");
const multer = require("multer");

const {
  registerDeliveryPartner,
  getDeliveryPartnerProfile,
  getApplicationStatus,
  getPartnerDashboard,
  updatePartnerAvailability,
} = require("../controllers/deliveryPartnerController");
const otpAuth = require("../controllers/authOtpController");

// Live tracking controller
const {
  getAssignedOrder,
  acceptAssignedOrder,
  rejectAssignedOrder,
  updatePartnerLocation,
  updatePartnerOrderStatus,
} = require("../controllers/deliveryTrackingController");

const {
  verifyDeliveryPartner,
  requireApprovedPartner,
} = require("../middleware/deliveryPartnerAuth");

const {
  getCurrentOrderOffer,
  acceptOrderOffer,
  rejectOrderOffer,
} = require("../controllers/deliveryDispatchController");
const router = express.Router();

// ============================================
// MULTER CONFIGURATION
// ============================================

const storage = multer.memoryStorage();

const fileFilter = (req, file, cb) => {
  const imageOnlyFields = ["vehiclePhoto", "profilePhoto"];

  const allowedImageTypes = [
    "image/jpeg",
    "image/png",
  ];

  const allowedDocumentTypes = [
    "image/jpeg",
    "image/png",
    "application/pdf",
  ];

  const allowedTypes = imageOnlyFields.includes(file.fieldname)
    ? allowedImageTypes
    : allowedDocumentTypes;

  if (allowedTypes.includes(file.mimetype)) {
    cb(null, true);
  } else {
    cb(
      new Error(
        imageOnlyFields.includes(file.fieldname)
          ? "Vehicle and profile photos must be JPG or PNG"
          : "Documents must be JPG, PNG or PDF"
      )
    );
  }
};

const upload = multer({
  storage,
  fileFilter,
  limits: {
    fileSize: 5 * 1024 * 1024,
    files: 6,
  },
});

const registrationUpload = upload.fields([
  { name: "vehiclePhoto", maxCount: 1 },
  { name: "aadhaarDocument", maxCount: 1 },
  { name: "panDocument", maxCount: 1 },
  { name: "drivingLicenceDocument", maxCount: 1 },
  { name: "profilePhoto", maxCount: 1 },
  { name: "bankDocument", maxCount: 1 },
]);

// ============================================
// PUBLIC ROUTES
// ============================================

// Register delivery partner
router.post(
  "/register",
  registrationUpload,
  registerDeliveryPartner
);

// Email OTP login for existing delivery partner accounts
router.post("/login/request-otp", otpAuth.requestPartnerLoginOtp);
router.post("/login/resend-otp", otpAuth.resendPartnerLoginOtp);
router.post("/login", otpAuth.verifyPartnerLoginOtp);

// ============================================
// AUTHENTICATED PARTNER ROUTES
// ============================================

// Logged-in partner profile
router.get(
  "/me",
  verifyDeliveryPartner,
  getDeliveryPartnerProfile
);

// Application status
router.get(
  "/application-status",
  verifyDeliveryPartner,
  getApplicationStatus
);

// ============================================
// APPROVED PARTNER ROUTES
// ============================================

// Partner dashboard
router.get(
  "/dashboard",
  verifyDeliveryPartner,
  requireApprovedPartner,
  getPartnerDashboard
);


// ============================================
// UPDATE PARTNER AVAILABILITY
// ============================================

router.patch(
  "/availability",
  verifyDeliveryPartner,
  requireApprovedPartner,
  updatePartnerAvailability
);


// ============================================
// LIVE DELIVERY TRACKING ROUTES
// ============================================

// Get currently assigned order
router.get(
  "/assigned-order",
  verifyDeliveryPartner,
  requireApprovedPartner,
  getAssignedOrder
);

// Accept assigned order
router.patch(
  "/orders/:id/accept",
  verifyDeliveryPartner,
  requireApprovedPartner,
  acceptAssignedOrder
);

// Reject assigned order
router.patch(
  "/orders/:id/reject",
  verifyDeliveryPartner,
  requireApprovedPartner,
  rejectAssignedOrder
);

// Update partner's live GPS location
router.patch(
  "/location",
  verifyDeliveryPartner,
  requireApprovedPartner,
  updatePartnerLocation
);

// Update delivery order status
router.patch(
  "/orders/:id/status",
  verifyDeliveryPartner,
  requireApprovedPartner,
  updatePartnerOrderStatus
);
// AUTOMATIC ORDER OFFERS
router.get(
  "/offers/current",
  verifyDeliveryPartner,
  requireApprovedPartner,
  getCurrentOrderOffer
);

router.patch(
  "/offers/:id/accept",
  verifyDeliveryPartner,
  requireApprovedPartner,
  acceptOrderOffer
);

router.patch(
  "/offers/:id/reject",
  verifyDeliveryPartner,
  requireApprovedPartner,
  rejectOrderOffer
);

module.exports = router;
