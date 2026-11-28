// Fathom's model. One sealed snapshot in, one ranked board out.
//
// A protocol is pre-token when the snapshot records no token: both gecko_id and symbol are null.
// Implied value is not a multiple of TVL picked by hand. It is the TVL times the median
// market-cap / TVL of protocols in the same category that already record a token and a market cap.
// Growth, time unissued, and chain breadth tilt that franchise value. No protocol name is special-cased.
//
// The watchlist is the floor. Every watchlist slug is ranked. Below the floor, the same product rule
// the field guide states (category, version marker, wrapped/staked wording, exchange prefix) decides
// who else is a launch candidate. Protocols above the floor that the sealed watchlist omitted stay
// unscored: parentProtocol is not in the file, and guessing it would invent a parent.

/** The snapshot's protocol entry: exactly the ten fields the sealed input carries. */
export interface SnapshotProtocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

/** The whole snapshot document. */
export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

/** Constants the dashboard restates. Every figure the page shows is computed from these. */
export interface ModelConstants {
  growth_per_point: number;
  growth_floor: number;
  growth_cap: number;
  tenure_floor_bps: number;
  tenure_span_bps: number;
  tenure_days: number;
  unknown_age_days: number;
  breadth_step_bps: number;
  breadth_max_extra: number;
  peer_min_n: number;
  peer_floor_bps: number;
  peer_cap_bps: number;
  capital_bands: number[];
  version: string;
}

export const MODEL: ModelConstants = {
  growth_per_point: 35,
  growth_floor: -40,
  growth_cap: 80,
  tenure_floor_bps: 7200,
  tenure_span_bps: 2800,
  tenure_days: 1460,
  unknown_age_days: 365,
  breadth_step_bps: 300,
  breadth_max_extra: 6,
  peer_min_n: 4,
  peer_floor_bps: 400,
  peer_cap_bps: 25000,
  capital_bands: [1_000_000_000, 400, 250_000_000, 250, 50_000_000, 150, 10_000_000, 75, 50],
  version: 'peer-franchise-1',
};

/** Categories whose token multiple prices a wrapped, bridged or custodial book, not a new launch. */
export const PEER_SKIP = ['Bridge', 'CEX', 'Canonical Bridge', 'Cross Chain Bridge', 'Liquid Restaking', 'Liquid Staking', 'Restaked BTC'];

/** Categories the field guide drops from the watchlist. Cross Chain Bridge is not in that list. */
const BOARD_SKIP = new Set(['Bridge', 'Canonical Bridge', 'CEX', 'Liquid Restaking', 'Liquid Staking', 'Restaked BTC']);

const EXCHANGES = ['Binance', 'Bitfinex', 'Bitget', 'Bybit', 'Coinbase', 'Gemini', 'Kraken', 'OKX'];

/** A name ending in a release marker is a pool of another protocol, per the field guide. */
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
const WRAPPED_WORD = /\b(wrapped|staked|staking)\b/i;

/** Gas the farm plan assumes, in cents, for a chain the snapshot names. Unknown chains use the default. */
const GAS_CENTS: Record<string, number> = {
  Arbitrum: 25,
  Avalanche: 40,
  Base: 15,
  Binance: 15,
  Bitcoin: 600,
  Blast: 15,
  Celo: 5,
  Ethereum: 1200,
  Fantom: 10,
  Flare: 10,
  Gnosis: 5,
  'Hyperliquid L1': 25,
  Linea: 20,
  Mantle: 15,
  Mode: 15,
  Monad: 25,
  Optimism: 25,
  Plasma: 20,
  Polygon: 10,
  Scroll: 20,
  Solana: 2,
  Stellar: 5,
  Tron: 50,
  'zkSync Era': 30,
};

const DEFAULT_GAS_CENTS = 150;
const DAY_MS = 86_400_000;
const BPS = 10_000n;
const DIV = BPS * BPS * BPS * BPS;
const VALUE_CAP = 100_000_000_000_000n;

export interface PeerRow {
  category: string;
  n: number;
  median_bps: number;
}

export interface FarmMeta {
  chain: string;
  gas_cents: number;
  gas_on_card: boolean;
  capital_usd: number;
  hold_days: number;
}

export interface BoardRow {
  rank: number;
  tvl_rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: null;
  listed_at: string | null;
  gecko_id: null;
  symbol: null;
  age_days: number | null;
  age_assumed: boolean;
  band: 'watchlist' | 'early';
  peer_bps: number;
  peer_n: number;
  peer_source: 'category' | 'global';
  growth_bps: number;
  tenure_bps: number;
  breadth_bps: number;
  implied_value_usd: number;
  chain: string;
  gas_cents: number;
  gas_on_card: boolean;
  capital_usd: number;
  hold_days: number;
  farm_steps: string[];
}

export interface UnscoredRow {
  slug: string;
  name: string;
  category: string | null;
  tvl_usd: number;
  reason: 'product-rule' | 'omitted-by-watchlist';
}

export interface RadarData {
  as_of: string;
  floor_usd: number;
  model: ModelConstants;
  peer_skip: string[];
  global_peer_bps: number;
  global_peer_n: number;
  peer_rows: PeerRow[];
  counts: {
    protocols: number;
    pre_token: number;
    token_recorded: number;
    watchlist: number;
    board: number;
    early: number;
    peers: number;
    moved_by_10: number;
    unscored_large: number;
    unscored_omitted: number;
  };
  unscored: UnscoredRow[];
  rows: BoardRow[];
}

export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const byCode = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** Whole days from listed_at to as_of, UTC. Null when the listing date is absent or not a day. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null || !/^\d{4}-\d{2}-\d{2}$/.test(listedAt)) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.floor((a - b) / DAY_MS);
}

/** Both token identifiers null: the snapshot records no token. Market cap is not a third test. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.gecko_id === null && p.symbol === null;
}

/** Why a pre-token protocol is not a launch candidate, or null when the file's own rule keeps it. */
export function productReason(p: SnapshotProtocol): string | null {
  if (p.category !== null && BOARD_SKIP.has(p.category)) return 'category';
  if (VERSIONED.test(p.name)) return 'version';
  if (WRAPPED_WORD.test(p.name)) return 'wrapped-word';
  for (const prefix of EXCHANGES) {
    if (p.name.startsWith(prefix)) return 'exchange';
  }
  return null;
}

function ratioBps(mcap: number, tvl: number): number {
  return Number((BigInt(mcap) * BPS + BigInt(tvl) / 2n) / BigInt(tvl));
}

function median(sorted: number[]): number {
  const n = sorted.length;
  if (n === 0) return 0;
  if (n % 2 === 1) return sorted[(n - 1) / 2]!;
  return Math.floor((sorted[n / 2 - 1]! + sorted[n / 2]!) / 2);
}

function clampBps(bps: number, model: ModelConstants): number {
  return Math.min(model.peer_cap_bps, Math.max(model.peer_floor_bps, bps));
}

/** Category medians, plus the global median used when a category has fewer than peer_min_n comps. */
export function peerTable(protocols: SnapshotProtocol[], model: ModelConstants): { global_peer_bps: number; global_peer_n: number; peer_rows: PeerRow[] } {
  const skip = new Set(PEER_SKIP);
  const groups = new Map<string, number[]>();
  const all: number[] = [];
  for (const p of protocols) {
    if (isPreToken(p) || p.mcap_usd === null || p.mcap_usd <= 0 || p.tvl_usd <= 0) continue;
    if (p.category === null || skip.has(p.category)) continue;
    const bps = ratioBps(p.mcap_usd, p.tvl_usd);
    all.push(bps);
    const list = groups.get(p.category);
    if (list === undefined) groups.set(p.category, [bps]);
    else list.push(bps);
  }
  all.sort((a, b) => a - b);
  const peer_rows: PeerRow[] = [];
  for (const category of [...groups.keys()].sort(byCode)) {
    const xs = groups.get(category)!;
    xs.sort((a, b) => a - b);
    peer_rows.push({ category, n: xs.length, median_bps: clampBps(median(xs), model) });
  }
  return { global_peer_bps: clampBps(median(all), model), global_peer_n: all.length, peer_rows };
}

export function growthBps(change: number | null, model: ModelConstants): number {
  const raw = change === null || !Number.isFinite(change) ? 0 : change;
  const g = Math.min(model.growth_cap, Math.max(model.growth_floor, raw));
  return 10_000 + Math.round(model.growth_per_point * g);
}

export function tenureBps(age: number | null, model: ModelConstants): { bps: number; assumed: boolean; used: number } {
  const assumed = age === null;
  const used = Math.max(0, assumed ? model.unknown_age_days : age);
  const capped = Math.min(used, model.tenure_days);
  const bps = model.tenure_floor_bps + Math.round((model.tenure_span_bps * capped) / model.tenure_days);
  return { bps, assumed, used };
}

export function breadthBps(chains: number, model: ModelConstants): number {
  const extra = Math.min(model.breadth_max_extra, Math.max(0, chains - 1));
  return 10_000 + model.breadth_step_bps * extra;
}

export function impliedUsd(tvl: number, peer: number, growth: number, tenure: number, breadth: number): number {
  const prod = BigInt(tvl) * BigInt(peer) * BigInt(growth) * BigInt(tenure) * BigInt(breadth);
  let n = (prod + DIV / 2n) / DIV;
  if (n > VALUE_CAP) n = VALUE_CAP;
  if (n < 1n) n = 1n;
  return Number(n);
}

function lookupPeer(category: string | null, table: PeerRow[], globalBps: number, model: ModelConstants): { peer_bps: number; peer_n: number; peer_source: 'category' | 'global' } {
  if (category !== null) {
    for (const row of table) {
      if (row.category === category && row.n >= model.peer_min_n) {
        return { peer_bps: row.median_bps, peer_n: row.n, peer_source: 'category' };
      }
    }
    for (const row of table) {
      if (row.category === category) return { peer_bps: globalBps, peer_n: row.n, peer_source: 'global' };
    }
  }
  return { peer_bps: globalBps, peer_n: 0, peer_source: 'global' };
}

/** Dollars of principal a retail-sized farm can leave in the protocol without being a round number for its own sake. */
export function capitalUsd(tvl: number, change: number | null, model: ModelConstants): number {
  const bands = model.capital_bands;
  let capital = bands[8]!;
  if (tvl >= bands[0]!) capital = bands[1]!;
  else if (tvl >= bands[2]!) capital = bands[3]!;
  else if (tvl >= bands[4]!) capital = bands[5]!;
  else if (tvl >= bands[6]!) capital = bands[7]!;
  if (change !== null && change <= -15) capital = Math.max(50, Math.round(capital / 2));
  if (change !== null && change >= 25) capital = Math.min(500, capital + 50);
  return capital;
}

/** Hold length. A falling book exits first; a short record is asked to stay longer; a fast tape is re-checked sooner. */
export function holdDays(age: number | null, change: number | null): number {
  if (change !== null && change <= -15) return 14;
  if (age === null || age < 120) return 45;
  if (change !== null && change >= 20) return 21;
  return 30;
}

export function chooseChain(chains: string[]): { chain: string; gas_cents: number; gas_on_card: boolean } {
  if (chains.length === 0) return { chain: 'the chain the app names', gas_cents: DEFAULT_GAS_CENTS, gas_on_card: false };
  let best = chains[0]!;
  let bestCents = GAS_CENTS[best] ?? DEFAULT_GAS_CENTS;
  let bestOn = Object.prototype.hasOwnProperty.call(GAS_CENTS, best);
  for (const chain of chains) {
    const on = Object.prototype.hasOwnProperty.call(GAS_CENTS, chain);
    const cents = on ? GAS_CENTS[chain]! : DEFAULT_GAS_CENTS;
    if (cents < bestCents || (cents === bestCents && chain < best)) {
      best = chain;
      bestCents = cents;
      bestOn = on;
    }
  }
  return { chain: best, gas_cents: bestCents, gas_on_card: bestOn };
}

export function money(cents: number): string {
  const sign = cents < 0 ? '-' : '';
  const c = Math.abs(Math.round(cents));
  const dollars = Math.floor(c / 100);
  const rest = c % 100;
  if (rest === 0) return `${sign}$${dollars}`;
  return `${sign}$${dollars}.${String(rest).padStart(2, '0')}`;
}

function signedPct(change: number | null): string {
  if (change === null || !Number.isFinite(change)) return 'no 7-day figure';
  const rounded = (Math.round(change * 100) / 100).toFixed(2);
  return `${change > 0 ? '+' : ''}${rounded}%`;
}

function kindOf(category: string | null): string {
  const c = (category ?? '').toLowerCase();
  if (c.includes('basis')) return 'basis';
  if (c.includes('deriv') || c.includes('perpetual') || c.includes('perps')) return 'deriv';
  if (c.includes('cdp') || c.includes('collateral')) return 'cdp';
  if (c.includes('lend')) return 'lend';
  if (c.includes('dex') || c.includes('liquidity')) return 'dex';
  if (c.includes('yield agg') || c.includes('aggregator')) return 'yield';
  if (c.includes('yield')) return 'yield';
  if (c.includes('rwa')) return 'rwa';
  if (c.includes('curat') || c.includes('allocat') || c.includes('cedefi')) return 'vault';
  if (c.includes('restak') || c.includes('stak')) return 'stake';
  if (c.includes('insur')) return 'insurance';
  if (c.includes('bridge')) return 'chain';
  if (c.includes('pay')) return 'pay';
  if (c === 'chain') return 'chain';
  if (c.includes('stable')) return 'stable';
  if (c.includes('govern')) return 'govern';
  if (c.includes('predict')) return 'predict';
  return 'default';
}

function primaryAction(kind: string, name: string, chain: string, capital: number): string {
  if (kind === 'basis') return `Buy the spot leg of ${name}'s basis trade with $${capital} on ${chain}, using the pair the app lists first`;
  if (kind === 'deriv') return `Deposit $${capital} of USDC as margin on ${name} on ${chain}`;
  if (kind === 'cdp') return `Supply $${capital} of USDC to ${name} on ${chain} and keep the deposit as collateral`;
  if (kind === 'lend') return `Supply $${capital} of USDC to ${name}'s main market on ${chain}`;
  if (kind === 'dex') return `Add $${capital} of USDC, paired as the app requires, to ${name}'s deepest pool on ${chain}`;
  if (kind === 'yield' || kind === 'vault') return `Deposit $${capital} of USDC into ${name}'s primary vault on ${chain}`;
  if (kind === 'rwa') return `Subscribe $${capital} of the yield asset ${name} offers on ${chain}, or the smallest size the app accepts if that size is higher`;
  if (kind === 'stake') return `Stake $${capital} of the asset ${name} accepts on ${chain} and keep the receipt in this wallet`;
  if (kind === 'insurance') return `Buy $${capital} of cover from ${name} on ${chain}`;
  if (kind === 'pay') return `Send $${capital} through ${name} on ${chain} to a second wallet you control`;
  if (kind === 'chain') return `Move $${capital} onto ${chain} and hold it in the wallet that will use ${name}`;
  if (kind === 'stable') return `Mint or deposit $${capital} of the stable asset ${name} issues on ${chain}`;
  if (kind === 'govern') return `Deposit $${capital} into the lock ${name} uses for voting on ${chain}`;
  if (kind === 'predict') return `Fund ${name} with $${capital} on ${chain} and open one small position`;
  return `Deposit $${capital} of USDC into ${name} on ${chain} and leave the receipt in this wallet`;
}

function secondAction(kind: string, name: string): string {
  if (kind === 'basis') return `Open the hedge leg ${name} pairs with that spot, at the smallest size the app allows`;
  if (kind === 'deriv') return `Place a reduce-only order on ${name} that hedges about a quarter of the margin`;
  if (kind === 'cdp' || kind === 'lend') return `Borrow 10 percent of the deposit from the same ${name} market, then repay half of that borrow before the hold ends`;
  if (kind === 'dex') return `Swap $10 of USDC through the ${name} pool you just funded, and leave the liquidity in place`;
  if (kind === 'yield' || kind === 'vault' || kind === 'rwa') return `Withdraw 10 percent from ${name} and deposit that amount straight back, so the position has two actions rather than one`;
  if (kind === 'stake') return `Delegate the ${name} receipt to the operator the app lists first`;
  if (kind === 'insurance') return `Extend the ${name} cover by 7 days, or buy the cheapest listed policy if the app will not extend`;
  if (kind === 'pay' || kind === 'chain') return `Send $5 from the same wallet to a second address you control, so the record is not a single transfer`;
  if (kind === 'govern') return `Cast one vote on a live ${name} proposal, or abstain if that is all the app allows without more capital`;
  if (kind === 'predict') return `Close half of the ${name} position and leave the rest open through the hold`;
  return `Withdraw 10 percent from ${name} and deposit that amount back`;
}

function chainNote(name: string, chain: string, onCard: boolean, listed: number): string {
  if (!onCard && listed === 0) return 'The snapshot names no chain, so the plan uses the $1.50 default and whichever chain the app itself asks for';
  if (!onCard) return `${chain} is not on this board's gas card, so the plan uses the $1.50 default rather than a guessed fee`;
  if (listed === 1) return `${name} lists only ${chain}, and the gas card prices that chain as follows`;
  return `${chain} is the cheapest chain ${name} lists on this board's gas card`;
}

/** Six steps. Each one names the protocol, a dollar cost and a time, from the snapshot's own fields. */
export function farmSteps(p: SnapshotProtocol, age: number | null, meta: FarmMeta): string[] {
  const gas = money(meta.gas_cents);
  const weekly = money(meta.gas_cents * Math.max(1, Math.round(meta.hold_days / 7)));
  const weeks = Math.max(1, Math.round(meta.hold_days / 7));
  const kind = kindOf(p.category);
  const pct = signedPct(p.change_7d);
  const basis = p.change_7d === null ? '0' : (Math.round(p.change_7d * 100) / 100).toFixed(2);
  const ageText = age === null ? 'no listing date, so the value model treats the unissued life as 365 days' : `${age} days on record with no token recorded`;
  const note = chainNote(p.name, meta.chain, meta.gas_on_card, p.chains.length);
  const steps = [
    `Open a new wallet that will farm ${p.name} only. ${note}. Cost: ${gas} to fund gas on ${meta.chain} and ${gas} left in the wallet. Time: 10 minutes.`,
    `${primaryAction(kind, p.name, meta.chain, meta.capital_usd)}. Cost: $${meta.capital_usd} of principal and about ${gas} of gas. Time: 20 minutes.`,
    `${secondAction(kind, p.name)}. Cost: about ${gas} of gas and no new principal. Time: 15 minutes.`,
    `Once a week for ${weeks} weeks, do one more action inside ${p.name} on ${meta.chain}: a deposit, a repayment, a swap or a vote. Cost: ${gas} a week, ${weekly} over the window. Time: 10 minutes a week.`,
    `Keep the position for ${meta.hold_days} days. This snapshot shows ${pct} TVL over seven days. Unwind if a later seven-day reading is 20 points worse than ${basis}. Cost: about ${gas} to exit; the $${meta.capital_usd} comes back, less any loss inside the position. Time: ${meta.hold_days} days, then 15 minutes.`,
    `Write down the wallet, the open date and every transaction hash before you claim. Claim only inside the ${p.name} app on ${meta.chain}, and do not pay a third party to claim for you. ${p.name} has ${ageText}. Cost: nothing to keep the log. Time: 10 minutes.`,
  ];
  return steps;
}

interface Scored {
  protocol: SnapshotProtocol;
  age: number | null;
  age_assumed: boolean;
  band: 'watchlist' | 'early';
  peer_bps: number;
  peer_n: number;
  peer_source: 'category' | 'global';
  growth_bps: number;
  tenure_bps: number;
  breadth_bps: number;
  implied: number;
  meta: FarmMeta;
}

function scoreOne(p: SnapshotProtocol, snapshot: Snapshot, peers: PeerRow[], globalBps: number, band: 'watchlist' | 'early'): Scored {
  const age = ageDays(snapshot.as_of, p.listed_at);
  const tenure = tenureBps(age, MODEL);
  const peer = lookupPeer(p.category, peers, globalBps, MODEL);
  const growth = growthBps(p.change_7d, MODEL);
  const breadth = breadthBps(p.chains.length, MODEL);
  const implied = impliedUsd(p.tvl_usd, peer.peer_bps, growth, tenure.bps, breadth);
  const chosen = chooseChain(p.chains);
  const meta: FarmMeta = {
    chain: chosen.chain,
    gas_cents: chosen.gas_cents,
    gas_on_card: chosen.gas_on_card,
    capital_usd: capitalUsd(p.tvl_usd, p.change_7d, MODEL),
    hold_days: holdDays(age, p.change_7d),
  };
  return {
    protocol: p,
    age,
    age_assumed: tenure.assumed,
    band,
    peer_bps: peer.peer_bps,
    peer_n: peer.peer_n,
    peer_source: peer.peer_source,
    growth_bps: growth,
    tenure_bps: tenure.bps,
    breadth_bps: breadth,
    implied,
    meta,
  };
}

function toRow(s: Scored, rank: number, tvlRank: number): BoardRow {
  const p = s.protocol;
  return {
    rank,
    tvl_rank: tvlRank,
    slug: p.slug,
    name: p.name,
    category: p.category,
    chains: p.chains,
    tvl_usd: p.tvl_usd,
    change_7d: p.change_7d,
    mcap_usd: null,
    listed_at: p.listed_at,
    gecko_id: null,
    symbol: null,
    age_days: s.age,
    age_assumed: s.age_assumed,
    band: s.band,
    peer_bps: s.peer_bps,
    peer_n: s.peer_n,
    peer_source: s.peer_source,
    growth_bps: s.growth_bps,
    tenure_bps: s.tenure_bps,
    breadth_bps: s.breadth_bps,
    implied_value_usd: s.implied,
    chain: s.meta.chain,
    gas_cents: s.meta.gas_cents,
    gas_on_card: s.meta.gas_on_card,
    capital_usd: s.meta.capital_usd,
    hold_days: s.meta.hold_days,
    farm_steps: farmSteps(p, s.age, s.meta),
  };
}

/** The ranked board, the peer table, and the protocols the file deliberately does not score. */
export function buildRadar(snapshot: Snapshot): { board: BoardRow[]; radar: RadarData } {
  const watch = new Set(snapshot.watchlist);
  const peers = peerTable(snapshot.protocols, MODEL);
  const chosen: Scored[] = [];
  const unscored: UnscoredRow[] = [];
  let preToken = 0;
  for (const p of snapshot.protocols) {
    if (!isPreToken(p)) continue;
    preToken += 1;
    const onList = watch.has(p.slug);
    if (onList) {
      chosen.push(scoreOne(p, snapshot, peers.peer_rows, peers.global_peer_bps, 'watchlist'));
      continue;
    }
    if (p.tvl_usd >= snapshot.floor_usd) {
      unscored.push({
        slug: p.slug,
        name: p.name,
        category: p.category,
        tvl_usd: p.tvl_usd,
        reason: productReason(p) === null ? 'omitted-by-watchlist' : 'product-rule',
      });
      continue;
    }
    if (productReason(p) !== null) continue;
    chosen.push(scoreOne(p, snapshot, peers.peer_rows, peers.global_peer_bps, 'early'));
  }
  const byTvl = chosen.slice().sort((a, b) => b.protocol.tvl_usd - a.protocol.tvl_usd || byCode(a.protocol.slug, b.protocol.slug));
  const tvlRank = new Map<string, number>();
  for (let i = 0; i < byTvl.length; i++) tvlRank.set(byTvl[i]!.protocol.slug, i + 1);
  chosen.sort((a, b) => b.implied - a.implied || byCode(a.protocol.slug, b.protocol.slug));
  const board = chosen.map((s, i) => toRow(s, i + 1, tvlRank.get(s.protocol.slug)!));
  unscored.sort((a, b) => b.tvl_usd - a.tvl_usd || byCode(a.slug, b.slug));
  let moved = 0;
  let early = 0;
  for (const row of board) {
    if (Math.abs(row.tvl_rank - row.rank) >= 10) moved += 1;
    if (row.band === 'early') early += 1;
  }
  const omitted = unscored.filter((u) => u.reason === 'omitted-by-watchlist');
  const radar: RadarData = {
    as_of: snapshot.as_of,
    floor_usd: snapshot.floor_usd,
    model: MODEL,
    peer_skip: PEER_SKIP,
    global_peer_bps: peers.global_peer_bps,
    global_peer_n: peers.global_peer_n,
    peer_rows: peers.peer_rows,
    counts: {
      protocols: snapshot.protocols.length,
      pre_token: preToken,
      token_recorded: snapshot.protocols.length - preToken,
      watchlist: snapshot.watchlist.length,
      board: board.length,
      early,
      peers: peers.global_peer_n,
      moved_by_10: moved,
      unscored_large: unscored.length,
      unscored_omitted: omitted.length,
    },
    unscored: omitted,
    rows: board,
  };
  return { board, radar };
}

/** Why a board is not one the gate will take, or null. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  if (board.length < 100 || board.length > 4000) return `the board has ${board.length} rows`;
  const slugs = new Set<string>();
  for (const row of board) {
    if (slugs.has(row.slug)) return `duplicate slug ${row.slug}`;
    slugs.add(row.slug);
    if (row.name.trim().length === 0) return `${row.slug} has an empty name`;
    if (!Number.isSafeInteger(row.implied_value_usd) || row.implied_value_usd <= 0 || row.implied_value_usd > 100_000_000_000_000) {
      return `${row.slug} has implied value ${row.implied_value_usd}`;
    }
    if (row.farm_steps.length < 3 || row.farm_steps.length > 12) return `${row.slug} has ${row.farm_steps.length} farm steps`;
    for (const step of row.farm_steps) {
      const trimmed = step.trim();
      if (trimmed.length < 20 || trimmed.length > 600) return `${row.slug} has a farm step of ${trimmed.length} characters`;
    }
  }
  const known = new Set(snapshot.protocols.map((p) => p.slug));
  for (const slug of slugs) if (!known.has(slug)) return `${slug} is not in the snapshot`;
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slugs: ${missing.slice(0, 5).join(', ')}`;
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} is missing`;
  const byRank = board.slice().sort((a, b) => a.rank - b.rank);
  for (let i = 1; i < byRank.length; i++) {
    if (byRank[i]!.implied_value_usd > byRank[i - 1]!.implied_value_usd) return `rank ${byRank[i]!.rank} outranks the row above it`;
  }
  if (board.length >= 2 && byRank[0]!.implied_value_usd === byRank[byRank.length - 1]!.implied_value_usd) {
    return `all ${board.length} rows share one implied value`;
  }
  return null;
}

/** The snapshot out of a file's text. */
export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot.json is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new SnapshotError('snapshot.json is not an object');
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) throw new SnapshotError('snapshot.json has no as_of date');
  if (typeof o.source !== 'string') throw new SnapshotError('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) throw new SnapshotError('snapshot.json has no floor_usd');
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) throw new SnapshotError('snapshot.json has no watchlist');
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new SnapshotError(`protocol ${i} is not an object`);
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) {
      throw new SnapshotError(`protocol ${i} lacks a slug, a name or a TVL`);
    }
    return {
      slug: p.slug,
      name: p.name,
      category: typeof p.category === 'string' ? p.category : null,
      chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
      tvl_usd: p.tvl_usd,
      change_7d: typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : null,
      mcap_usd: typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
      listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
      gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
      symbol: typeof p.symbol === 'string' ? p.symbol : null,
    };
  });
  return { as_of: o.as_of, source: o.source, floor_usd: o.floor_usd, protocols, watchlist: o.watchlist as string[] };
}

/** data.js sits beside dashboard/, not inside it, so the dossier's source cap stays on the page. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
