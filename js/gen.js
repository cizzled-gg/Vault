// Password / passphrase / PIN generation (unbiased CSPRNG sampling) and strength estimation.

export const WORDS = Array.from(new Set(`
acorn amber anchor aspen aurora autumn bamboo basin beach birch bloom bluff boulder branch breeze brook canyon cedar cliff clover coast comet coral cove crater creek crest crystal dawn delta desert dune dusk eagle ember falcon fern field fjord flame flint forest fossil frost garden geyser glacier glade gorge grove gulf harbor haven hazel heron hill island ivory jungle kelp lagoon lake lava leaf ledge lichen lotus maple marsh meadow mesa mist moon moss mountain oasis ocean olive orchid otter pearl pebble pine plain planet pond prairie quartz rain rapid raven reef ridge river rock sage sand shore sierra silver sky slope snow solar spring spruce star stone storm stream summit sunset swamp thunder tide timber trail tulip tundra valley velvet violet volcano water willow wind winter
alpaca badger beaver bison bobcat camel condor cougar coyote crane dingo dolphin donkey dragon ferret finch gecko gibbon gopher horse ibis jackal jaguar koala lemur lizard llama lynx magpie marmot meerkat moose newt ocelot osprey panda parrot pelican penguin pigeon puffin python quail rabbit raccoon robin salmon seal shark sparrow squid stork swan tiger toucan turtle viper walrus weasel whale wolf wombat yak zebra
anvil arrow basket beacon bell bottle bridge bucket button cabin candle canoe castle chain chair clock compass cradle curtain dagger drum engine fabric fence flute fountain gadget galaxy gate glass globe hammer helmet jacket kettle ladder lantern lever locket magnet mirror needle orbit paddle pencil piano pillar pocket pulley puzzle quilt radio ribbon rocket saddle sail scroll shield signal sketch spoon statue tablet teapot tunnel umbrella vessel wagon wallet window wrench
almond apricot banana barley basil berry biscuit butter cacao cherry cinnamon citrus cocoa coffee cookie cumin curry date fennel garlic ginger grape guava honey jelly kiwi lemon lentil mango melon millet mint mocha noodle nutmeg onion orange papaya pasta peach peanut pepper pickle plum pretzel pumpkin quince radish raisin rice saffron salad sesame spice sugar syrup thyme toffee tomato truffle vanilla walnut wheat yogurt
active agile alert ample bold brave brief bright calm candid clever cosmic crisp daring deep eager early earnest elegant epic fair fancy fierce first fleet fluent frank free fresh gentle giant glad grand great happy hardy honest humble jolly keen kind lively loyal lucky lunar magic merry mighty modest noble novel nimble open patient plucky polite proud quick quiet ready regal royal rustic sharp shiny silent simple sleek smart smooth snappy solid steady sturdy sunny super swift tidy tiny tough true trusty vivid warm wise witty zesty
alps andes athens berlin cairo delhi dublin geneva havana kyoto lagos lima lisbon london madrid milan nairobi osaka oslo paris prague quebec rome seoul sydney tokyo vienna zurich
artist baker banker barber boxer builder chef clerk coach diver driver farmer fisher guide hunter judge knight mason miner monk nurse painter pilot poet potter ranger sailor scout singer skater smith tailor teacher tutor weaver writer
moment season sunrise twilight midnight noon eclipse nebula meteor cosmos zenith equinox
arch circle cube cone curve prism sphere spiral square wave
bronze copper cotton gold iron jade leather marble nickel opal paper steel wool
banjo cello chorus drums guitar harp lyric melody opera rhythm tempo tenor viola violin
chess domino kayak skate surf tennis archery rowing
binary cipher cursor pixel vector kernel socket packet router
`.split(/\s+/).filter((w) => w.length >= 3)));

const WORDSET = new Set(WORDS);
const crypto = globalThis.crypto;

/** Uniform integer in [0, n) via rejection sampling (no modulo bias). */
export function randInt(n) {
  if (!(n > 0) || n > 0xffffffff) throw new Error('randInt range');
  const limit = Math.floor(0x100000000 / n) * n;
  const a = new Uint32Array(1);
  do { crypto.getRandomValues(a); } while (a[0] >= limit);
  return a[0] % n;
}
export const pick = (arr) => arr[randInt(arr.length)];
export function shuffle(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = randInt(i + 1); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

export const SETS = {
  lower: 'abcdefghijklmnopqrstuvwxyz',
  upper: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ',
  digits: '0123456789',
  symbols: '!@#$%^&*()-_=+[]{};:,.<>/?~',
};
const AMBIGUOUS = new Set('Il1O0o|`\'"');

export function generatePassword(o = {}) {
  const { length = 20, lower = true, upper = true, digits = true, symbols = true, noAmbiguous = false, exclude = '' } = o;
  const ban = new Set([...(exclude || '')]);
  const pools = [];
  for (const [name, on] of [['lower', lower], ['upper', upper], ['digits', digits], ['symbols', symbols]]) {
    if (!on) continue;
    const chars = [...SETS[name]].filter((c) => !ban.has(c) && !(noAmbiguous && AMBIGUOUS.has(c)));
    if (chars.length) pools.push(chars);
  }
  if (!pools.length) throw new Error('Select at least one character set');
  const len = Math.max(pools.length, Math.min(256, length | 0));
  const all = pools.flat();
  const chars = pools.map(pick);                       // guarantee one of each selected set
  while (chars.length < len) chars.push(pick(all));
  return { value: shuffle(chars).join(''), bits: len * Math.log2(all.length) };
}

export function generatePassphrase(o = {}) {
  const { words = 6, sep = '-', capitalize = false, addNumber = false } = o;
  const n = Math.max(2, Math.min(20, words | 0));
  const parts = Array.from({ length: n }, () => {
    const w = pick(WORDS);
    return capitalize ? w[0].toUpperCase() + w.slice(1) : w;
  });
  let bits = n * Math.log2(WORDS.length);
  if (addNumber) { parts[randInt(n)] += String(randInt(100)); bits += Math.log2(100 * n); }
  return { value: parts.join(sep), bits };
}

export function generatePin(len = 6) {
  const n = Math.max(3, Math.min(32, len | 0));
  let s = '';
  for (let i = 0; i < n; i++) s += randInt(10);
  return { value: s, bits: n * Math.log2(10) };
}

// ---------- strength estimation (conservative heuristic, NOT a guarantee) ----------
const COMMON = ['password', 'passw0rd', '123456', 'qwerty', 'letmein', 'admin', 'welcome', 'iloveyou', 'dragon', 'monkey',
  'football', 'abc123', 'login', 'master', 'shadow', 'sunshine', 'princess', 'trustno1', '000000', '111111', 'asdfgh', 'zxcvbn', '1q2w3e'];

function segmentWords(low) {
  // fewest dictionary words that exactly spell `low` (letters only), or null
  const n = low.length, best = Array(n + 1).fill(Infinity);
  best[0] = 0;
  for (let i = 1; i <= n; i++) for (let j = Math.max(0, i - 10); j < i; j++) {
    if (best[j] + 1 < best[i] && WORDSET.has(low.slice(j, i))) best[i] = best[j] + 1;
  }
  return best[n] === Infinity ? null : best[n];
}

export function estimateBits(pw) {
  const s = String(pw || '');
  if (!s) return 0;
  const low = s.toLowerCase();
  const letters = low.replace(/[^a-z]/g, '');
  const parts = low.split(/[^a-z]+/).filter(Boolean);
  // Looks like words from our list (with optional digits/separators)?
  if (parts.length && parts.join('').length >= low.replace(/[^a-z]/g, '').length) {
    let total = 0, ok = true;
    for (const p of parts) { const k = segmentWords(p); if (k == null) { ok = false; break; } total += k; }
    if (ok && total) {
      const extra = (s.match(/\d/g) || []).length * 3.32 + (s.match(/[^A-Za-z0-9]/g) || []).length * 1.5 + (/[A-Z]/.test(s) ? 2 : 0);
      return Math.round(total * Math.log2(WORDS.length) + extra);
    }
  }
  let pool = 0;
  if (/[a-z]/.test(s)) pool += 26;
  if (/[A-Z]/.test(s)) pool += 26;
  if (/\d/.test(s)) pool += 10;
  if (/[^A-Za-z0-9]/.test(s)) pool += 33;
  let eff = s.length;
  eff -= (s.length - s.replace(/(.)\1{2,}/g, '$1$1').length);            // long runs count ~2
  let seq = 0;
  for (let i = 2; i < s.length; i++) {
    const a = s.charCodeAt(i - 2), b = s.charCodeAt(i - 1), c = s.charCodeAt(i);
    if (b - a === c - b && Math.abs(b - a) === 1) seq++;
  }
  eff -= seq * 0.8;
  for (const w of COMMON) if (low.includes(w)) eff -= w.length * 0.85;
  const uniq = new Set(s).size;
  if (uniq < s.length / 2) eff -= (s.length - 2 * uniq) * 0.5;
  eff = Math.max(1, eff);
  void letters;
  return Math.max(0, Math.round(eff * Math.log2(Math.max(pool, 2)) * 0.85));
}

export function strengthLabel(bits) {
  if (bits < 36) return { name: 'Very weak', level: 0 };
  if (bits < 60) return { name: 'Weak', level: 1 };
  if (bits < 80) return { name: 'Fair', level: 2 };
  if (bits < 100) return { name: 'Strong', level: 3 };
  return { name: 'Excellent', level: 4 };
}
