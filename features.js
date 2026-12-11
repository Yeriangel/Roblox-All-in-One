// Feature registry shared by the settings dashboard, popup and content scripts.
// "live" features have a working implementation. "planned" ones are listed so nothing is forgotten,
// but they show no toggle until they actually work.
(function (root) {
  const CATEGORIES = [
    { id: 'items', name: 'Asset Inspector & Items' },
    { id: 'trading', name: 'Rolimons & Trading' },
    { id: 'detector', name: 'Limited Detector' },
    { id: 'general', name: 'General' },
    { id: 'games', name: 'Games & Servers' },
    { id: 'profiles', name: 'Profiles & Friends' },
    { id: 'avatar', name: 'Avatar & Marketplace' },
    { id: 'economy', name: 'Robux & Economy' },
    { id: 'communities', name: 'Communities' },
    { id: 'home', name: 'Home & Navigation' },
    { id: 'themes', name: 'Themes & Customization' },
    { id: 'privacy', name: 'Privacy & Streamer Mode' },
    { id: 'accounts', name: 'Account Manager' },
    { id: 'developer', name: 'Developer Tools' }
  ];

  // id, category, name, description, default value, source extensions
  const LIVE = [
    ['fastJoin', 'accounts', 'Fast join (\u26a1 in the Accounts menu)', 'A \u26a1 button next to each account: switches to it and joins the last server that account was in, including private servers. The extension checks once a minute what the signed-in account is playing and remembers it. If that server has ended, it joins the backup game or private server link you set for the account (\u22ee menu), otherwise a new server of the last game. Join buttons also start Roblox with the account signed in to the browser.', true, 'RoPro'],
    ['ramLaunch', 'accounts', 'Use Roblox Account Manager for \u26a1', 'For people who run several Roblox windows with Roblox Account Manager (RAM). \u26a1 asks RAM to start that account in its last server (private servers included) or its backup game, so the browser stays signed in as it is and each account opens in its own Roblox window. In RAM: Settings \u2192 turn on "Enable Web Server" and "Allow LaunchAccount", set a password (6+ letters or numbers), restart RAM. Then type the same password below. The account must also be saved in RAM.', false, 'Roblox All-in-One'],
    ['ramPort', 'accounts', 'Roblox Account Manager port', 'The "Web Server Port" in RAM\u2019s settings (7963 unless you changed it).', 7963, 'Roblox All-in-One', { type: 'number', min: 1, max: 65535 }],
    ['ramPassword', 'accounts', 'Roblox Account Manager password', 'The web server password set in RAM. It is kept in the extension\u2019s settings and left out of settings exports.', '', 'Roblox All-in-One', { type: 'text', placeholder: 'Password from RAM', max: 64, secret: true }],
    ['navSort', 'home', 'Sort Roblox\u2019s left menu + Favorites', 'Adds \u2b50 Favorites (your favorited experiences) to Roblox\u2019s left menu, and a \u201c\u21c5 Sort menu\u201d button under it: drag rows or use \u25b2 \u25bc to reorder, \ud83d\udc41 to hide a row, \u21ba Reset to go back to Roblox\u2019s order. Saved in this browser.', true, 'RoPro'],
    ['messagesReadAll', 'home', 'Read all messages button', 'A small "Read" button on the Messages row of Roblox\u2019s left menu. One click marks every unread message as read and clears the count.', true, 'Roblox All-in-One'],
    ['navAccounts', 'accounts', 'Accounts button in Roblox\u2019s top bar', 'An \u201cAccounts\u201d button next to your name on every Roblox page. It opens a compact list of your saved accounts with search, one-click Switch, pin and favorite, and Add / update current account. The full Account Manager page is still available from it.', true, 'RoPro'],
    ['assetInspector', 'items', 'Asset Inspector panel', 'Adds an inspector under every catalog item and bundle with IDs, type, dates and creator details.', true, 'RoSeal, BTRoblox'],
    ['originalCreator', 'items', 'Original creator detection', 'Shows who uploaded the mesh, textures and other files inside the item, and the owner of a group creator. Useful when a group publishes someone else\'s work.', true, 'New'],
    ['dependencyExplorer', 'items', 'Dependency explorer', 'Lists every mesh, image, sound, animation and model the item uses, with thumbnails, creators, IDs, search, type filter and recursive inspection.', true, 'RoSeal, BTRoblox'],
    ['dependencyDepth', 'items', 'Recursive dependency depth', 'How many levels deep the explorer follows dependencies of dependencies (1 to 3).', 2, 'New', { type: 'number', min: 1, max: 3 }],
    ['textureViewer', 'items', 'Texture & clothing template viewer', 'Shows the original texture or clothing template image (shirts, pants, T-shirts, decals) at full resolution with size info and download.', true, 'RoSeal, BTRoblox'],
    ['modelExplorer', 'items', '3D model explorer', 'Opens an interactive 3D viewer (rotate, zoom, wireframe) for accessories, gear, bundles and clothing.', true, 'BTRoblox, RoSeal'],
    ['assetDownload', 'items', 'Download buttons', 'Download meshes and accessories as OBJ, FBX or .mesh, textures and clothing templates as PNG, WebP or JPEG, or the original Roblox file.', true, 'BTRoblox, RoSeal'],
    ['rolimonsButton', 'trading', 'Open on Rolimons button', 'Adds an "Open on Rolimons" button next to limited item names.', true, 'RoPro, RoValra'],
    ['rolimonsValues', 'trading', 'Rolimons values on item pages', 'Shows RAP, Value, Demand, Trend, Projected, Hyped and Rare badges for limited items.', true, 'RoPro, RoValra'],
    ['rolimonsProfile', 'trading', 'Rolimons link on profiles', 'Adds a Rolimons player link on user profiles.', true, 'RoPro'],
    ['meshPreview', 'items', 'Per-mesh 3D preview', 'Open any single mesh from the dependency list in 3D (Roblox mesh formats 1 to 6), try the item\'s textures on it and export it as OBJ.', true, 'BTRoblox'],
    ['updateCheck', 'general', 'Check for updates', 'Looks for a new version every 2 hours and when the browser starts. Turn it off to check only from the Updates card below.', true, 'Roblox All-in-One'],
    ['updateAuto', 'general', 'Install updates automatically', 'When a new version is found, it downloads and installs by itself, and the extension restarts with a notification saying what changed. Needs the updater helper (set up once, see Updates below). Off: you get a notification and click Update now yourself.', true, 'Roblox All-in-One'],
    ['copyIdContext', 'general', 'Copy ID context menu', 'Right-click any item, game, user or group link to copy its ID or open it on Rolimons.', true, 'BTRoblox'],
    ['hideAds', 'general', 'Hide ads', 'Hides ad banners and sponsored slots on the Roblox website.', false, 'BTRoblox'],
    ['hideChat', 'general', 'Hide chat', 'Hides the chat bar in the bottom corner of the website.', false, 'BTRoblox'],
    ['fastUserSearch', 'general', 'Fast user search (Ctrl+K)', 'Press Ctrl+K anywhere on Roblox to search players, limiteds (by name or Rolimons acronym like DC) and experiences in one box.', true, 'BTRoblox, RoSeal'],
    ['exactRobux', 'general', 'Higher Robux precision', 'Shows your exact Robux balance in the top bar instead of a rounded "1.2K".', true, 'BTRoblox'],
    ['robuxToCash', 'general', 'Robux to cash estimate', 'Shows roughly how much your Robux are worth in dollars next to the balance.', false, 'BTRoblox, RoValra'],
    ['robuxRate', 'general', 'Robux to cash rate ($ per Robux)', 'Rate used for the cash estimate. 0.0038 is the DevEx rate; ~0.0125 is the purchase price.', 0.0038, 'BTRoblox', { type: 'number', min: 0, max: 1, step: 0.0001 }],
    ['gameIds', 'games', 'Place & universe IDs', 'Shows the place ID and universe ID with copy buttons, the avatar type, and whether the place is uncopylocked (the rest is already on Roblox\'s page).', true, 'RoSeal, RoValra'],
    ['liveCounters', 'games', 'Live players, visits, favorites & likes', 'Extra copy of the players, visits, favorites and likes counters that refreshes every 15 seconds. Off by default because Roblox already shows these numbers (without refreshing).', false, 'RoPro, BTRoblox'],
    ['quickJoin', 'games', 'Quick Play, random, smallest & rejoin', 'One-click buttons to join the best server, a random server, the smallest server, or the last server you joined from here.', true, 'RoPro, RoValra, BTRoblox'],
    ['nearestJoin', 'games', 'Nearest server button', 'A \ud83c\udfaf Nearest server button next to Quick Play: checks where open servers are and joins the closest one (or one in your preferred region). Tick \u201cAlways\u201d to make \u26a1 Quick Play do this for that game. Distance is used because Roblox does not tell your ping to a server before you join. Needs you signed in.', true, 'RoPro'],
    ['serverBrowser', 'games', 'Server Browser+', 'A better server list: sort by players, ping or FPS, filter by player count and ping, hide full servers, paged list.', true, 'RoPro, BTRoblox, RoSeal'],
    ['preferredRegion', 'games', 'Preferred server region', 'City or country code (e.g. Frankfurt, US, Tokyo). If set, the server browser\u2019s join button looks for a server there instead of the nearest one.', '', 'RoValra, RoPro', { type: 'text' }],
    ['serverRegions', 'games', 'Server regions & map', 'Shows each server\u2019s city and distance, a region filter, sort by closest or ping, \u201cJoin nearest\u201d, and an interactive world map: dots per region (size = servers, hover for ping and players), scroll to zoom, drag to move, click a region to filter, set it as your preferred region. Locating servers needs you signed in.', true, 'RoValra, RoPro, BTRoblox'],
    ['serverInviteLinks', 'games', 'Server invite links', 'Copy a link that drops a friend straight into a specific server.', true, 'RoPro'],
    ['gamePassesViewer', 'games', 'Game passes: filters & view as player', 'Every game pass with price and whether you own it, filtered by on sale / off sale and owned / not owned, sorted by price, date or name. Start typing a username to pick any player and see which passes they own (when their inventory is public).', true, 'RoValra, BTRoblox'],
    ['devProductsViewer', 'games', 'Developer products viewer', 'Lists the experience\'s developer products with price and product ID.', true, 'RoSeal, RoValra, BTRoblox'],
    ['subplacesViewer', 'games', 'Subplaces viewer', 'Lists every place in the experience with direct join buttons.', true, 'RoSeal, RoValra, BTRoblox'],
    ['badgesPlus', 'games', 'Badges: compare with a player', 'Every badge with today\u2019s and all-time awards and rarity. Shows your progress ring next to another player\u2019s, with both dates on each badge, and filters like only I have / only they have / we both have, sorted by game order, rarity or date earned.', true, 'BTRoblox, RoSeal'],
    ['gameBookmarks', 'games', 'Game bookmarks & playlists', 'Bookmark experiences into playlists; view them in the settings page Library.', true, 'BTRoblox'],
    ['gameNotes', 'games', 'Private notes for experiences', 'Keep a private note on any experience page. All your notes are listed (searchable, editable) in Settings \u2192 Library.', true, 'RoSeal'],
    ['playtimeTracking', 'games', 'Playtime tracking', 'Counts how long you play each experience (checks your own status once a minute). Also counts your other saved accounts when Roblox shares their status with you; see hours per account in Settings \u2192 Library.', true, 'RoPro, RoValra'],
    ['profileInfo', 'profiles', 'User ID, exact join date & account age', 'Shows the user ID with a copy button, exact join date, account age, and Banned / Verified tags on profiles.', true, 'RoSeal, BTRoblox'],
    ['profileInventory', 'profiles', 'Inventory on profiles', 'Shows the player’s inventory at the bottom of their profile with the same categories as Roblox’s inventory page (accessories, clothing, bundles, passes, places, badges and more). Needs a public inventory.', true, 'BTRoblox'],
    ['inventoryTools', 'profiles', 'Count & search on Inventory and Favorites', 'Adds a \ud83d\udd22 Count button and a search box to Roblox\u2019s Inventory and Favorites pages. Both cover the whole open category (every page), not only the items on screen. Search matches item and creator names.', true, 'Roblox All-in-One'],
    ['serverFinder', 'profiles', 'Player server finder', 'Type a player and find the server they are in: instantly for friends who share their status, otherwise by scanning the game’s public servers and matching their avatar. Ctrl+Shift+F, or the button on profiles and game pages. Needs you signed in.', true, 'RoPro, RoValra'],
    ['finderAutoJoin', 'profiles', 'Server finder: join automatically', 'Join as soon as the player’s server is found, instead of showing a Join button.', false, 'RoPro'],
    ['profileHeaderExtras', 'profiles', 'Profile extras', 'Under a profile\u2019s header: \u201cFollows you\u201d, account value (public limiteds \u00d7 Rolimons values), a saved-outfits viewer (click an outfit to see its avatar in 3D or 2D with auto-rotate and every item, including classic clothing and animations, with links, stats, textures and downloads) and every experience they made.', true, 'RoSeal, RoPro, RoValra'],
    ['profilePresence', 'profiles', 'Live presence', 'Shows whether the user is online, in a game (and which one) or in Studio. Refreshes every 30 seconds.', true, 'RoPro, RoSeal'],
    ['instantJoin', 'profiles', 'Instant join', 'Off by default: Roblox\u2019s own profile already has a Join button. A Join button on profiles that puts you straight into the server the user is in (when their privacy settings allow it).', false, 'RoPro, BTRoblox'],
    ['previousUsernames', 'profiles', 'Previous usernames', 'Lists a user\'s past usernames on their profile (click one to copy).', true, 'RoSeal, RoPro'],
    ['mutuals', 'profiles', 'Mutual friends & communities', 'Shows friends and communities you have in common with the user.', true, 'RoPro, RoSeal'],
    ['userNotes', 'profiles', 'Private labels & notes for users', 'Add a colored label and a private note to any user. Stored only in this browser.', true, 'RoSeal, RoPro'],
    ['avatarDownload', 'profiles', 'Avatar download & 3D', 'Download a user\'s avatar as PNG, view it in 3D, or copy the IDs of what they are wearing.', true, 'BTRoblox, RoSeal'],
    ['limitedsInventory', 'profiles', 'Limiteds inventory & account value', 'View a user\'s limited items with total RAP and Rolimons value (if their inventory is public).', true, 'RoPro, Rolimons'],
    ['bannedProfiles', 'profiles', 'Banned profile viewer', 'When a profile is banned, shows its name, join date, description, previous usernames and communities instead of an error page.', true, 'RoSeal, RoValra'],
    ['unfriendDetection', 'profiles', 'Unfriend detection', 'Checks your friend list every 30 minutes and records who unfriended you and who became your friend, with the date. See it all on the Friend stats page (popup → Friend stats).', true, 'RoPro, RoSeal'],
    ['fastUnfriend', 'profiles', 'Fast Unfriend button', 'Adds an Unfriend button to every card on your My Friends page, so you don\u2019t have to open the \u22ef menu. People you remove this way are marked \u201cYou unfriended\u201d in your friend history and don\u2019t set off the unfriend alert.', true, 'Roblox All-in-One'],
    ['fastUnfriendConfirm', 'profiles', 'Fast Unfriend: click twice', 'The first click asks \u201cSure?\u201d and the second click unfriends, so a slip of the mouse can\u2019t remove a friend. Turn off for true one-click unfriending.', true, 'Roblox All-in-One'],
    ['unfriendAlert', 'profiles', 'Unfriend alert', 'Tells you when someone unfriends you: a red number on the extension icon and a card at the top of the popup with their avatar, display name and @username. Turn it off to keep only the quiet history here.', true, 'RoPro, RoSeal'],
    ['friendGameAlerts', 'profiles', 'Friend game alerts', 'A \ud83d\udd14 button on profiles: get a desktop notification when that person starts playing, with a Join button when Roblox shares their server with you (usually friends). Checked once a minute; manage the list in Settings \u2192 Library.', true, 'RoPro'],
    ['marketInfo', 'avatar', 'Market info on item pages', 'Adds what Roblox\'s item page leaves out: created and updated dates, off-sale countdown and where it is sold.', true, 'RoSeal, BTRoblox, RoPro'],
    ['hoverTryOn', 'avatar', 'Hover try-on', 'Hold the mouse over any item for a moment to see it on your current avatar, rendered by Roblox. Needs you signed in.', true, 'RoPro, BTRoblox'],
    ['hoverTryOnDelay', 'avatar', 'Hover try-on delay (ms)', 'How long to hold the mouse over an item before it is tried on.', 600, 'RoPro', { type: 'number', min: 200, max: 3000 }],
    ['stackWear', 'avatar', 'Stack wear (keep other items)', 'Adds a "Wear (keep my other items)" button on item pages, and a "Stack accessories" switch on the avatar page: while it is on (or while you hold Alt), clicking an accessory adds it to the ones you wear, for example 2 hairs or 3 back items, and clicking a worn one takes it off. Shirts, faces and bodies still swap as normal. Roblox still enforces its own limits.', true, 'BTRoblox, RoSeal'],
    ['priceHistory', 'avatar', 'Price history chart', 'On limited items: RAP line and daily sales volume from Roblox\u2019s own resale data, with 30 day / 90 day / 1 year / all ranges, plus RAP, total sales and original price.', true, 'RoValra, RoSeal, RoPro'],
    ['avatarSidebar', 'avatar', 'Avatar sidebar', 'Under your avatar on the avatar page: outfit cost, a Currently wearing grid (click \u2715 to take an item off), a body figure that opens skin tone by body part (palette or any color), a triangle pad for body type and proportion, a square pad for height and width, a head-size slider, and a Redraw button that refreshes the picture.', true, 'RoPro'],
    ['outfitFiles', 'avatar', 'Save other people\u2019s outfits', 'When you open someone\u2019s outfit on their profile: \ud83d\udcbe Save to my outfits (wear it later from Avatar Editor+ \u2192 Saved outfits) or \u2b07 save it as a file. Each saved outfit also gets an Owned? check (which items you have, and the price of the rest) and its own file button. Wearing skips items you don\u2019t own.', true, 'Roblox All-in-One'],
    ['noAccessoryLimits', 'avatar', 'No accessory limits in the editor', 'In the avatar editor, clicking an accessory you are not wearing adds it on top instead of Roblox swapping out one of the same kind (e.g. many hats or hair). It fills the item into Roblox\u2019s own \u201cAdvanced\u201d accessory list behind the scenes, so it is instant and the editor stays in step (no reload). Where the editor shows no Advanced button, it falls back to adding it directly and refreshing the editor. Roblox\u2019s server still has the final say: if it refuses an item, you are told why.', false, 'BTRoblox'],
    ['noLayeredLimits', 'avatar', 'No layered clothing limits in the editor', 'In the avatar editor, clicking a layered clothing item you are not wearing (jacket, sweater, shirt, pants, shoes, dress\u2026) adds it on the outside of what you already wear instead of replacing it, so you can stack several of the same kind. The editor then refreshes. Roblox\u2019s server still has the final say.', false, 'BTRoblox'],
    ['marketOwned', 'avatar', 'Show owned items in the Marketplace', 'A small green \u2713 on Marketplace items and bundles you already own. Each item is checked once and remembered for an hour.', false, 'BTRoblox'],
    ['avatarSearch', 'avatar', 'Search bar on the avatar page', 'Type to filter the items on screen and search everything you own that can be worn. A Filter button opens: Emissive (glowing items), Particles & FX, Made by (Me, Roblox or any creator name), item type (hats, hair, neck, back, gear and more), and sorting by most favorited, most recent, or Robux worth high to low / low to high. Emissive and FX read each item file once and remember the answer. Every result has a Wear button that keeps your other items on.', true, 'RoPro, BTRoblox'],
    ['marketFx', 'avatar', 'By FX filter on the Marketplace', 'A "By FX" button above the Marketplace results that shows only accessories with effects (particles, fire, smoke, sparkles, beams, trails, lights). Gear and bundles are hidden. Each item file is checked once and remembered.', true, 'RoValra'],
    ['avatarEditorPlus', 'avatar', 'Avatar Editor+', 'Adds a panel to the avatar editor: R6/R15, custom hex body colors, scales, wear by ID, unequip all, copy another user\'s look, and unlimited saved outfits stored in this browser.', true, 'RoPro, BTRoblox, RoSeal'],
    ['tradeCenter', 'trading', 'Trade Center', 'A full trade page: inbound/outbound/completed/inactive trades with Rolimons value and RAP for each side, win/loss in Robux and %, demand, trend, projected warnings, trade age, decline and bulk decline. Open it from the popup or the Roblox trades page.', true, 'RoPro, Rolimons'],
    ['tradeCalculator', 'trading', 'Trade value calculator', 'Search any limited by name or acronym, add items to both sides and see value, RAP and win/loss (in the Trade Center).', true, 'RoPro, Rolimons'],
    ['limitedDetector', 'detector', 'Limited deal detector', 'Watches expensive limiteds and sends a desktop notification the moment one is listed far below its worth, for example a 100K item for R$ 500. It only tells you. It never buys, unless you turn on Auto Buy yourself in the Trade Center\u2019s Sniper tab. It runs while the browser is open.', false, 'Roblox All-in-One'],
    ['ldInterval', 'detector', 'Check every', 'How often to check prices (pick seconds or minutes below). Fastest: 5 seconds. Each check asks Roblox for about one price list per 100 watched items, so very fast checks can make Roblox slow you down; the detector then pauses for a minute.', 30, 'Roblox All-in-One', { type: 'number', min: 1, max: 3600 }],
    ['ldIntervalUnit', 'detector', 'Check every: seconds or minutes', 'The unit for "Check every".', 'seconds', 'Roblox All-in-One', { type: 'select', options: [['seconds', 'Seconds'], ['minutes', 'Minutes']] }],
    ['ldMinValue', 'detector', 'Item worth at least (R$)', 'Only watch limiteds worth this much or more. 100,000 watches about 430 items; 1,000,000 about 160.', 100000, 'Roblox All-in-One', { type: 'number', min: 1000, max: 100000000000 }],
    ['ldMaxPrice', 'detector', 'Selling for at most (R$)', 'Notify when the cheapest listing of a watched item is this price or lower.', 500, 'Roblox All-in-One', { type: 'number', min: 1, max: 100000000000 }],
    ['ldExtraRules', 'detector', 'More rules (optional)', 'Extra "worth:price" pairs, separated by commas. Example: 1M:5000, 250K:1000 also notifies for 1M+ items under R$ 5,000 and 250K+ items under R$ 1,000. K, M and B work.', '', 'Roblox All-in-One', { type: 'text', placeholder: 'e.g. 1M:5000, 250K:1000', max: 500 }],
    ['ldWorth', 'detector', 'Worth is measured by', 'Rolimons value (RAP for items without a value), or RAP only.', 'value', 'Roblox All-in-One', { type: 'select', options: [['value', 'Rolimons value, else RAP'], ['rap', 'RAP only']] }],
    ['ldSticky', 'detector', 'Keep alerts on screen', 'The notification stays until you close it, so you don\u2019t miss one.', true, 'Roblox All-in-One'],
    ['ldRepeatMins', 'detector', 'Repeat the same alert after (minutes)', 'If the same listing is still there, notify again after this many minutes. A cheaper listing always notifies right away.', 10, 'Roblox All-in-One', { type: 'number', min: 1, max: 1440 }],
    ['tradeNotifier', 'trading', 'Trade notifier', 'Desktop notification for each new inbound trade, with its value win/loss. Checks every 2 minutes.', true, 'RoPro'],
    ['tradeNotifyCompleted', 'trading', 'Trade completed alerts', 'Desktop notification when one of your trades completes. Click it to open the Trade Center.', true, 'Roblox All-in-One'],
    ['valueHistory', 'trading', 'Inventory value history', 'Records the total RAP and Rolimons value of your limiteds once a day (while the browser is open) and draws it as a graph in Trade Center \u2192 Value history.', true, 'Roblox All-in-One'],
    ['priceAlerts', 'trading', 'Price alerts', 'A \ud83d\udd14 Price alert button on item pages: get a desktop notification when an item\u2019s lowest price, RAP or Rolimons value goes below or above a number you choose. Checked every 10 minutes; manage alerts in Trade Center \u2192 Price alerts.', true, 'Roblox All-in-One'],
    ['tradeSearch', 'trading', 'Trade search', 'Trade Center \u2192 Search: find past trades by player name or item name across completed, inactive, inbound and outbound trades. Trade details are saved after the first load, so later searches are instant.', true, 'Roblox All-in-One'],
    ['autoDecline', 'trading', 'Auto-decline bad inbound trades', 'Automatically declines new inbound trades where you would lose at least the percentage below. Never accepts anything. Declined trades are listed in the Trade Center log.', false, 'RoPro'],
    ['autoDeclineThreshold', 'trading', 'Auto-decline: minimum loss (%)', 'Inbound trades losing at least this much value are declined when auto-decline is on.', 20, 'RoPro', { type: 'number', min: 1, max: 100 }],
    ['declineProjected', 'trading', 'Auto-decline trades that give you projected items', 'When auto-decline is on, also declines trades where you would receive a projected item.', false, 'RoPro'],
    ['outboundProtection', 'trading', 'Outbound trade protection', 'Cancels your own outbound trades if values change and you would lose at least the percentage below.', false, 'RoPro'],
    ['outboundThreshold', 'trading', 'Outbound protection: minimum loss (%)', 'Outbound trades losing at least this much value are cancelled when protection is on.', 10, 'RoPro', { type: 'number', min: 1, max: 100 }],
    ['tradePageValues', 'trading', 'Live values on Roblox\u2019s trades page', 'When you open a trade on roblox.com/trades: win/loss, value and RAP for each side, a value tag on every item and a projected warning. Uses Rolimons values at most a minute old and recalculates on every trade you open (and every minute).', true, 'RoPro, RoValra'],
    ['claudeBridge', 'trading', 'Connect Claude Code', 'Lets Claude Code read your trades (inbound, outbound, completed, inactive), your limiteds and Rolimons values, so you can ask it which trades are a win or a loss. Read-only: Claude cannot accept, decline or send trades. Setup: run the command from the README in a terminal, ask Claude for your pairing code, paste it below.', false, 'Roblox All-in-One'],
    ['claudeToken', 'trading', 'Claude pairing code', 'The code Claude Code shows you (looks like RAIO-XXXX-XXXX). It only works on this computer.', '', 'Roblox All-in-One', { type: 'text', placeholder: 'RAIO-XXXX-XXXX', max: 20 }],
    ['tradePageLink', 'trading', 'Trade Center button on Roblox trades', 'Adds an "Open Trade Center" button to roblox.com/trades.', true, 'Roblox All-in-One'],
    ['economyDashboard', 'economy', 'Robux & Economy dashboard', 'A page with your balance, pending Robux, total earned and spent per day/week/month/year, spending by experience and by month, cash estimates, and a filterable transaction list with CSV export. Open it from the popup.', true, 'RoPro, RoSeal'],
    ['streamerMode', 'privacy', 'Streamer mode (Ctrl+Shift+H)', 'Press Ctrl+Shift+H on Roblox to blur private info. A red "Streamer mode" badge shows while it is on.', true, 'RoPro, RoSeal'],
    ['streamerActive', 'privacy', 'Streamer mode is on right now', 'The current on/off state (same as pressing Ctrl+Shift+H).', false, 'RoPro'],
    ['streamerHideRobux', 'privacy', 'Streamer mode: blur Robux', 'Blurs your Robux balance while streamer mode is on.', true, 'RoPro'],
    ['streamerHideNames', 'privacy', 'Streamer mode: blur your name in the top bar', 'Blurs your username/display name in the navigation bar. Email, phone and birthday on settings pages are always blurred.', false, 'RoSeal'],
    ['blocklist', 'privacy', 'Block experiences & items', 'Hides experience and item cards that match the keywords or creators below.', true, 'RoSeal, BTRoblox'],
    ['blockedKeywords', 'privacy', 'Blocked keywords', 'Comma-separated words. Cards whose title contains one are hidden (e.g. "tycoon, obby").', '', 'RoSeal', { type: 'text', placeholder: 'tycoon, simulator', max: 2000 }],
    ['blockedCreators', 'privacy', 'Blocked creators', 'Comma-separated creator names (users or communities).', '', 'RoSeal', { type: 'text', placeholder: 'SomeStudio, @someuser', max: 2000 }],
    ['communityInfo', 'communities', 'Community info strip', 'Shows the community ID, join type, locked status, ownerless warning, shout date, your own role and every experience it has (Roblox already shows the owner and members).', true, 'RoSeal, BTRoblox'],
    ['friendUsernames', 'home', 'Show friend usernames', 'Friend tiles on Home, profiles and the friends page show each friend\u2019s real @username instead of their display name (hover to see the display name).', false, 'BTRoblox'],
    ['homeLayout', 'home', 'Customize Home & Charts layout', 'A \u201cCustomize layout\u201d button on Home and Charts: drag sections into any order, hide them, collapse to one row, shuffle, carousel or grid layout, pictures-only / small / large tiles, and hide player counts or ratings. Saved per page in this browser.', true, 'RoPro, BTRoblox'],
    ['homeMostPlayed', 'home', 'Your most played row', 'Adds a row to Home with the experiences you played most (from playtime tracking).', true, 'RoPro'],
    ['diagnostics', 'developer', 'Diagnostics panel', 'Shows a diagnostics card in this settings page: sign-in status, Roblox API checks, Rolimons cache age, storage use and permissions.', true, 'Roblox All-in-One'],
    ['themeEngine', 'themes', 'Theme engine', 'Restyles roblox.com with the preset or custom colors below.', false, 'RoPro, BTRoblox'],
    ['themePreset', 'themes', 'Theme preset', 'Pick a preset, or Custom to use your own background and accent colors.', 'midnight', 'RoPro', { type: 'select', options: [['midnight', 'Midnight'], ['ocean', 'Ocean'], ['sakura', 'Sakura'], ['forest', 'Forest'], ['sunset', 'Sunset'], ['mono', 'Monochrome'], ['custom', 'Custom'], ['off', 'Off']] }],
    ['themeBg', 'themes', 'Custom background color', 'Used with the Custom preset.', '#101216', 'RoPro', { type: 'color' }],
    ['themeAccent', 'themes', 'Custom accent color', 'Buttons, links and active tabs. Used with the Custom preset.', '#00a2ff', 'RoPro', { type: 'color' }],
    ['themeBgImage', 'themes', 'Background image URL', 'Optional https:// image shown behind every page (any preset).', '', 'RoPro', { type: 'text', placeholder: 'https://…/wallpaper.jpg', max: 1000 }],
    ['themeDim', 'themes', 'Background image dimming (%)', 'Darkens the background image so text stays readable.', 50, 'RoPro', { type: 'number', min: 0, max: 90 }],
    ['themeBlur', 'themes', 'Glass blur (px)', 'Blurs what is behind the top bar and panels. 0 = off.', 0, 'RoPro', { type: 'number', min: 0, max: 30 }],
    ['themeRadius', 'themes', 'Corner rounding (px)', 'Rounds buttons, cards and panels. 0 = Roblox default.', 0, 'RoPro', { type: 'number', min: 0, max: 30 }],
    ['themeFont', 'themes', 'Font', 'Font used across the site (must be installed on your computer, except Builder Sans).', 'default', 'RoPro', { type: 'select', options: [['default', 'Roblox default'], ['builder', 'Builder Sans'], ['inter', 'Inter / Segoe UI'], ['rounded', 'Rounded (Nunito)'], ['mono', 'Monospace'], ['comic', 'Comic']] }],
    ['pinAutoLock', 'accounts', 'PIN auto-lock (minutes)', 'If you set a PIN in the Account Manager, lock it again after this many minutes. 0 = stay unlocked until the browser closes.', 15, 'RoSeal', { type: 'number', min: 0, max: 1440 }],
    ['accountBackup', 'accounts', 'Encrypted account backup', 'In the Account Manager page: save your accounts, their saved logins and backup links to one file locked with a password you choose, and restore it here or in another browser. Without the password the file cannot be read.', true, 'Roblox All-in-One'],
  ];

  // Planned features, grouped by category, with the phase they are scheduled for.
  const PLANNED = {
    items: [
      ['Draco-compressed mesh (v7) preview', 7], ['Asset relationship graph', 7], ['Asset export workspace', 7], ['Gear script metadata', 7]
    ],
    trading: [
    ],
    general: [],
    games: [
      ['Server uptime & version (Roblox does not expose these publicly)', 7], ['Oldest / newest server sort (needs server history tracking)', 7], ['Genre filters / popular today', 7], ['Update & event countdowns', 7], ['Game ban check, blocked countries, supported devices', 7]
    ],
    profiles: [
      ['Last online time (Roblox removed it from the public API)', 7], ['Friend list sorting & pins on the friends page', 7], ['Badge obtained dates on profiles', 7], ['Bulk unfriend / remove followers / cancel requests', 7], ['Discord link on profiles', 7]
    ],
    avatar: [
      ['Accessory positioning & rotation', 7], ['Item purchase date & last worn', 7], ['Marketplace color / creator / owned filters', 7], ['Inventory tools: archive & bulk actions', 7]
    ],
    economy: [
      ['Balance history graph (Roblox has no balance history API; would need daily tracking)', 7]
    ],
    communities: [
      ['Community folders', 7], ['Community store search', 7], ['Bulk leave communities', 7], ['Community funds & payouts view', 7]
    ],
    home: [
      ['Move favorites to top', 7], ['Hide friend activity', 7], ['Keep sidebar open', 7], ['Default tab choices', 7]
    ],
    themes: [
      ['Per-page themes', 7], ['Custom cursor & favicon', 7]
    ],
    privacy: [
      ['Privacy shortcuts (join, online status, inventory)', 7]
    ],
    accounts: [
      
    ],
    developer: [
      ['Downloadable version history', 7], ['Modify asset options', 7]
    ]
  };

  // Chrome Web Store copies are updated by the store, so they have no GitHub update check, no updater helper and no Claude bridge.
  // tools/build-store.mjs sets STORE_BUILD to true; a store install also gets an update_url in its manifest.
  const STORE_BUILD = false;
  const STORE = STORE_BUILD || !!(typeof chrome !== 'undefined' && chrome.runtime?.getManifest?.().update_url);
  const STORE_HIDDEN = ['updateCheck', 'updateAuto', 'claudeBridge', 'claudeToken']; // the Claude bridge server isn't in store copies
  if (STORE) for (let i = LIVE.length - 1; i >= 0; i--) if (STORE_HIDDEN.includes(LIVE[i][0])) LIVE.splice(i, 1);
  const DEFAULTS = {};
  for (const f of LIVE) DEFAULTS[f[0]] = f[4];

  // Text settings (passwords, pairing code, block lists, rules, URLs) live in chrome.storage.local: they never
  // sync to other devices, and they keep the synced settings far below Chrome's 8 KB limit per item.
  const LOCAL_KEYS = LIVE.filter((f) => f[6] && f[6].type === 'text').map((f) => f[0]);
  async function loadSettings() {
    const [{ settings: s = {} }, { settingsLocal: l = {} }] = await Promise.all([
      chrome.storage.sync.get('settings'), chrome.storage.local.get('settingsLocal')]);
    const out = { ...DEFAULTS, ...(s || {}) };
    for (const k of LOCAL_KEYS) out[k] = l && k in l ? l[k] : s && k in s ? s[k] : DEFAULTS[k];
    return out;
  }
  async function saveSettings(all) {
    const sync = {}, local = {};
    for (const [k, v] of Object.entries(all || {})) (LOCAL_KEYS.includes(k) ? local : sync)[k] = v;
    await chrome.storage.local.set({ settingsLocal: local });
    await chrome.storage.sync.set({ settings: sync });
  }
  // A settings change from storage events: the full merged settings before and after
  function changedSettings(ch, area, current) {
    if (area === 'sync' && ch.settings) return { ...current, ...(ch.settings.newValue || {}), ...Object.fromEntries(LOCAL_KEYS.map((k) => [k, current[k]])) };
    if (area === 'local' && ch.settingsLocal) return { ...current, ...(ch.settingsLocal.newValue || {}) };
    return null;
  }

  // Version compare for updates: isNewer('0.29.0', '0.28.0') === true
  function isNewer(a, b) {
    const p = (v) => String(v || '').trim().replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
    const x = p(a), y = p(b);
    for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0);
    return false;
  }
  // Paid features. `server` is the address of your Premium server (premium-server/SETUP.md), for example
  // 'https://raio-premium.yourname.workers.dev'. While it is empty, every feature is free.
  const PREMIUM = { server: 'https://raio-premium.mosherendi.workers.dev', features: ['limitedDetector'] };
  root.RAIO_FEATURES = { CATEGORIES, LIVE, PLANNED, DEFAULTS, LOCAL_KEYS, PREMIUM, STORE, loadSettings, saveSettings, changedSettings, isNewer };
})(typeof self !== 'undefined' ? self : this);
