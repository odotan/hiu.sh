# hiu.sh app change log

The version is written in one place only: `PAGE_VERSION` near the top of `index.html`.

## v0.0.41
- **aftpeople.net knows when not to refresh:** when aftpeople.net has a new version it counts down and refreshes. The game in its hiu.sh tab now tells it whether a refresh would lose something: a pop-up is open, a press is still being made, a hexagon is being moved, or the hiu.sh window is waiting for an answer. The countdown waits then, and otherwise goes on, where before it waited after any tap in the game.
- **Only yes or no:** the page around the game hears `{ holds: true }` or `{ holds: false }` and nothing about what it is, who plays or the key. It is sent only to a site that may show the game.
- **hiu.sh's own updates** go by the same rule, so an update no longer cuts off a press that is still being made or a hexagon being moved.

## v0.0.40
- **hiu.sh in eleven languages:** the game and the explorer open in the language of the visitor's browser: English, Spanish, Portuguese, French, German, Russian, Hebrew, Arabic, Hindi, Chinese or Japanese. The globe at the top changes it, and the pick is kept in that browser. Hebrew and Arabic run from right to left.
- **What stays as it is:** the key poem and its 12 words are in English on every page, because they are the key. Addresses, codes and everything that is signed or sent are the same in every language, so people can play with each other whatever they read.
- **The frame and its window** take the language from the page around them: `hiu.sh/?in&lang=es`.
- The languages are the same shared part as on aftpeople.net: `lang/lang.js` and one list of sentences for each language. `node tools/lang.mjs` checks that none is missing. A sentence that isn't in a list shows in English.
- The line that says how to play stands above the buttons now. On a phone it lay across them and was cut off at both sides.
- Names written in Hebrew, Arabic or Hindi no longer get their letters pulled apart on a hexagon, which turned Hebrew around in Safari.

## v0.0.39
- **Solana phase counts every real block:** Solana has made a block every 200 ms since October 9, 2026 (it was 400 ms before; solana.com/upgrades/reduced-slot-times), but hiu.sh still counted one every 400 ms, so the Solana part of each count gave half the points it should. It now counts 5 a second, up to 120 (was 60) before the next Ethereum block, so a point is still one real Solana block.
- **Totals are worked out again:** totals come from the press history every time the app opens (v0.0.34), so the Solana part of past presses is counted again at the right speed and both phones come to the same, higher totals. Until both phones have updated, they can disagree; hiu.sh updates itself when it's open.
- The wait for a new Solana block before a reply now checks twice as often, as blocks come twice as fast.

## v0.0.38
- **Play from aftpeople.net too:** the hiu.sh card on aftpeople.net now shows the real game, the same code as hiu.sh, in a frame. The first time, it shows one button. It opens a hiu.sh window that asks "Play as you on aftpeople.net too?", and only a press on Yes hands your player and games to the frame. From then on, each move also goes to your own address, sealed like any press, so both places show the same people, turn and points.
- **The key stays on hiu.sh:** it goes from hiu.sh's window to hiu.sh's frame only, and both ends check the other's origin, its window and a one-time number. aftpeople.net, the page around the frame, can't read it. Only https://aftpeople.net may show the game. Anywhere else, the frame shows a plain "Play at hiu.sh" link.
- **Tightened in review before release:** an empty referrer no longer counts as aftpeople.net in browsers that don't name the page around a frame (Firefox), so another page can't pass as aftpeople.net. The asking window gets a new name each time, so a window another page named can't be reused. It also refuses to work inside any frame.
- Limits, from the browsers: each browser needs the button once. Safari forgets a frame's storage when it quits, so on an iPhone the button can come back; pressing it again restores everything.

## v0.0.37
- **Memory step, quick to check:** before the "hiu" search, each press now fills a 4 MB table, every entry the hash of the one before it and of an earlier entry that one points to, so it has to be built in order and kept whole. The table's Merkle root goes into the press, so the search hashes it too. After the search, 6 entries are picked from the press's own hash and sent with their Merkle paths (about 14 KB), so anyone checks it in about 330 hashes, a few milliseconds, instead of rebuilding the table. A table built for another press, or with parts skipped, fails. This is the Merkle tree proof idea (MTP, 2016) kept small. Like MTP it can be shortcut by trading time for memory, so it adds a wait and a memory cost without guaranteeing one.
- **Same wait as before:** the memory step takes about a quarter of a second on a current computer, so the "hiu" search goes from level 2 to level 1.5, and the two together stay at about a second. The Work button and Verify include the memory step's time.
- Presses from before this version are still accepted. The explorer says for each press whether it has the memory step.

## v0.0.36
- **Checkpoints every 1,000 Solana blocks:** about a minute after each 1,000 Solana blocks (about 7 minutes) that had presses, an open hiu.sh app posts a public checkpoint: the IDs of the presses it heard in those blocks, their Merkle root, the root of the checkpoint before it, and the latest Solana block. No one is in charge: whichever app gets there first posts it, after a random wait, and only if nobody has yet. It costs nothing. Posting the root as a Solana memo too would cost about $0.0003 each and needs a funded wallet, so that part waits.
- **Free OpenTimestamps stamps:** every press, yours and the ones you get, and every checkpoint root is stamped with OpenTimestamps, which puts it into Bitcoin within a few hours at no cost. The proofs are standard .ots files, so they can also be checked on opentimestamps.org.
- **Verify my points** now also says how many of your presses are in a checkpoint, and how many stamps are already in Bitcoin, each checked against that Bitcoin block's Merkle root. **Verify all** on the explorer checks every checkpoint: its root matches its IDs, every ID is a valid press in that window, presses missing from it, and apps that heard different presses. The explorer lists the checkpoints at the top.

## v0.0.35
- **Proof of work in a worker, the same speed in every browser:** the "hiu" search now runs in a Web Worker, a tight loop off the page. Before, it ran on the page in short bursts and handed control back between them, so a browser that slows page timers (some desktop browsers do, for instance when the window isn't in front or on battery saving) could stretch a one-second press to ten. The worker isn't slowed by the screen or throttled that way. Its SHA-256 is checked against the noble library's on every press.
- **Same wait as before:** the worker does about 4 times as many tries a second, so every press now asks for 4 times as many tries (level 2), keeping the basic work at about a second on a current phone.
- **Why a press is slow:** when the other person has raised their Work level, the button you pressed shows "work x4" (or however much more) while it works. Verify now shows how many tries a second this device does and how long the basic work takes on it.

## v0.0.34
- **Totals that went wrong are fixed, and both phones now agree:** the two phones could disagree about a game, so one could show far more points than the other. Three causes, all fixed:
  - A press made from an old block cache (a phone that just woke) was treated as stale by the other phone, which swapped in its own blocks. That made the press fail its record check and get dropped there, while the sender had counted it. The two phones then disagreed about whose turn it was and the points. Presses now go through as sent.
  - Points from an old stamp could count Ethereum or Bitcoin blocks nobody waited for. Block counts now can't run ahead of the time that passed: at most one Ethereum block per 12 seconds and one Bitcoin block per minute since the press. Both phones work this out the same way.
  - Before a press goes out, the phone now reads the blocks again if its cache is more than 20 seconds old (waiting at most 3 seconds).
- **Scores come from the press history:** every game's totals are now worked out from its list of presses each time the app opens, the same way Verify does it. Wrong totals from before this version are put right on the first open.

## v0.0.33
- **Solana part of the count, closer to what you see:** the Solana part had a gap too. A press's time was rounded down to the whole second, which could lose up to 2 points (2.5 Solana blocks a second), and it was taken before the second of proof of work, so that second counted against the waiting side. The time is now kept to the millisecond and taken right before the press goes out. What's left is the time the press takes to reach the other phone, and any difference between the two phones' clocks.

## v0.0.32
- **Counter and points agree:** once the Ethereum clock was showing, the counter could say one more than the points the reply then gave. The counter was moving to the next Ethereum block by time, 12 seconds after the last one, before the app had actually read that block; a reply carries only blocks really read. The counter now counts only Ethereum blocks the app has read, the same way a reply does, so what you see is what's given. The clock fill still runs smoothly between blocks. Verify uses the same rule, so nothing there changes.

## v0.0.31
- **Closed-app alerts taken out:** the alerts sent from the other player's browser while hiu.sh is closed (v0.0.29) are removed, since Google's push service refuses them and they can't work everywhere. Phones that set them up drop their push subscription and the saved addresses once. Alerts while hiu.sh is open stay as they were.

## v0.0.30
- **Fresh start for points:** once on every phone that loads this version, all points, games and game histories are cleared, and presses sent before that moment are ignored. From now on every point can be checked with Verify. Your key, the people on your grid, your Work level and your Alerts setting stay as they are.
- Presses from versions without proof of work are now ignored completely, instead of moving the turn with no points.

## v0.0.29
- **Alerts when hiu.sh is closed, with no server of ours:** with Alerts on, your browser makes a push subscription with its maker's free push service, under a key pair made on your phone. The subscription address and the key go only to the people you play with, inside the sealed part of your presses. When one of them presses, their browser sends an empty "new HiU" straight to that push service, which wakes your phone with a "New HiU" notification. It carries nothing, so it doesn't say who pressed; opening hiu.sh shows that.
- Where it works: only where the push service accepts a request straight from a web page. Google's service, used by Chrome, Edge and most Android phones, refuses it (checked), so those phones get alerts only while hiu.sh is open. Firefox and Safari (iPhone with hiu.sh on the Home Screen) haven't been tested yet.
- Turning Alerts off stops sending your subscription to others.

## v0.0.28
- **Alerts:** a new Alerts button in the bottom bar turns on browser notifications. While hiu.sh is open, even in another tab or behind another window, a press that arrives shows a system notification ("Bea pressed. You got 22 points. Your turn.") and buzzes where the phone allows it. Tapping it brings hiu.sh to the front. No server is involved: it uses the same live relay connection as the game. When you're already looking at hiu.sh, the button shows the press as before and no notification pops up.
- Limits: when the phone closes or freezes the app (closed tab, phone asleep, iPhone in the background), nothing arrives until hiu.sh is opened again. On iPhone, notifications work only when hiu.sh is added to the Home Screen.
- A small service worker (sw.js) is added only so notifications can show on Android. It doesn't cache anything, so updates still arrive as before.

## v0.0.27
- **Verify my points:** a new Verify button opens a hexagon that checks your points press by press. From now on each game keeps a history of every press sent and received. For each press, it checks the "hiu" proof of work, that the sealed details match the public record's hash and block stamps, that it answers the press before it, the wait for a new Solana block, and that no press counts twice. It also works out from the block gaps how many points each reply should have given you, and looks up each press's public record on the relays. Points from before this version can't be checked, and it says how many those are.
- **Verify all network points:** a button in the same hexagon, and a Verify all button on the explorer page, check every press heard over the last 150 Bitcoin blocks: valid "hiu" proof of work, no ID twice, links pointing to presses heard here, and links in time order by their Solana blocks.
- Both say plainly what isn't checked yet: that the block hashes are the real ones on each chain, the Solana checkpoints every 1,000 Solana blocks and the OpenTimestamps stamps, which come later, and, network-wide, the points themselves, which stay private until the zero-knowledge proofs.

## v0.0.26
- **Proof of work on every press:** before a press goes out, the phone does a fixed amount of work: it searches for a hash of the press that starts with "hiu". That's the same for every phone, about a second on a current one, longer on older phones and shorter on newer ones. The button fills a sixth at a time while it works, like the six petals in the ANY.network doc. The other phone checks the work with a single hash and ignores presses that fail.
- **Your required level:** a new Work button in the bottom bar sets how much work you ask of people you don't play with yet. Each tap doubles it, up to 32 times, then starts over; the button shows how long that takes on your phone. Your level travels with your presses, so the people you play with do the right amount for you.
- **Public press records:** every press also posts a public record with its "hiu" ID, its Solana, Ethereum and Bitcoin blocks, the level, and the ID of the last press your phone heard on the network, from any game. It's signed with a one-time key and carries only a hash of the private details, so nobody can tell who played whom. Records leave the relays after about 30 hours.
- **Explorer page:** the new Explorer button opens a page listing every press heard over the last 150 Bitcoin blocks, grouped by Bitcoin block, newest first, each ID visibly starting with "hiu". Every record's proof of work is checked in the browser. Tap a press to see its blocks and follow its link to the last press its phone heard, or the presses that heard it. Each Bitcoin block shows a Merkle root over its press IDs.
- **A new Solana block before each reply:** a reply has to cite a newer Solana block than the press it answers, so presses are at least one Solana block (about 0.4 seconds) apart. The phone waits for that block if needed; a reply that doesn't meet it earns no points.
- A press from an older version (without proof of work) still moves the turn but earns no points.

## v0.0.25
- **Your total always shows:** while your button is pressed and the counter is rolling, your total points with that person now stay on the button too, on their own line under the counter. The name and counter move up a little to make room.

## v0.0.24
- **Notes no longer hide your points:** "gave 5", "got 22" and the other short notes now show on their own small line above the name for 3 seconds. The name and the points (or the rolling counter) stay on the button the whole time.

## v0.0.23
- **"gave 5" without the plus:** the note on the button when you press now reads "gave 5", matching "got 22".

## v0.0.22
- **"got 22" on the button:** when someone presses back and points come to you, their button says "got 22" (or however many you got) for 3 seconds, in the points line, the same way "gave +5" shows when you press. The text box no longer pops up for it.
- **No text box for everyday things:** the first press from someone shows "your turn" on their button, tapping a button that's waiting shows "waiting" on it, and a newly added person's button shows "tap to start". The box now only appears when something goes wrong, like no relay taking a press after 8 seconds.

## v0.0.21
- **"gave +N" on the button:** when you press, the button you pressed says "gave +5" (or however many points you sent) for 3 seconds, in the same line where points show, and the message box below no longer pops up. It only appears now if something goes wrong.
- **No more both sides stuck pressed:** this could happen after a phone slept. Three causes fixed:
  - A sleeping phone's relay connections can die without saying so, and a press sent into them was lost. Now the app reconnects to every relay when the phone wakes, asks again for anything it missed, and keeps resending a press until a relay confirms it.
  - Your waiting move is sent again every 30 seconds and on every wake until the other side answers.
  - A press stamped with old blocks (from a phone that just woke) used to be thrown away by the other phone. Now it still counts as a move; its points just start from the receiving phone's own latest blocks.
- **Crossed presses:** if both of you press at the same moment, the newer press wins on both phones, so they always agree whose turn it is.
- **A way out:** Reset now also clears who is waiting in every game (scores stay). A game already stuck before this version can also be pressed again, and the newest press wins.

## v0.0.20
- **A clock while Ethereum blocks count:** once the counter is counting Ethereum blocks, your hexagon fills like an app downloading on iOS: a soft slice grows from the centre, clockwise from the top, and goes all the way round in 12 seconds (one sixth of the hexagon every 2 seconds), timed from the latest Ethereum block. With the next block it starts again. It stays inside the button, under the name and the number. There's no clock during the fast Solana part.

## v0.0.19
- **Plain rolling digits:** the counter's digits no longer have a shaded box behind them; they're printed on the button like the name, and still roll up to each new number. The "+" in front is gone too: it shows just the number of points.
- **Light stays in its hole:** a pressed button sits below the plate that holds the grid, so its light can't reach the plate around it. The glow of a lit button, and the slow breathing light while the other player's points count, now show only inside that button's own hexagonal hole, with nothing spilling past its edge into the gaps.

## v0.0.18
- **Same view after an update:** when the app reloads itself for a new version, it comes back exactly where you were: the same zoom, the same spot, and the hexagon you double tapped into stays zoomed in (a double tap on it still zooms back out). The view is kept for that browser tab only.

## v0.0.17
- **A rolling counter:** the points counter on your hexagon now looks like an old electricity meter. Each digit sits on its own little drum turning on a level axle, so when the number goes up the new digit rolls up from below. Only the digits that change roll, and a 9 rolls on round to 0 as the next digit moves up one.

## v0.0.16
- **Counter no longer freezes after the Solana part:** the Solana part counted real Solana slot numbers, but the slot saved in the cache could be a few seconds old, so the counter raced to around 29 at once. When the first Ethereum block came, the count switched to an estimate that was lower, and the counter held its highest number until the estimate caught up, which could take minutes. The Solana part is now counted by time (one slot every 400 ms from your press, as Solana keeps a steady pace) and ends exactly where the Ethereum part begins, so after the first Ethereum block the counter goes up by one with every Ethereum block, every 12 seconds. It also moves smoothly, a slot at a time, instead of in jumps. Both phones need this version for their counts to agree.

## v0.0.15
- **Updates itself:** while the app is open and in front, it checks every 5 seconds (and whenever you come back to it) whether hiu.sh has a newer version. If it does, a note says "Updating to v0.0.16…" and the page reloads on its own with the new version. It waits while a pop-up is open. It reads the version straight from the live page, so the version is still written in one place only.

## v0.0.14
- **Double tap to zoom in:** double tap anywhere on the grid and it zooms into the hexagon at that spot, until it fills about 90% of the screen width (the same as the close pop-up zoom). Double tap the same hexagon again to zoom back out to where you were.
- A double tap never sends a HiU: a tap on a person you play with now waits about a quarter of a second to see whether a second tap follows, then sends. Other buttons still switch at once, and a double tap switches them back.

## v0.0.13
A counter that runs from the moment you press, and always the newest code.

- **Counter fixed:** right after a press, the counter often jumped to +1 and then moved only every 12 seconds. The Ethereum block the press cites can be several seconds old, and the count treated any block after it as "an Ethereum block has come", so the Solana part was skipped. Blocks that came between the cited one and the press are now skipped, so the counter always starts at +0 and climbs with every Solana slot (about 2.5 a second) until the next Ethereum block, then one per Ethereum block, then one per Bitcoin block. Both phones need this version for their counts to agree.
- **What you gave, and your counter, together:** when you press back, the name on the hexagon shows "gave 21" for three seconds while your own counter runs underneath it straight away.
- **Always the newest code:** a phone could keep running an old saved copy of the game after an update, even though the version at the top was new (that's where "waiting for Bitcoin" kept coming from). Every file of the app is now loaded with the version in its address, so a new version always loads fresh.

## v0.0.12
A cache of the latest blocks, and presses that never wait.

- **The cache:** the app keeps the latest Solana, Ethereum and Bitcoin blocks in this browser. It refreshes them when you open the app or come back to it, every few seconds while it's open, and whenever a HiU is made.
- **Every HiU carries all three:** a press takes the latest Solana, Ethereum and Bitcoin blocks from the cache and goes at once; together the three place it in time to under a second. The "Still getting the latest blocks" message is gone.
- **Faster refreshes:** each chain is asked of all its sources at the same time (two each), and the first good answer wins; every request gives up after 6 seconds.
- A chain the phone has never read is left empty in the HiU and counts nothing, instead of stopping the press.

## v0.0.11
Seeing the other side's turn.

- **Their points are counting:** while the other player's points count (they pressed last), their hexagon on your phone stays out and dark, with a slow breathing light underneath it. No number is shown on your side.
- **What your press gave them:** when you press back, the hexagon shows "gave 42" (the points your press hands to the other player) for a couple of seconds before your own counter starts at +0, and the note at the bottom says how many points went to them.
- **Pressing never waits for Bitcoin:** a phone could get stuck on "Still getting the latest blocks (waiting for Bitcoin)" because a block read that hung never gave up, so it was never tried again. Every block read now gives up after 6 seconds and tries again, and a press only needs the latest Solana and Ethereum blocks (the Ethereum block is the proof). The Bitcoin block goes in when it is known; without it, the points just can't reach the Bitcoin part yet, which takes 10 minutes anyway. Both phones need this version.
- How a turn works is unchanged: your press sends a HiU stamped with the latest Solana, Ethereum and Bitcoin blocks. That stamp is the proof of how many points the other player earned; when it reaches their phone, those points are added to their score and the counting moves to your side.

## v0.0.10
The counter on your hexagon counts block by block.

- **Ticks from 0:** after you tap, the number on the hexagon starts at +0 and goes up by one for every Solana slot. Once an Ethereum block comes, it goes up by one for every Ethereum block; once a Bitcoin block comes, by one for every Bitcoin block, up to 150.
- **Smooth between reads:** Solana and Ethereum keep a steady pace (a Solana slot every 400 ms, an Ethereum block every 12 seconds), so the counter is moved on by time between reads and put right when the real blocks are read. It never runs backwards. Bitcoin blocks come about every 10 minutes at random, so the app keeps listening for them and counts only real ones.
- **Fresh Ethereum block on every press:** each HiU cites the latest Ethereum block, so the app now reads it (and the latest Solana slot) again at the moment you tap, before sending.
- **Solana pace corrected:** the points rule had Solana at 5 slots a second; Solana makes about 2.5 (one every 400 ms), so the Solana part of the points now uses 2.5. Both phones need this version for their counts to agree.

## v0.0.9
- **Shorter note when you send:** it now says just "Sent to Dana." without the number of relays. The note still says when no relay took a HiU, or when none has taken it after a few seconds.

## v0.0.8
Bubble-wrap buttons, emoji and a demo.

- **Domed tops:** each button's top now reads as a low dome, like a bubble in bubble wrap: lighter where it bulges up, darker toward the rim, with a soft highlight near the top left.
- **The name is a sticker:** the name sits under the plastic, so the dome's shading, highlight and sheen fall over it. It is printed with a light-to-dark ink and a faint outline, and squashed a little toward the rim as if it follows the curve.
- **Emoji:** the Emoji button shows an emoji on every hexagon instead of the name (each person always gets the same one); press Names to go back. The choice is kept in this browser.
- **Demo:** the Demo button fills the empty places with buttons showing random emoji, some on and some off, so you can see the look. You can tap them. They go away after 15 seconds or when you press End demo, and are never saved.

## v0.0.7
A clean grid, and Bitcoin blocks that load.

- **Only you to start:** the made-up sample people are gone. The grid starts with just your hexagon, and you add players with Add (scan their code or paste their address). On the first open of this version, the people and games from earlier tests are cleared once, and HiUs sent before then are ignored.
- **Bitcoin blocks:** a tap could wait forever on "Still getting the latest blocks" when the phone couldn't load the latest Bitcoin block from mempool.space. It now falls back to blockstream.info, and until each chain's first block has loaded it asks again every 3 seconds instead of every 30.
- **Wording:** the message now says "waiting for Bitcoin" (or Solana, or Ethereum) instead of "waiting on".

## v0.0.6
Pop-ups zoom into the grid.

- **A pop-up is a hexagon:** Back up, Add and Play no longer slide up from the bottom. The grid zooms into one hexagon until it almost fills the screen, and the panel's buttons sit on that hexagon. Closing it zooms back out to where you were.
- **Which hexagon:** Back up and Add zoom into you. Play zooms into the person you're playing with.
- **Two zoom levels to try:** the button at the top switches between them, and the choice is kept in this browser.
  - **Close:** the hexagon fills about 90% of the screen width, and the edges of the hexagons on its left and right still show.
  - **Loose:** the grid zooms in less; the hexagon grows to fill the width and pushes the hexagons on its left and right off the screen, so only the ones at its top left, top right, bottom left and bottom right show.
- The panel's content scrolls inside the middle of the hexagon, and the QR code is drawn smaller to fit.
- The hint at the bottom now says that a tap on a person sends a HiU.

## v0.0.5
The hexagon is the move.

- **Tap to send:** tapping a person's hexagon now sends them a HiU. Before, a tap only lit the hexagon on your own phone and nothing was sent unless you pressed Send HiU in Play, which is why the other phone showed nothing.
- **It stays pressed:** once you send, their hexagon sinks in, lights up and shows your points counting (+12 and so on). You can't press it again or switch it off; a tap only reminds you that you're waiting for them.
- **Their turn:** on their phone your hexagon stands out, dark. When they tap it, theirs sinks in and starts counting, yours pops out and goes dark, and the points it counted are added to your score, shown on the hexagon.
- **Getting through:** some relays only hand these messages to their recipient after the phone proves who it is (NIP-42). The app now answers that check and asks again, so those relays deliver too.
- **Telling you what happened:** a short note at the bottom says how many relays took each HiU, names a relay that refused, says which block source is still loading, and says when a HiU arrives or came too late.
- **Add:** after a scan, Add puts them on the grid and tells you to tap their hexagon; it no longer opens Play.
- Clear and Reset leave game hexagons alone, since only the other player's reply switches one off.

## v0.0.4
Start a game by scanning a code.

- **Your code:** Add now shows a QR code of your hiu.sh address, so another player can scan it with their phone. It holds only your public address, never your private key or your poem. Back up has a Show my code button too.
- **Scanning theirs:** Scan their code opens the camera and reads the other player's code. Where the camera can't be used, Use a photo instead reads the code from a picture. Everything is read on the phone; nothing is sent anywhere.
- **Add and play:** after a scan (or a pasted address), Add and play puts them on the grid, switches them on, and opens Play with a game between the two of you, ready for Send HiU.
- **Library:** QR codes are drawn and read by paulmillr-qr 0.3.0, the same unmodified files the phrase-to-seed project uses, with its source and hashes in external/.

## v0.0.3
hiu.sh now lives only at https://hiu.sh/. The link preview (its address and picture) points there, and so does the README. The CNAME file that tells GitHub Pages to use the hiu.sh domain is kept in the project.

## v0.0.2
Two fixes.

- **One tap to switch off:** after the page reopened, every hexagon that had been off was drawn as pressed in, even though it was really off. Tapping one then "switched it on" with no visible change, so it took a second tap to pop it out. Now each hexagon opens exactly as you left it, and one tap always changes it.
- **No more wobble:** the whole grid shifted by about a pixel left and right whenever a hexagon moved, most of all a lit one. The cause: while any CSS animation runs inside the grid's SVG, Chrome draws the whole picture slightly off. Now every movement (pressing, popping out, the glow, sliding into place) is drawn frame by frame by the page itself, so the rest of the grid stays perfectly still. The grid also sits on whole pixels, and a lit hexagon's glow now stays around its own hole instead of spreading over the neighbours, so lighting one up doesn't flicker the lit ones next to it.

## v0.0.1
First version of hiu.sh: a web page that needs no app, runs entirely in the browser, and uses nothing run by us.

- **Hex grid of people:** ported from the ANY.network iOS app. Rounded hexagons in offset rows, the same cell size and spacing, with you in the middle and other people in rings around you. Drag the panel to move around, pinch or scroll to zoom (down to 0.3 times). Center brings the view back to you, All off switches everyone off, and Reset (tap twice) puts everyone back in the starting rings.
- **Push-button hexagons:** each hexagon is a two-state button. Off, it stands up out of its hole with a side wall, a shadow and an unlit frosted cap. On, it sinks below the panel, the hole's edge throws a shadow onto it, and a light under the translucent cap glows in that person's colour. Taps register the moment a finger lifts, and every finger counts on its own, so many can be tapped quickly.
- **Moving people:** hold a hexagon to pick it up and drop it on another hole. An empty hole takes it, and a taken hole swaps, with the other person sliding across. Positions and who is on are kept in this browser.
- **Your key, as a poem:** the first time the page opens, it writes you a rhyming poem with secure random choices, using the phrase-to-seed project's poem generator and word lists, copied unchanged. The poem turns into 12 BIP-39 seed words exactly as the phrase-to-seed app does with its default settings (lowercase, single spaces, PBKDF2-SHA256 with the salt "hiu-phrase-v1" and 200,000 rounds, the first 16 bytes), so the same poem typed there gives the same words. It is kept only in this browser.
- **Back up:** shows the poem to write down, with Copy, the 12 words and your addresses, checks that you wrote it down by asking for one word, and can take a saved poem to use on this device instead. The button stays yellow until you have backed up.
- **Your hiu.sh address:** a Nostr key made from your 12 words (NIP-06, path m/44'/1237'/0'/0/0), shown as an npub to share. The Ethereum address from the same words (m/44'/60'/0'/0/0) is shown too.
- **Adding people and groups:** Add takes someone's hiu.sh address and a name for their hexagon. Anyone who sends you a HiU is added too. Switch on the people you want to play with, and Play starts a game with them. A game with the same people has the same id on every phone. The sample people can't play.
- **Game data over Nostr:** there are no text messages. Send HiU seals only game data for each player (NIP-44 encryption inside a NIP-59 gift wrap), stamps it to expire after 30 hours (NIP-40), and posts it to relay.damus.io, nos.lol, relay.primal.net and nostr.mom. The receiving phone asks the relays to delete it once delivered (NIP-09).
- **Block stamps and points:** every HiU carries the latest Solana slot, Ethereum block and Bitcoin block with their hashes, read from mempool.space, publicnode and Solana's public server with no account. Once you send, points count on your side: Solana slots until the next Ethereum block (at most 60), then Ethereum blocks until the next Bitcoin block, then Bitcoin blocks (at most 150). When the next player responds, whoever that is, the points go on your score and the clock moves to them. An exchange ends after 150 Bitcoin blocks with no response. The Play panel shows the live clock and everyone's score.
- **Freshness check:** a HiU that cites an Ethereum block more than one block older than the newest known when it arrived, or when it was written if it waited on the relays, is thrown away.
- **Tray:** a wheel with a slice for each player. Every HiU turns it one step, so with two players it's a swap and with more each slice moves to the next player.
- **Link preview and icon:** sending the link shows a picture of glowing hexagons with the name hiu.sh, and the page has an icon for browser tabs and phone home screens.
- **Open source and verifiable:** plain HTML, CSS and JavaScript with no build step. The outside libraries (noble-hashes 1.4.0, noble-curves 1.4.0, noble-ciphers 0.5.3, scure-base 1.1.7, scure-bip39 1.3.0, scure-bip32 1.4.0) are unmodified files from their npm releases, listed in external/SOURCES.md with their GitHub tags and commits, and checked by external/HASHES.sha256. The encryption passes all 79 official NIP-44 test values.
