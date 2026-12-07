const { emailLayout, escapeHtml } = require("./emailLayout");

module.exports = ({ name, otp, audience = "customer" } = {}) => {
  const safeName = escapeHtml(name || "there");
  const safeOtp = escapeHtml(otp || "");
  const audienceLabel = audience === "delivery partner" ? "delivery partner account" : "BhajiWala account";
  const content = `
    <p style="font-size:15px;line-height:1.8;color:#526158;">Hello <strong>${safeName}</strong>,</p>
    <p style="font-size:14px;line-height:1.8;color:#526158;">Use this one-time code to sign in to your ${audienceLabel}:</p>
    <div style="margin:24px 0;padding:20px;text-align:center;background:#f0fdf4;border:1px solid #bbf7d0;border-radius:13px;">
      <strong style="font-size:30px;letter-spacing:8px;color:#15803d;">${safeOtp}</strong>
    </div>
    <p style="font-size:14px;line-height:1.8;color:#526158;">This code expires in 5 minutes. Do not share it with anyone. If you did not request this code, you can ignore this email.</p>
  `;

  return {
    subject: "Your BhajiWala verification code",
    html: emailLayout({
      title: "Your verification code",
      subtitle: "Use this code to securely sign in.",
      content,
      footerMessage: "BhajiWala will never ask you to share your one-time code.",
    }),
    text: `Hello ${name || "there"}, your BhajiWala verification code is ${otp}. It expires in 5 minutes. Do not share this code.`,
  };
};
