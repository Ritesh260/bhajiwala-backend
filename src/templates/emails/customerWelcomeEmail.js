const { emailLayout, escapeHtml } = require("./emailLayout");

module.exports = ({ name } = {}) => {
  const safeName = escapeHtml(name || "there");
  const content = `
    <p style="font-size:15px;line-height:1.8;color:#526158;">Hello <strong>${safeName}</strong>,</p>
    <p style="font-size:14px;line-height:1.8;color:#526158;">Welcome to BhajiWala. Your mobile number is verified and your account is ready. You can now shop for fresh groceries and manage your orders, addresses, cart, and wishlist from your account.</p>
    <p style="font-size:14px;line-height:1.8;color:#526158;">If you did not sign in to BhajiWala, please contact our support team.</p>
  `;

  return {
    subject: "Welcome to BhajiWala",
    html: emailLayout({
      title: "Welcome to BhajiWala",
      subtitle: "Your account is ready.",
      content,
      footerMessage: "Thank you for choosing BhajiWala.",
    }),
    text: `Hello ${name || "there"}, welcome to BhajiWala. Your mobile number is verified and your account is ready. If you did not sign in, please contact our support team.`,
  };
};
