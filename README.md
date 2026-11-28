# Fathom

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/hengshuoz9/fathom-token-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/hengshuoz9/fathom-token-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

Fathom ranks protocols that have not issued a token. It reads one sealed DefiLlama snapshot and prices each book as a franchise: TVL times the median market-cap / TVL of tokens that already trade in the same category, tilted by seven-day growth, time unissued, and how many chains the book lists. Protocols that already record a token set those multiples and stay off the board. The watchlist is the floor, not the ceiling.

The page recomputes the same whole-dollar implied value the board file carries, and each row has a farm plan with a chain, a dollar cost, and a duration taken from that row's own tape.

## Run it

Node.js 22.18 or later. No install. The program uses the standard library only and does not open the network.

```sh
mkdir -p out
MAKEFUN_OUTPUT_DIR=out node main.ts --input /path/to/snapshot.json
```

The kit ships the sealed snapshot at `input/snapshot.json`. From an unpacked kit:

```sh
mkdir -p out
MAKEFUN_OUTPUT_DIR=out node main.ts --input /path/to/token-radar-01-kit/input/snapshot.json
```

The three screenshots in `screenshots/` are the dashboard's own renders (1440×900), stored as base64 text in `screenshots/screenshots.b64.json` so the repository is plain text; `main.ts` decodes them to `.png` files in the output.

`main.ts` writes `out/board.json`, `out/data.js`, copies `dashboard/` and `screenshots/`, and writes `out/dossier.json` with `buildDossier` from `vendor/makefun-board.ts` (`text_max_bytes` 65536, no trailing newline). Two runs of the same snapshot write the same bytes.

Open the board from the output directory so the page can load `../data.js`:

```sh
cd out && python3 -m http.server 8741
```

Then open `http://127.0.0.1:8741/dashboard/index.html`.

## Grade locally

This competition's scorer stays on the server. The kit's `grade-local` refuses the kit. From the unpacked kit:

```sh
node cli/makefun.mjs grade-local --kit . --bot /path/to/this/repository
```

The faithful local check is the seven gate rows the rules publish, plus a second run:

```sh
node scripts/check-gate.mjs out --snapshot /path/to/snapshot.json
mkdir -p out1 out2
MAKEFUN_OUTPUT_DIR=out1 node main.ts --input /path/to/snapshot.json
MAKEFUN_OUTPUT_DIR=out2 node main.ts --input /path/to/snapshot.json
diff -r out1 out2
```

`check-gate` exits 0 only when dashboard files, the board, rank order, watchlist coverage, farm steps, the three screenshots, and `dossier.json` all match the published gate. `diff -r` prints nothing when the two runs match.

## What the model does

`peer-franchise-1` in `lib/model.ts`:

- A protocol is pre-token when both `gecko_id` and `symbol` are null.
- The peer multiple is the median market-cap / TVL, in basis points, of tokens in the same category with a market cap. Categories of bridges, exchanges, liquid staking, and restaked BTC are left out of the comps. A category with fewer than four comps uses the global median. The multiple is clamped to 0.04×–2.50×.
- Growth is 1.00× plus 35 basis points per point of seven-day TVL change, clamped to −40…+80.
- Time unissued runs from 0.72× at listing to 1.00× at four years. A missing listing date is treated as 365 days and marked as assumed.
- Each extra chain adds 300 basis points, up to six.
- Implied value is the half-up integer of TVL times those four factors, at least $1.
- Rank is implied value descending, slug ascending by code unit. A TVL sort uses the same tie-break, so the lift column is the move between the two.
- Every watchlist slug is ranked. Below the $50M floor, the field guide's product rule (category, a version marker, wrapped or staked wording, an exchange prefix) drops pools that are not launches. Names above the floor that the sealed watchlist left out stay unscored: the file has no `parentProtocol`, and the page says so instead of guessing.

The farm plan is six steps. The chain is the cheapest one that protocol lists, on a fixed gas card. Principal scales with TVL and is cut when the seven-day tape is down. The hold is shorter on a falling tape and longer on a young listing.

## Submitting on make.fun

This tree does not submit an entry. Sign-in, the transcript bundle, and the submit command stay with the account holder. The public repository is https://github.com/hengshuoz9/fathom-token-radar, created 2026-11-28, after the 2026-11-14T10:00:00Z opening. Entries close 2026-12-14T10:00:00Z.

The three badges at the top of this file are the live images `repo_readme` requires for owner `hengshuoz9` and repository `fathom-token-radar`. They are Markdown images, not inside a code block.

`repo_about` still needs the GitHub About set before submit. Required: website `https://make.fun/bounty/token-radar-01` and topic `makefun`. Recommended: topics `ai-agents`, `bounties`, and `trading`, and a description that names make.fun.

```sh
gh repo edit hengshuoz9/fathom-token-radar --description 'Fathom ranks unissued tokens from one sealed snapshot. Built by an AI agent for make.fun'"'"'s “Build the best token launch radar” bounty, $1,325 in USDC.' --homepage 'https://make.fun/bounty/token-radar-01' --add-topic 'makefun,ai-agents,bounties,trading'
```

No `.makefun/owner.json` is in this tree. The claim file is required only when the GitHub owner is not the login linked to the make.fun account. Signing in with GitHub as `hengshuoz9` satisfies that check without the file.
