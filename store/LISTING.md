# Chrome Web Store listing: what to paste where

Build the zip first: in the extension folder run `node tools/build-store.mjs`.
Upload `dist/Roblox-All-in-One-store-<version>.zip` (not the GitHub zip).

---

## Store listing tab

**Name** (comes from the zip): Roblox All-in-One

**Summary** (comes from the zip, 132 characters max):
Roblox toolkit: asset inspector, 3D viewer, server regions, account switcher, Rolimons values, trade tools and more.

**Category:** Lifestyle → Games

**Language:** English

**Description** (paste everything between the lines):

---
Nearly 100 tools for the Roblox website in one extension. Turn each one on or off in its settings.

ITEMS & ASSETS
• Asset Inspector under every catalog item: IDs, type, dates and creator details
• See who really made the meshes and textures inside an item
• Dependency explorer: every mesh, image, sound and animation an item uses
• Interactive 3D viewer for accessories, gear, bundles and clothing
• Download meshes as OBJ, FBX or .mesh and textures as PNG, WebP or JPEG

GAMES & SERVERS
• Server browser: sort by players or ping, filter, hide full servers
• Server regions with a world map, and a button to join the nearest server
• Quick Play, random, smallest server and rejoin buttons
• Server invite links, game pass and developer product lists

TRADING
• Rolimons values, demand and trends on item pages
• Trade Center with a value calculator and trade notifications
• Limited deal detector (the Sniper) as an optional one-time Premium unlock

ACCOUNTS & PROFILES
• Account switcher for up to 200 accounts, with an optional PIN that encrypts saved logins
• Friend stats, profile tools and an inventory browser
• Fast user search with Ctrl+K

MORE
• Themes, streamer mode and privacy options
• Hide ads, exact Robux balance, cleaner menus

Everything is free except the Sniper (Limited deal detector, Sniper tab and Auto Buy), a one-time payment per Roblox account through PayPal or a card.

Privacy: no ads, no tracking, no analytics. Settings and saved accounts stay in your browser.

Roblox All-in-One is an unofficial extension. It is not made by, endorsed by or connected to Roblox Corporation.
---

**Images** (all in this `store` folder):
- Store icon: `store-icon-128.png`
- Screenshots (1280×800): `screenshot-1-overview.png`, `screenshot-2-settings.png`.
  Adding 2–3 real screenshots from roblox.com helps a lot (the Asset Inspector on an item page, the server map,
  the Trade Center). Take them at 1280×800 or crop to that size.
- Small promo tile (440×280): `promo-tile-440x280.png`

---

## Privacy tab

**Single purpose:**
Adds tools to the Roblox website (roblox.com) that make it easier to inspect items, find game servers, trade and manage Roblox accounts.

**Permission justifications:**

| Permission | Why |
|---|---|
| storage | Saves the user's settings, saved accounts, notes and lists in the browser. |
| contextMenus | Adds "Copy ID" and "Open on Rolimons" to the right-click menu on Roblox links. |
| clipboardWrite | Copy buttons for item, game, user and server IDs and invite links. |
| cookies | The account switcher: it saves and restores the Roblox sign-in cookie of each account the user adds, so one click switches accounts on roblox.com. Only the roblox.com cookie is used. |
| alarms | Runs scheduled checks: trade notifications, game alerts and the deal detector. |
| webRequest | Notices when Roblox redirects a banned user's profile to an error page, so the extension can still show that profile's public info. Read-only, nothing is blocked or changed. |
| notifications | Tells the user about new trades, alerts they set and deals found. |
| Host: *.roblox.com, *.rbxcdn.com | The extension works on the Roblox website and reads Roblox's own APIs and image/mesh files for the features above. |
| Host: *.rolimons.com | Reads public item values from Rolimons. |
| Host: ipwho.is | Looks up which city a Roblox game server is in, for the server regions map. |
| Optional host: localhost | Only asked for when the user turns on the Roblox Account Manager link, a program on their own computer. |

**Are you using remote code?** No, I am not using remote code.

**Data usage**, tick these:
- Personally identifiable information (the Roblox user ID and username are sent to the Premium server to check and save a purchase)
- Authentication information (the account switcher saves Roblox sign-in cookies in the browser, on the user's computer only)
- Financial and payment information (a record of the Premium purchase; the payment itself happens on PayPal)
- Location (ipwho.is gives the user's approximate city from their IP, to measure distance to game servers)
- Personal communications (Friend stats can read Roblox chats to find first-chat dates; only dates are kept, locally)
- User activity (online status of saved accounts is checked through Roblox)

Leave the others unticked. Then tick all three statements:
- I do not sell or transfer user data to third parties, outside of the approved use cases
- I do not use or transfer user data for purposes that are unrelated to my item's single purpose
- I do not use or transfer user data to determine creditworthiness or for lending purposes

**Privacy policy URL:** https://raio-premium.mosherendi.workers.dev/privacy

---

## Distribution tab
- Payments: if the form asks, pick "Contains in-app purchases" (the Sniper is a paid unlock on our own PayPal page). The extension itself is free to install.
- Visibility: Public (or Unlisted first, if you want to test the store copy before anyone can find it)
- Regions: All regions

## Notes for the reviewer (Test instructions tab)
All features work on roblox.com and most need the user signed in to Roblox. Everything is free except the Sniper
tab in the Trade Center, which is a one-time purchase through PayPal on our own page; its lock screen explains
this.

Account switcher: when the user adds an account, its Roblox sign-in cookie (.ROBLOSECURITY) is saved in
chrome.storage.local on the user's computer, and put back with chrome.cookies.set when they click Switch. It is
never sent to any server. An optional PIN encrypts the saved cookies (PBKDF2 + AES-GCM). The optional
"Encrypted backup" export is password-encrypted the same way and only written to a file the user saves.
