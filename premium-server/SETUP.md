# Selling the Sniper: setup (about 20 minutes, free)

How it works: a buyer clicks **Unlock** in the Sniper tab and pays on your checkout page (PayPal, card,
Google Pay or Apple Pay). The money goes to **your PayPal account**. A small free Cloudflare server records
"Roblox user 12345 paid", and the extension unlocks the Sniper for that Roblox account.

You need: a **PayPal Business** account (free; you can switch a personal account to Business) and a free
**Cloudflare** account.

---

## 1. PayPal: get your keys
1. Sign in at **developer.paypal.com** with your PayPal account.
2. Open **Apps & Credentials** and stay on **Sandbox** (test mode, fake money) for now.
3. Click **Create App**, name it `Roblox All-in-One`, then create it.
4. Copy the **Client ID** and the **Secret**. You'll paste them into Cloudflare in step 3.
5. In the app's settings, under **Features**, tick **Apple Pay** and **Google Pay** if PayPal offers them.
   PayPal only offers these in some countries. If you don't see them, buyers still get the PayPal button
   and the **Debit or Credit Card** button.

## 2. Cloudflare: create the server
1. Sign up at **dash.cloudflare.com**, then go to **Workers & Pages** → **Create** → **Create Worker**.
2. Name it `raio-premium`, then click **Deploy**.
3. Click **Edit code**. Delete everything, paste all of `worker.js` from this folder, then click **Deploy**.
4. Go to **Storage & Databases** → **KV** → **Create**, and name it `raio-premium`.
5. Back in the worker, open **Settings** → **Bindings** → **Add** → **KV namespace**.
   Set the variable name to `PREMIUM` and pick the `raio-premium` namespace.

## 3. Cloudflare: settings
In the worker, open **Settings** → **Variables and Secrets** → **Add**:

| Name | Type | Value |
|---|---|---|
| `PAYPAL_CLIENT_ID` | Text | the Client ID from step 1 |
| `PAYPAL_SECRET` | **Secret** | the Secret from step 1 |
| `PAYPAL_ENV` | Text | `sandbox` (change to `live` in step 5) |
| `PRICE` | Text | e.g. `4.99` |
| `CURRENCY` | Text | e.g. `USD` |
| `OWNER_IDS` | Text | your own Roblox user ID(s), so you never pay, e.g. `12345,67890` |
| `ADMIN_KEY` | **Secret** | a long password (12+ characters) for the admin panel |

Open `https://raio-premium.<your-name>.workers.dev/`. It should say **"Premium server is running."**

## 4. Connect the extension and test with fake money
1. Send Claude the worker address. Claude will put it in `features.js` (`PREMIUM.server`) and release a new version.
2. On developer.paypal.com, open **Testing Tools** → **Sandbox Accounts**. There's a test **Personal** buyer
   there; click it to see its email and password.
3. Sign in to roblox.com on an account that isn't in `OWNER_IDS`. Open the Trade Center → 🎯 Sniper,
   click **Unlock**, and pay with the sandbox buyer. The Sniper should unlock within a few seconds.

## 5. Go live (real money)
1. On developer.paypal.com, switch to **Live** and create the app again. Copy the Live **Client ID** and **Secret**.
2. In Cloudflare, replace `PAYPAL_CLIENT_ID` and `PAYPAL_SECRET` with the Live ones, and set `PAYPAL_ENV` to `live`.
   Payments are now real, and the yellow "TEST MODE" line disappears from the checkout page.

## 6. Recommended: refunds lock the Sniper again
1. In your PayPal app (Live), open **Webhooks** → **Add Webhook**.
2. Set the URL to `https://raio-premium.<your-name>.workers.dev/paypal/webhook`.
3. Tick these events: **Payment capture completed**, **Payment capture refunded** and **Payment capture reversed**.
4. Copy the **Webhook ID** and add it in Cloudflare as `WEBHOOK_ID` (Text).

## 7. Optional: Apple Pay
Apple needs to verify your checkout address:
1. In your PayPal app, open **Apple Pay** → **Manage domains** and add `raio-premium.<your-name>.workers.dev`.
2. Download the domain file PayPal gives you. Open it in Notepad, copy everything, and add it in Cloudflare
   as `APPLE_PAY_FILE` (Secret). Then click **Verify** in PayPal.

Apple Pay only shows in Safari on an iPhone, iPad or Mac.

## Admin panel: testers (whitelist)
Open `https://raio-premium.<your-name>.workers.dev/admin` and sign in with your `ADMIN_KEY` (12+ characters).
- **Add a tester:** search a Roblox username, display name or user ID, then click **+ Add tester**. You can add an optional note.
  Testers get every paid feature for free, right away. (The extension re-checks within 6 hours, or at once when they
  click "I paid, check again".)
- **Whitelist:** everyone you added, with a **Remove** button.
- **Paid:** everyone who bought it, with the amount and date. **Revoke** takes it away, for example after you
  refund someone in PayPal. With the webhook from step 6, refunds are revoked automatically.
- **Owners:** the IDs in `OWNER_IDS`.

## Good to know
- **Fees:** PayPal takes a fee from each payment (a few percent plus a small fixed amount, depending on your country).
  Cloudflare's free plan is more than enough.
- **The lock stops normal users.** The extension's code is public, so someone who edits it can skip the lock.
  The payment itself is safe: prices are set on the server, and nobody can unlock an account without paying,
  unless they edit their own copy of the extension.
- **Offline:** if the server can't be reached, people who already paid keep the Sniper for 3 days.
- **Never share** the PayPal Secret or `ADMIN_KEY`. They live only in Cloudflare, never in the extension.
