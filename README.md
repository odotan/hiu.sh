# hiu.sh

Web app, client side only, no build step and no outside libraries.

- `index.html` opens straight on the hex grid.
- `css/hex.css` holds the look, including the pressed-out and pressed-in button states.
- `js/hex.js` holds the grid layout, the people, and touch and mouse handling.
- `js/key.js` makes your key poem on first open, turns it into 12 BIP-39 words and an Ethereum-style address, and runs the Back up panel. The poem is kept only in this browser's local storage.
- `js/nostr.js` is a small Nostr client (NIP-01, 06, 09, 19, 40, 44 and 59). `js/game.js` is the game data layer: a tap on a person's hexagon sends them a HiU and it stays lit and counting until they tap back; groups, block stamps, points, the tray and the Play and Add panels. Add shows a QR code of your public hiu.sh address (never a private key) and scans the other player's code with the camera or from a photo.
- `js/pop.js` turns the Back up, Add and Play panels into pop-ups that zoom the grid into one hexagon (two zoom levels, close and loose).
- `js/update.js` checks every 5 seconds for a newer version of hiu.sh and reloads the page when there is one. It waits while a refresh would lose something (`HIUSH_HOLDS`), and `js/doors.js` tells the page around the frame the same, as yes or no.
- `js/work.js` is the proof of work: every press's ID is a SHA-256 hash, in base64url, that must start with "hiu" (about 262,000 tries, roughly a second on a current phone), plus the extra level the receiver asks for. Before the search, a memory step fills a 4 MB table whose Merkle root goes into the press; 6 entries picked from the press's hash, with their paths, let anyone check it in about 330 hashes. `js/work-worker.js` runs both in a Web Worker.
- `explorer.html` and `js/explorer.js` list every public press record heard on the relays over the last 150 Bitcoin blocks, check each one's proof of work, show its link to the last press its phone heard, and give a Merkle root per Bitcoin block.
- `js/checkpoint.js` posts and checks the checkpoints: every 1,000 Solana blocks an open app posts the IDs of the presses it heard, with their Merkle root. `js/ots.js` stamps every press and checkpoint free with OpenTimestamps (standard .ots proofs) and checks the finished stamps against Bitcoin block Merkle roots.
- `js/doors.js` lets the same player play inside https://aftpeople.net: `hiu.sh/?in` is the game in that site's frame, `hiu.sh/?door` the hiu.sh window that asks before handing the player over. After that, moves are mirrored to the player's own address so both places agree.
- `lang/` shows the site in the visitor's own language: `lang.js` and `lang.css` are the same on every site (github.com/ODOTAN/aftp/tree/main/lang, with a README), and `lang/xx.js` holds this site's words, with the English sentence as the key. A link with `?lang=es` opens it in that language. `css/tongue.css` gives the menu its place and colors, `js/num.js` writes numbers. `node tools/lang.mjs` checks that no sentence is missing. The key poem, the 12 words and everything that is signed, hashed or sent stay as they are in every language.
- `js/poem.js` and `dictionaries/` are the poem generator, copied unchanged from the phrase-to-seed project.
- `external/` holds the outside libraries (noble, scure and paulmillr-qr), unmodified, with `SOURCES.md`, `HASHES.sha256` and `VERIFY.md` to check them.
- `PAGE_VERSION` near the top of `index.html` is the only place the version is written.
- `CHANGELOG-app.md` has an entry for every version.
- `images/` holds the link preview picture (1200x630) and the app icons.

The hex layout follows the ANY.network iOS app (github.com/ODOTAN/ANY.network-iOS at f738dcc): `HexLayout.swift`, `HexagonShape.swift`, `GridPriorityManager.swift`, `ScrollableHexGrid.swift` and `HexagonSwapAnimationOverlay.swift`.

To try it, open `index.html` in a browser, or serve the folder with any static server. It lives at https://hiu.sh/ (GitHub Pages from the main branch, root folder, with the custom domain in the CNAME file).
