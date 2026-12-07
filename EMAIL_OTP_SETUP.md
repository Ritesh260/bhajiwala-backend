# Email OTP setup

Customer and delivery-partner login OTPs are sent through the existing Nodemailer configuration in `src/config/emailConfig.js` and `src/utils/sendEmail.js`. No separate email service is used.

## Existing backend environment

The existing mail service reads:

```dotenv
SMTP_HOST=smtp-relay.brevo.com
SMTP_PORT=587
SMTP_USER=your_smtp_user
SMTP_PASS=your_smtp_password
EMAIL_FROM=verified_sender@example.com
EMAIL_FROM_NAME=BhajiWala
```

These are backend-only settings. Keep the actual configured values in the backend `.env` or deployment secret store. Restart the backend after changing them. No `MSG91_*` variables are needed for authentication.

## Login flows

- Customer: enter the registered mobile number. The code is sent to the email on that customer account.
- Delivery partner: enter the existing registered mobile number or email. The code is sent to that partner account's registered email.
- Signup: the customer enters an email address and verifies an OTP sent to that address before the account is created.

The six-digit code is stored only as an HMAC hash, expires after five minutes, is limited to five verification attempts, and has a 60-second resend cooldown. Old SMS challenges are rejected because only challenges marked for the email channel are accepted.

## API endpoints

- `POST /api/user/auth/request-otp` and `/resend-otp` — `{ "phone": "9876543210" }`
- `POST /api/user/auth/verify-otp` — `{ "phone": "9876543210", "otp": "123456" }`
- `POST /api/user/auth/registration/request-otp` — `{ "phone": "9876543210", "email": "name@example.com" }`
- `POST /api/user/auth/registration/verify-otp` — registration fields plus `otp`
- `POST /api/delivery-partners/login/request-otp` and `/login/resend-otp` — `{ "identifier": "mobile-or-email" }`
- `POST /api/delivery-partners/login` — `{ "identifier": "mobile-or-email", "otp": "123456" }`

Delivery failures return a generic error without exposing OTP values. Email templates and transport logs do not include the OTP.
