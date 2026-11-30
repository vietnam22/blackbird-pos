// Copy this file to server/emailConfig.js and fill it in. emailConfig.js is not in git,
// because it holds a password.
//
// appPassword is a Gmail *app password* (not your normal password):
// Google Account → Security → 2-Step Verification → App passwords.
export const EMAIL_CONFIG = {
  senderEmail: 'cafeblackbird24@gmail.com',
  appPassword: 'xxxx xxxx xxxx xxxx',
  // Fallback only: the real recipients are set in the app (Admin → Settings → Summary Emails)
  recipients: [],
  shopName: 'Blackbird Cafe',
}
