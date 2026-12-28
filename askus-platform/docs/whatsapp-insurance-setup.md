# Insurance on WhatsApp: setup steps

Goal: customers buy and manage insurance by chatting on the business's WhatsApp number, and every chat lands in the same admin/ERP pages as the website.

The business number is called `<ADMIN_NUMBER>` below. Do not commit the real number or any token to the repo.

## Part A: Meta setup (done by the number's owner, about 1 to 3 days)

1. **Check the number first.** Is `<ADMIN_NUMBER>` used on WhatsApp or the WhatsApp Business app today?
   - Not used on either: fine, go to step 2.
   - Used on WhatsApp / Business app: it must be removed from the app first (or use Meta's "coexistence" option for the Business app). Chats on the old app do not move over. Decide this before anything else.
2. **Meta Business account.** Go to business.facebook.com, create the business portfolio with the company's real name, address and website.
3. **Business verification** (Meta Business Settings, Security Center). Upload company documents. Needed for higher message limits; start now because it can take days.
4. **Developer app.** developers.facebook.com, My Apps, Create App, type "Business", link it to the business portfolio. Add the product "WhatsApp".
5. **WhatsApp Business Account (WABA).** Created inside the WhatsApp setup screen. Give it the display name customers will see (must match the business).
6. **Add the phone number.** WhatsApp, API Setup, Add phone number. Enter `<ADMIN_NUMBER>`. Meta sends a 6-digit code by SMS or call. The number's owner reads it out. Set a two-step PIN when asked and keep it safe.
7. **Permanent token.** Business Settings, Users, System users, add a system user (Admin), assign the app and WABA, generate a token with `whatsapp_business_messaging` and `whatsapp_business_management`. Copy it once. Keep it private.
8. **Note two values:** the Phone Number ID and the WhatsApp Business Account ID (both shown in API Setup).
9. **Message templates** (WhatsApp Manager, Message templates). Create and submit for approval:
   - Sign-in code (category Authentication). Already used by login.
   - "Your insurance request <ref> is received" (Utility).
   - "Your policy is ready / quote shared" (Utility).
   - Renewal reminder (Utility).
   Templates are needed for any message we start. Replies within 24 hours of the customer's last message can be free text.
10. **Add a payment method** to the WABA (Meta bills per message category). Check the current price list on Meta's pricing page.

## Part B: Give the values to the developer (never in chat or the repo)

Put these in the API's `.env` on the server, not in git:

```
WHATSAPP_TOKEN=<permanent token>
WHATSAPP_PHONE_ID=<phone number id>
WHATSAPP_BUSINESS_ID=<waba id>
WHATSAPP_VERIFY_TOKEN=<any long random string we choose>
WHATSAPP_APP_SECRET=<app secret from the Meta app settings>
```

## Part C: Build (developer)

1. Webhook endpoint on the API (public HTTPS), verifies Meta's challenge and the `X-Hub-Signature-256` header.
2. In Meta, WhatsApp, Configuration: set Callback URL to that endpoint and the verify token; subscribe to `messages`.
3. Conversation flow: menu buttons, then per product the same questions as the website offline forms, step by step. RC/policy photos and PDFs are downloaded through the Graph API media endpoint and stored like website uploads.
4. Finished chat creates the same insurance request as the website (visible in the admin page and the customer's account).
5. Team replies and status changes in the admin page are sent back on WhatsApp.
6. Opt-in and STOP handling, rate limits, and logs without personal data.

## Part D: Test and go live

1. Test with Meta's free test number and 5 recipient numbers first.
2. Switch to the real number, run one end-to-end request for each product.
3. Watch the quality rating and message limits in WhatsApp Manager for the first week.
