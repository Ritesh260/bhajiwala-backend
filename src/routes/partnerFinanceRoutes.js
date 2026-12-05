const express = require("express");
const { verifyDeliveryPartner, requireApprovedPartner } = require("../middleware/deliveryPartnerAuth");
const controller = require("../controllers/partnerFinanceController");

const router = express.Router();
router.use(verifyDeliveryPartner, requireApprovedPartner);
router.get("/summary", controller.getPartnerFinancialSummary);
router.get("/earnings", controller.getPartnerEarnings);
router.get("/deliveries", controller.getPartnerDeliveryHistory);
router.get("/notifications", controller.getPartnerNotifications);
router.post("/payouts", controller.requestPartnerPayout);
router.get("/payouts", controller.getPartnerPayouts);
router.get("/cod", controller.getPartnerCOD);
router.get("/bank-details", controller.getPartnerBankDetails);
router.patch("/bank-details", controller.updatePartnerBankDetails);
router.post("/orders/:id/issues", controller.reportDeliveryIssue);
module.exports = router;
