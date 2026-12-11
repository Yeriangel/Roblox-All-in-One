# Roblox All-in-One (v0.19.2)

One Chrome / Brave / Edge extension that brings together features from RoValra, RoSeal, RoPro, BTRoblox and Rolimons, plus a new Asset Inspector. Every feature can be switched on or off in the settings dashboard.

## Install
1. Unzip this folder somewhere permanent (the extension stops working if the folder is deleted).
2. Open `brave://extensions` (or `chrome://extensions`) and turn on **Developer mode**.
3. Click **Load unpacked** and pick the `Roblox All-in-One` folder.
4. Sign in to roblox.com and open any catalog item.

## What works in Phase 1
- **Asset Inspector** on every catalog item and bundle: IDs, type, dates, product and collectible info.
- **Original creator detection**: catalog creator, group owner, and the users who uploaded each mesh, texture and file inside the item. It flags uploaders who differ from the catalog creator.
- **Dependency explorer**: every mesh, image, sound, animation and model the item uses, with thumbnails, creators, IDs, search, type filter, sorting, recursive inspection (1 to 3 levels) and inline previews (images, audio, mesh info).
- **Texture and clothing template viewer**: the original template image for classic shirts, pants, T-shirts, decals and faces, plus the textures of accessories and gear, at full resolution with download.
- **3D Explorer**: interactive viewer (rotate, zoom, pan, wireframe, textures on/off, auto-rotate, per-mesh visibility, triangle and vertex counts, screenshot) with OBJ, MTL and texture download.
- **Download buttons** for the raw asset file and every dependency.
- **Rolimons**: Open on Rolimons button, plus RAP, Value, Demand, Trend, Projected, Hyped and Rare badges on limited item pages, and a Rolimons link on profiles.
- **Right-click on any Roblox link**: Copy ID, Copy clean link, Open on Rolimons.
- **Hide ads.**
- **Settings dashboard** with search, categories, a toggle-all button for each category, import/export and reset. The popup has quick toggles.

The dashboard lists every planned feature from the other extensions under its category, with its phase number, so nothing gets forgotten.

## New in Phase 2 (v0.2.0)
- **Game pages**: place and universe IDs with copy buttons, created/updated dates, genre, avatar type; **live counters** for players, visits, favorites and likes (refresh every 15 s).
- **Quick Play** (best open server), **Random server**, **Smallest server**, **Rejoin last server**.
- **Server Browser+**: sort by players, ping or FPS; filter by min/max players and max ping; hide full servers; paged list; loads more pages on demand; **server regions** (📍, needs sign-in); **invite links** that send friends into a specific server.
- **Experience Extras**: game passes (price, owned), developer products, subplaces with join buttons, badges sorted by rarity with owned badges highlighted.
- **Bookmarks & playlists**, **private notes** for experiences, **playtime tracking**. The Library is in the settings page under Games & Servers.
- **Account Manager** for up to **200 accounts**: grid of cards, folders, pinned, favorites, recently used, search (press `/`), sort, colors, labels, notes, and import/export of the list (logins are never exported). **One-click switching** from the manager or the popup.
- **Per-mesh 3D preview**: open any mesh from the dependency list in 3D (formats v1 to v6), try the item's textures on it and export it as OBJ.
- **General**: hide chat, exact Robux in the top bar, Robux to cash estimate (adjustable rate), **Ctrl+K fast user search**.

### How account switching works
1. Sign in to roblox.com, open the Account Manager (popup → Manage accounts) and click **+ Add current account**.
2. Click **Sign in another account**. This saves your login, signs the browser out without ending that session, and opens the login page. Sign in to the next account, then click **+ Add current account** again.
3. After that, switch accounts with one click. Roblox tabs reload automatically.

Saved logins (session cookies) are stored only in this browser profile. Anyone who can use this browser profile can switch into them. Don't click **Log out** on roblox.com for a saved account: that ends its session and you'd need to add it again.

## New in v0.31.2
- Updates now come through the Roblox All-in-One update server instead of GitHub directly. Nothing changes for you:
  "Check for updates" and "Install updates automatically" in Settings → General are still on by default.
- Chrome Web Store copies get an Updates card in Settings → General with "Check now"; the store installs new versions by itself.

## New in v0.31.1
- 🎯 The Sniper (Limited deal detector, Trade Center Sniper tab and Auto Buy) is now a Premium feature: a one-time
  payment per Roblox account through PayPal or a card. Everything else stays free. Testers on the whitelist get it free.

## New in v0.30.2

- **Fixed: wearing a saved outfit or character in the avatar editor.** With "Stack accessories" (or the no-limits settings) on, clicks on outfit tiles were caught by the extension, so the outfit never went on. Outfit and character tiles now always go straight to Roblox.
- With Stack accessories on, an item the extension can't identify is now worn the normal way instead of nothing happening.

## New in v0.30.1

- **Settings search finds the Updates card.** Searching "update" or "check for updates" now shows the Updates card with its Check now button, not just the two switches.
- The same goes for the other cards in Settings (Friend history, Trade Center, Account Manager, Robux dashboard and so on): search finds them by name.

## New in v0.30.0

- **Fast Unfriend button.** Every card on your My Friends page gets an Unfriend button, so you don't have to open the ⋯ menu. The first click asks "Sure? Click again" and the second one unfriends. Turn off "Fast Unfriend: click twice" in Settings for true one-click unfriending.
- It only shows on your own friend list, and only on people who are really your friends.
- People you remove this way show as "You unfriended" in your friend history and Friend stats, and they don't set off the unfriend alert.

## New in v0.29.2

- **Hover try-on works for bundles.** Hovering a bundle (body, head, shoes…) shows it on your avatar: its parts replace the ones you wear, and your other items stay.
- **Emotes and animations no longer show "HTTP 400".** Roblox's renderer can't put them on an avatar, and a still picture can't show movement, so the card shows Roblox's own picture of the item with a short note. Items Roblox refuses to render get the same fallback instead of an error.
- Trying on a shirt, pants, face, head or body part now replaces the one you wear, like the avatar editor does.
- Card names no longer start with "Add".

## New in v0.29.1

- **Updates install by themselves.** Once the updater helper is set up (double-click `updater\Install updater.cmd`, one time), a new version downloads and installs on its own, and the extension restarts with a notification saying it updated. Turn off **Install updates automatically** in Settings → General to click **Update now** yourself instead.
- It checks every 2 hours and when the browser starts. If an automatic install fails, you get one notification with the reason, and it doesn't keep retrying that version.
- Until the helper is set up, the popup shows a small reminder (✕ hides it).

## New in v0.29.0

- **Updates.** The extension looks for a new version on GitHub (github.com/Yeriangel/Roblox-All-in-One, latest release) every 2 hours. When one is out, you get a desktop notification and a card at the top of the popup with the first lines of what's new. Settings → General → **Updates** shows your version, the newest one, the full notes, **Check now**, **Download zip** and the release page. Turn off **Check for updates** to check only by hand.
- **One-click updates (optional, Windows).** An extension can't change its own files, so a small helper does it. Set it up once: in the extension folder, open `updater` and double-click **Install updater.cmd** (no admin rights needed). After that, **Update now** in the popup or Settings downloads the new release, checks that it is Roblox All-in-One and newer, keeps a backup of your current version, copies the new files over the folder and restarts the extension. Settings and saved data are kept by the browser, so they stay. **Uninstall updater.cmd** removes the helper. If you move the extension folder, run Install updater.cmd again.
  - The helper lives in `%LOCALAPPDATA%\Roblox All-in-One Updater` and is registered for Chrome, Brave and Edge for this extension only. It only downloads from this GitHub repository.
- **Updating by hand still works, with one step less.** Copy the new files over the extension folder; the extension notices the newer version on disk and restarts itself within a minute, so you no longer have to press reload.

## New in v0.28.0

- **AutoSet from chat** on the Friend stats page (Friends tab, and the Overview's "Friends with a date" tile). For every friend without a date, it finds the first message of your one-to-one Roblox chat with them and uses that day as "friends since", marked "From your first chat message".
  - It reads only message dates, never the text. Group chats are ignored.
  - Friends you never chatted with keep "Date unknown". If a chat started after tracking began, it is skipped, because that friend was already your friend before then.
  - It only fills friends without a date, or redoes earlier AutoSet dates; dates you typed yourself are never changed. Editing an AutoSet date makes it yours. A Stop button ends it early.
  - It must run while you are signed in as the account you are viewing. It uses the chat service the Roblox website uses, which Roblox does not document; if Roblox changes it, AutoSet shows an error and changes nothing.

## New in v0.27.1

- **Friend stats:** usernames, display names and avatars now load directly from Roblox's public APIs, so they show even if the extension's background is still running older code. Friends without an avatar picture get a letter instead of a broken image. The account label shows the username instead of the user ID, and older saves show a real "friends before" date.

## New in v0.27.0

- **Friend stats page** (popup → ◆ Friend stats, or Settings → Profiles & Friends → Open Friend stats):
  - **Overview:** friends now, new friends and unfriends in the last 30 days, the change in 30 days, longest and average friendship, how many friends have a date, a 12-month chart of new friends against unfriends, and the latest changes.
  - **Friends:** every current friend with avatar, display name, @username, the date you became friends and for how long. Search, sort by friends the longest, newest or name, and show only friends with or without a date.
  - **New friends** and **Unfriended:** who and when (date and time), how long you had been friends before an unfriend, and "Friends again" / "No longer friends" tags.
- **Friends-since dates:** new friends get their date automatically. For friends you already had before tracking started, click **Set date** to type it yourself, **Change date** to correct any date, or **Reset** to go back to the detected one. One click can set a date for all friends that don't have one. Dates are saved only on this computer.
- **Check now** saves your friend list right away, without waiting for the 30-minute check. With several accounts, pick which one to view.
- Unfriends also include people you removed yourself, because Roblox does not say who removed whom.

## New in v0.26.1

- **Nicer unfriend alert.** The popup now shows a card for everyone who unfriended you since you last looked, with their avatar, display name, @username and how long ago. Click a person to open their profile, ✕ to dismiss, or "See friend history" to jump to the full list in Settings.
- **Friend history** in Settings → Profiles & Friends shows avatars, display names and @usernames, with an "Unfriended you" or "New friend" tag.
- **Unfriend alert switch.** A new setting, "Unfriend alert", turns off the popup card and the red number on the icon while still keeping the history. The card also has a "Turn off these alerts" link. Turning off "Unfriend detection" stops the checks completely.

## New in v0.26.0
- **🛒 Auto Buy in the Sniper tab (opt-in, off by default).** When it's on and the sniper finds a deal that matches your rules, it buys the cheapest listing on Roblox for you. **Warning: this can waste your Robux.** Values can be wrong or pushed up on purpose, prices can crash after you buy, purchases can't be undone or refunded, and Roblox may treat automated buying as against its rules. You use it entirely at your own risk; Roblox All-in-One and its makers take no responsibility for any purchase, Robux lost, or anything that happens to your account.
  - Turning it on opens a warning you must accept, and asks for two limits: the most it may pay for one item, and the most it may spend in 24 hours.
  - It buys only on the Roblox account that was signed in when you turned it on, one copy of an item per 24 hours, at most 3 tries per check, and always at the exact listed price (Roblox refuses the purchase if the price changed).
  - Every purchase sends a notification and shows in the Auto Buy log. One click turns it off.
  - Its settings stay on this computer: they never sync, are never exported, and a settings file can't turn it on.
- The Trade Center no longer sometimes opens an extra tab (such as #sniper) as an empty trade list.

## New in v0.25.0
- **🎯 Sniper tab in the Trade Center:** the Limited Detector now has its own tab in the Trade Center. You can start and stop it, change every setting (check interval, worth, max price, extra rules, alert options), run a check, send a test alert, and see the list of deals found with pictures, price, worth and how far under worth each one was. The list and status update live. Like before, it only notifies you and never buys anything: open the item and buy it yourself on Roblox. The same settings stay in the options page too.

## New in v0.24.2
- **Stacking accessories works on Roblox's new avatar editor:** the 🧷 Stack accessories switch was never added there (it waited for a user id tag the new editor doesn't have), and the "No accessory limits" setting couldn't recognise the new editor's item tiles, so clicks went straight to Roblox, which swaps items. Both now use the same path, which knows the new tiles and adds accessories through Roblox's Advanced list. The switch is also put back if the editor redraws its page, and the outdated "reload to sync" note no longer shows after a stack.

## New in v0.24.1
- **Sort menu really includes "Official Store" now:** Roblox draws it as a plain clickable block (not a link or a button), so v0.23.3 still missed it. Sort menu now picks up any labelled entry in the left menu, so it can be moved (for example to the bottom) or hidden.

## New in v0.24.0
- **Wear as many accessories as you want, instantly:** with Stack accessories on (or Alt+click), or with "No accessory limits" switched on, clicking an accessory in the avatar editor now fills its ID into Roblox's own **Advanced** accessory list and saves it behind the scenes. The dialog never shows. It is instant, there is no page reload, and Roblox's editor stays in step, so your next normal click doesn't undo it. Clicking a worn accessory in Stack mode takes it off the same way. Layered clothing, and pages without the Advanced button, still use the previous method.

## New in v0.23.3
- **Avatar page Filter button shows on Roblox's new editor:** the new editor page doesn't carry your user id the way older pages do, so the search and Filter bar never appeared. It now asks Roblox who is signed in. The new editor also redraws its page after loading, which could throw the bar away; it is now put back above your items whenever that happens.
- **Marketplace "By FX" shows accessories only:** hats, hair, face, neck, shoulder, front, back and waist accessories with effects. Gear and bundles are hidden. Item files Roblox refused to send right away are checked again by themselves.
- **Sort menu includes "Official Store":** entries that are buttons rather than links (like Official Store) can now be moved and hidden too.

## New in v0.23.2
- **Ghost works again:** Ghost in the 3D viewer and Outfits now makes every part half see-through, so you can look behind hair, coats and accessories. Its old see-through look came from the dark-parts bug fixed in v0.23.1, so after that fix Ghost looked solid. Parts with cut-out holes (hair cards, feathers) no longer vanish in Ghost.

## New in v0.23.1
- **3D view shows dark items again:** black or dark parts (horns, wings, dark hair, the dark ends of arms and legs) used to turn invisible in Outfits and the 3D viewer, which also made hands look squashed. Roblox's files say "use the picture's own transparency", but the viewer was reading transparency from the green colour instead. Fixed.
- **↻ Redraw in the outfit view:** loads the 3D or 2D view again from scratch. On your own "Wearing now" it also asks Roblox to render your avatar again first.
- **Your private settings stay on this computer:** the Roblox Account Manager password, the Claude pairing code, block lists, extra detector rules and the background image link are now stored only on this computer and no longer sync to your other browsers. Existing values move over by themselves once.
- **Inventory search finds creators:** typing a creator's name in the Inventory or Favorites search now finds their items across the whole category (creators are read once, the first time).
- **Fixes:** the friend log ignores a glitchy reply instead of logging everyone as removed; the profile ▶ Join button works even with the status line switched off; no more item info row from the previous item when you click quickly between items; no "Invalid Date" on item pages; the context menu no longer errors on loading tabs; the Claude bridge retry timer only runs while the bridge is on; the Accounts list can only be shown inside Roblox pages; option cards no longer name RoPro.

## New in v0.23.0
- **Avatar page Filter button:** one Filter button next to the search box opens everything: Emissive, Particles & FX, Made by (Me, Roblox or any creator name), item type, and sorting by most favorited, most recent (newest in your inventory), or Robux worth high to low / low to high.
- **Marketplace "By FX":** a button above the Marketplace results that shows only items with effects (particles, fire, smoke, sparkles, beams, trails, lights). Each item file is checked once and remembered.
- **Outfits shows what they wear now:** the profile's Outfits dialog starts with a "Wearing now" card that opens the same view as a saved outfit (3D, every item, prices). The separate "Avatar in 3D" button is gone; it lives here now.
- **3D viewer:** normal (non-Ghost) mode no longer hides accessories or layered clothing whose texture is mostly see-through; holes are only cut where most of the part stays. Reset camera now shows the front.
- **Limited Detector:** keeps its interval and its 1-minute "slow down" pause when Chrome restarts the background worker; only detector settings restart it; at most 5 pop-ups per check plus a summary; items Rolimons marks projected are skipped. Number boxes in Options save when you finish typing.
- **Fixes from a full review:** settings import can no longer switch on protected features (auto-decline, detector, bridge…) and checks every value; the avatar search works with Avatar Editor+ off, loads your items in 2 requests and says when a list is partial; Stack mode recognises the tile when you click its picture; Read-all finds every unread message and keeps Roblox's badge working; exact Robux refreshes; the menu sort panel shows clean names; playtime steps no longer overlap; shipped features removed from the Planned list.

## New in v0.22.2
- **Fix:** the avatar page search bar, the Emissive / FX / Roblox filters and the Stack switch didn't show on Roblox's new avatar editor. They now find the item list themselves and sit right above it (inside the Avatar Editor+ panel as a last resort).
- **Fix:** Stack accessories now works on the new editor's tiles, which have no item link (it recognises the item by its name).
- **Fix:** the Avatar Editor+ panel could land over the right half of the page. It now only attaches under a visible avatar preview on the left, and moves itself back if Roblox redraws the page.

## New in v0.22.1
- **Avatar page search filters:** ✨ Emissive (glowing items: emissive maps or Neon parts), 🔥 Has FX (particles, fire, smoke, sparkles, beams, trails, lights), ◆ Made by Roblox, any creator name, and an item type picker (Hats, Hair, Face, Neck, Shoulder, Front, Back, Waist, Gear, layered clothing and more). Roblox's catalog has no glow/FX flag, so Emissive and FX read each item file once and remember the answer.
- **Stack accessories:** a switch on the avatar page. While it's on, clicking an accessory adds it to the ones you wear (2 hairs, 3 back items…) instead of swapping; clicking a worn one takes it off. Shirts, faces and bodies still swap normally. Roblox's own item list only catches up after a reload, so the page reminds you.
- **Read all messages:** a "Read" button on the Messages row of the left menu marks every unread message as read.
- **Fix:** the profile Inventory panel's counts went back to plain grey text (a v0.21.1 style for the inventory-page Count button had leaked onto them).

## New in v0.22.0
- **Limited Detector** (new category in Options). Watches expensive limiteds and sends a desktop notification the moment one is listed far below its worth. It only notifies you and never buys anything.
  - **Check every:** any number of seconds or minutes (fastest 5 seconds).
  - **Rule:** "Item worth at least" (default R$ 100,000) and "Selling for at most" (default R$ 500).
  - **More rules:** extra pairs such as `1M:5000, 250K:1000`.
  - Worth = Rolimons value (RAP when there is none), or RAP only.
  - Alerts stay on screen until closed (optional), have an "Open item page" button, and don't repeat for the same listing (a cheaper one always alerts).
  - The settings page shows the last check, how many items are watched, recent alerts, plus **Check now** and **Test alert** buttons.
  - Each check asks Roblox for one price list per 100 watched items (100K+ is about 430 items, so 5 lists, about 2 seconds). If Roblox says "too many requests", the detector pauses for a minute.

## New in v0.21.1
- **Count and search on Inventory and Favorites pages.** A 🔢 Count button and a search box sit above the items, for your own and other people's pages. Both cover the whole open category (every page, not only the 30 on screen). Search matches item and creator names. Clear the box (or press Esc) to get Roblox's list back.
- **Left menu sorting fixed.** Roblox's new menu groups some entries together (for example Profile, Roblox Plus, Messages and Friends), so moving one moved the whole group. Now every entry moves on its own. The ▲ ▼ 👁 controls are in a small panel next to the menu, and the order stays when Roblox redraws the menu. If an older order looks odd, click ↺ Reset once.

## New in v0.21.0
Ten new features. Each one can be turned off in Options.
- **Completed-trade alerts.** The trade notifier can now also tell you when a trade completes (Options → Rolimons & Trading). Clicking a trade notification opens the right Trade Center tab.
- **Trade search** (Trade Center → 🔎 Search trades). Click "Update list" once. It saves your past trades in this browser. Then search by player name, item name or Rolimons acronym, and filter by status.
- **Inventory value history** (Trade Center → 📈 Value history). Saves your limiteds' total value and RAP once a day while the browser is open. Shows a chart and the change over 1, 7 and 30 days.
- **Price alerts.** A 🔔 Price alert button on item and bundle pages, and a Price alerts tab in the Trade Center. Get a notification when the lowest price, RAP or Rolimons value goes above or below your number. Checked every 10 minutes. An alert goes off once and re-arms when the price moves back.
- **🎯 Nearest server** on game pages. Checks up to 24 open servers, finds where each one is, and joins the closest one (or one in your preferred region). Tick "Always" to make ⚡ Quick Play do this for that game.
- **🔕 Game alerts** on profiles. Get a desktop notification with a Join button when that person starts playing. Roblox only shares this when their privacy allows it (usually friends).
- **Settings → Library** (in Games & Servers) now lists **all your game notes** (search, edit, delete), the people you get **game alerts** for, and **playtime per saved account**.
- **Playtime per account.** Your other saved accounts' play time is counted too, when Roblox shares their game with you.
- **Save other people's outfits.** In an outfit on someone's profile: 💾 Save to my outfits, or ⬇ Outfit file. Saved outfits get an "Owned?" check that lists what you have and the price of the rest. Wearing skips items you don't own.
- **Encrypted account backup** (Account Manager page). 🔐 Encrypted backup saves your accounts, their saved logins and backup links into one file locked with a password (at least 8 characters). 🔐 Restore backup brings them back on another browser or PC. Without the password the file can't be read, and a lost password can't be recovered.

## New in v0.20.0
- **Roblox Account Manager support for ⚡.** Turn on Options → Accounts → "Use Roblox Account Manager". ⚡ then asks RAM to start that account in its last server (private servers included) or its backup game. Your browser stays signed in as it is, and each account opens in its own Roblox window. Setup in RAM: Settings → "Enable Web Server" + "Allow LaunchAccount", set a password (6+ letters/numbers), restart RAM, then type the same password in the extension's options. The account must also be saved in RAM. The extension asks for permission to talk to localhost when you turn it on.
- ⚡ now also remembers the last server of your **other saved accounts** (checked once a minute). This works when Roblox shares their game with the signed-in account, for example when they are friends.
- 3D viewer **normal mode fixed**: body parts now show their shirt/pants print over the skin colour instead of see-through holes. Accessories are solid. Ghost is unchanged.
- Bug fixes from a full test run:
  - Account switching: your current login is saved first, and an expired account no longer leaves you signed out.
  - The switcher's backup-link and "sign in another account" boxes now work inside the page.
  - The server list no longer mixes results after Refresh, and the 📍 button no longer reappears.
  - Owned-item lists are kept per account. The avatar ✕ no longer puts removed items back. The wear-limit click no longer swallows clicks.
  - Fewer requests: inventory counts, geo lookups, the Claude bridge and paused timers in background tabs.
  - Settings export leaves out the Claude pairing code and the RAM password. "Toggle all" no longer turns on auto-decline, outbound protection, the Claude bridge or RAM.
  - Smaller fixes: mutual-friend pictures, the follower check, the Asset Inspector on /marketplace pages, the try-on cache, page anchors in other languages, the trade tab loading and the account edit dialog.

## New in v0.19.2
- "Most played" on Home is now a compact strip to the right of the Home title (top 5, icon + hours) instead of a big panel.

## New in v0.19.1
- 3D viewer: models now show **solid** by default; a new **Ghost** button switches to the see-through look.

## New in v0.19.0
- **⭐ Favorites in Roblox's left menu** (opens your favorited experiences), placed under Trade.
- **⇅ Sort menu** button under the left menu: drag rows or use ▲ ▼, 👁 to hide a row, ↺ Reset for Roblox's order, ✓ Done to save. Saved in this browser.

## New in v0.18.1
- Outfit view layout fixed: the dialog widens, the 3D viewer (with its readable side panel) spans the top, and items fill a multi-column grid below.

## New in v0.18.0
- **Click an outfit** in someone's 👕 Outfits dialog to open it:
  - Their avatar in that outfit, **3D with auto-rotate** (drag to turn, zoom) or **2D**.
  - Every item, grouped: accessories, layered clothing, **classic clothing** (shirt / pants / T-shirt), body & head, **animations & emotes**. Each shows its picture, type and current price.
  - Per item: click to open its page in a new tab, 🔗 copy its link, **ℹ Stats** (full Asset Inspector: details, creator, textures, 3D explorer) and ⬇ download (OBJ / FBX / mesh / texture / clothing template).
  - Copy all item links or IDs at once; "← All outfits" goes back.

## New in v0.17.1
- **⚡ and 🔗 in the extension popup** too: each account under "Switch account" has ⚡ (switch + join its last server, or its backup link) and 🔗 (set the backup game / private server link inline). Works even with no Roblox tab open: it opens one and joins from there.

## New in v0.17.0
- **⚡ Fast join** in the Accounts menu: switches to the account and joins **the last server it was in**, including private servers.
  - Once a minute the extension notes what the signed-in account is playing (and whether it's a private server), per account, in this browser.
  - If that server has ended, it joins the account's **backup**: a game link, a private server link (`?privateServerLinkCode=` or a roblox.com/share link) or a place ID, set from ⋮ → "Backup game / private server". With no backup it joins a new server of the last game.
  - Hover ⚡ to see what it will join.
- **Join buttons now start Roblox with the account signed in to the browser** (like Roblox's own Play button), so switching accounts and joining always match.

## New in v0.16.0
- **Accounts button in Roblox's top bar** (left of your name, on every Roblox page): a compact list of your saved accounts with search, one-click **Switch**, ⋮ menu (open profile, pin, favorite, edit), **Add / update current account**, **Sign in another account** and **Manage all ↗**.
  - The full Account Manager page (pages/accounts.html) is unchanged and still opens from "Manage all", the popup and settings.
  - The list is an extension page shown in a frame, so saved logins never reach the Roblox page. A PIN lock, if set, is asked for right in the menu.

## New in v0.15.0
Four BTRoblox-style options (off by default; turn them on in settings):
- **No accessory limits in the editor** (Avatar): clicking an accessory you aren't wearing adds it on top instead of swapping out one of the same kind.
- **No layered clothing limits in the editor** (Avatar): clicking a layered item (jacket, sweater, shirt, pants, shoes, dress…) puts it on the outside of what you wear instead of replacing it.
  - The editor refreshes afterwards, because Roblox's editor would otherwise undo it on your next click.
  - Roblox's server still has the final say on what it accepts; if it refuses an item you're told.
- **Show owned items in the Marketplace** (Avatar): a green ✓ on items and bundles you own.
- **Show friend usernames** (Home): friend tiles show the real @username instead of the display name (hover for the display name).

## New in v0.14.0
- **Game passes** (Experience Extras on a game page): on sale / off sale and owned / not owned filters, sort by price, date or name, and **view as any player**: type a name and pick from the suggestions to see which passes they own.
- **Badges: compare with a player**: your progress ring next to theirs, both dates on every badge (missing ones greyed out), filters like "Only I have", "Only they have", "We both have", and sorting by game order, rarity or date.
- **Server region map** (🗺 Region map in Server Browser+): a world map with a dot per server region (bigger = more servers; hover for ping, players and distance), scroll to zoom, drag to move, click to show only that region, "Join best in selected", and "Set selected as preferred". Locating servers needs you signed in.

## New in v0.13.0
- **Customize layout** on Home and Charts (button at the top of the page):
  - Drag sections (or use ↑ ↓) into any order; untick to hide.
  - Per section (✎): hide, collapse to one row, shuffle, carousel or grid (show all) layout, pictures-only / small / large tiles, hide player counts or ratings.
  - Saved per page in this browser; "Reset this section" and "Reset everything".

## New in v0.12.0
- **Avatar sidebar** under your avatar on the avatar page:
  - **Outfit cost** of what you're wearing (plus how many items are off sale or free).
  - **Currently wearing** grid: hover an item and click the red ✕ to take it off. ＋ opens the Marketplace.
  - **Redraw avatar** refreshes Roblox's picture in place.
  - **Body**: R6 / R15, a body figure in your skin colors (click it for skin tone by body part: All, head, torso, arms, legs, from Roblox's palette or any color), a triangle pad for body type and proportion, a square pad for height and width, and a head-size slider. Changes save as soon as you let go.

## New in v0.11.1
- **Compact Avatar Editor+**: now sits in the left column under your avatar preview, with collapsible sections (avatar type, body colors, scales, quick equip, saved outfits).
- **Avatar page search bar**: filters the items on screen as you type and searches everything you own that can be worn, with a Wear button that keeps your other items on.
- **Inventory counts and search**: every category shows how many items it has (e.g. Head 793). Search covers the whole category or all categories, not just the loaded page.

## New in v0.11.0: use Claude Code for trading
Claude Code can now read your Roblox trades through the extension and tell you which are wins or losses.
It is **read-only**: Claude can't accept, decline, counter or send trades. You do that on Roblox.

**Setup (once, on each computer):**
1. Install [Node.js](https://nodejs.org) if you don't have it.
2. In a terminal, register the bridge with Claude Code (use the folder you loaded the extension from):
   ```
   claude mcp add roblox-trades --scope user -- node "C:\path\to\Roblox All-in-One\claude-bridge\server.js"
   ```
3. Start Claude Code and ask: *"connect to my Roblox trades"*. Claude shows a pairing code like `RAIO-XXXX-XXXX`.
4. In the extension settings, under **Rolimons & Trading**, turn on **Connect Claude Code** and paste the code. The status line turns to "connected" within about 30 seconds. Stay signed in to roblox.com in that browser.

**Then ask things like:**
- "Which of my inbound trades are wins?"
- "Check my outbound trades. Should I cancel any?"
- "What's DC worth, and is my Fedora for his Frigidus fair?"
- "What could I offer from my limiteds to get a Dominus?"

**What Claude can see:** inbound, outbound, completed and inactive trades (up to 25 at a time) with every item's Rolimons value, RAP, demand, trend and projected / hyped / rare flags; your own limiteds; item lookups by name or acronym.

**How it works:** `claude-bridge/server.js` is a small MCP server with no dependencies. Claude Code starts it, and it listens only on 127.0.0.1. The extension connects to it with the pairing code (saved in `~/.roblox-all-in-one/`). Web pages can't connect; only browser extensions can, and only with the code. Your Roblox login never leaves the browser: the extension does the Roblox requests and only sends the trade data to Claude.

## New in v0.10.0
- **Server regions**: city, country and distance for each server, a region filter, "Closest" sort, and a **Join nearest** button (or set a preferred region like "Frankfurt" or "US" in settings). Region lookups now go over HTTPS (ipwho.is) and each data-center block is looked up once. Needs you signed in.
- **Price history chart** on limited items: RAP line plus daily sales, 30 days / 90 days / 1 year / all, with RAP, total sales and original price. Roblox's own data for many items stops in early 2025; the chart says so.
- **Ctrl+K** now searches players, limiteds (by name or Rolimons acronym, e.g. "DC") and experiences. 🔎 on a player row opens the server finder.
- **All experiences** button on profiles and communities: every experience with visits, players, update date and sorting. For communities it also lists ones that aren't public.
- **Profile extras**: "Follows you" tag, account value from public limiteds, and a saved-outfits viewer with copyable item IDs.
- **Live values on roblox.com/trades**: open a trade and see win/loss, value and RAP for each side, a value tag on every item and a projected warning. Values are at most a minute old and recalculate on every trade you open.
- **Less duplication**: removed things Roblox already shows (owned / price / favorites on item pages; created, updated, genre and server size on game pages; owner and member count on communities). Live counters and the profile Join button are now off by default because Roblox has its own.

## New in v0.9.0
- **Player server finder** (Ctrl+Shift+F, or "Find their server" on profiles and "Find a player in this game" on game pages): type a player and join their server. Friends who share their status are found instantly. Anyone else in a public server is found by scanning the game's servers and matching their avatar picture. Needs you signed in. It can't find players in private servers, players who block joins, or players who changed their avatar in the last few minutes. If Roblox stops sharing who is in each server, it says so instead of guessing.

## New in v0.8.0
- **Inventory on profiles**: the player's inventory at the bottom of their profile, with Roblox's categories (Accessories → Head/Face/Neck/…, Classic Clothing, Bundles, Passes, Places, Badges and more), name filter, limited tags and Load more. Needs the player's inventory to be public. Badges need you signed in.
- **Check a player** in Experience Extras: type a username, ID or profile link to see which game passes (works signed out) and badges (needs sign-in) that player owns.
- **Hover try-on**: hold the mouse over an item card for a moment to see it on your avatar, rendered by Roblox. Needs you signed in.
- **Stack wear**: "＋ Wear (keep my other items)" on item pages, and Alt+click in the avatar editor, adds an item without Roblox taking off your others or resetting their position/rotation/scale. Roblox still enforces its own limits and tells you if it refuses.

## Downloads (v0.7.0)
Every download button in the Asset Inspector opens a format picker:
- **3D models** (meshes, hats, accessories, gear): **OBJ** (with .mtl and texture), **FBX** (binary, opens in Blender, Maya, Unity), or the original Roblox **.mesh**.
- **Textures and images**: **PNG**, **WebP** or **JPEG**.
- **Classic clothing** (shirts, pants, t-shirts): the original **template image** in PNG, WebP or JPEG.
- **Original file**: the Roblox file exactly as stored (.rbxm opens in Roblox Studio).

## New in Phases 3–6
**Profiles & friends**: user ID, exact join date and account age, live presence with an instant **Join** button, previous usernames, mutual friends and communities, private labels and notes, avatar PNG download and 3D view, limiteds inventory with total RAP and Rolimons value, a **banned profile viewer**, and **unfriend detection** (a card in the popup with their avatar, display name and @username, a red number on the extension icon, and a full history in settings; the alert has its own on/off switch).

**Avatar & marketplace**: market info on item pages (owned, price, lowest resale, remaining stock, off-sale countdown, created/updated, restrictions). **Avatar Editor+** on the avatar page: R6/R15, any body color, scales, wear by ID, unequip all, copy another user's look, and unlimited saved outfits with import/export.

**Account Manager PIN lock**: optional PIN (at least 6 characters, digits or letters). Saved logins are then encrypted (AES-256) and need the PIN once per browser session, with auto-lock after a set time. It stops casual access on a shared PC; it is not protection against someone who copies your browser profile.

**Trading** (popup → Trade Center): inbound/outbound/completed/inactive trades with Rolimons value and RAP per side, win/loss in value and %, demand, trend, projected warnings, serials (can be hidden), decline and bulk decline, a value calculator with name/acronym search, desktop notifications for new trades. **Auto-decline** and **outbound protection** are off by default; turn them on in settings → Rolimons & Trading and pick a loss threshold. The extension never accepts a trade.

**Robux & Economy** (popup → Robux & Economy): balance, pending Robux, earned/spent per day/week/month/year, spending by experience and by month, cash estimates, transactions with filters and CSV export.

**Privacy**: streamer mode (Ctrl+Shift+H) blurs Robux, email, phone, birthday and optionally your name. Hide experiences and items by keyword or creator.

**Communities & Home**: community info strip (ID, owner, members, join type, your role). "Your most played" row on Home.

**Themes**: presets (Midnight, Ocean, Sakura, Forest, Sunset, Monochrome) or custom colors, background image with dimming, glass blur, rounded corners, font. Dark themes switch Roblox to its own dark mode so text stays readable. Turning the theme off puts Roblox back to its own light or dark mode.

**Developer**: diagnostics card in settings that checks sign-in, the Roblox APIs, Rolimons and storage.

## Not built yet (listed in settings as planned)
Things Roblox doesn't expose publicly (server uptime/version, last online time, balance history), values inside Roblox's own trade window, Rolimons trade ads, home row reordering, per-page themes and a few others.

## Notes
- File inspection uses your own Roblox login, so you can only open files Roblox lets your account load.
- Rolimons data is cached for 10 minutes.
- Server regions: the extension asks Roblox for the server address, then looks up its city on ip-api.com. Only the Roblox server IP is sent, nothing about you.
- Roblox no longer publishes server uptime or version, so those are not shown.
- Bundles three.js (MIT) and fzstd (MIT); licenses are in `lib/`.
