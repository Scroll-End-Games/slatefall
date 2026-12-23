// Saving and loading on the phone (design v1.9, section 9). Nothing is imported.
// Four entries. "slatefall:v1" keeps its form of version 0.1: the best score, the light or dark
// choice, the two sound switches (false is Off), whether "How to play" has been closed once, and the
// game in progress. "slatefall:volume", since version 0.2, holds the levels of the two volumes, and
// "slatefall:controls" the switch Mouse controls, so that a page of version 0.1 still open, which
// writes back only the fields it knows, never wipes them, and reads nothing it does not know.
// "slatefall:vibration", since version 0.3, holds the switch Vibration, apart for the same reason.
// Every function stays harmless when the storage is missing, full or holds something broken.

export const KEY = "slatefall:v1";
export const VOLUME = "slatefall:volume";
export const CONTROLS = "slatefall:controls";
export const VIBRATION = "slatefall:vibration";

// What load gives when nothing usable is there.
const fresh = () => ({ best: 0, dark: null, music: true, sounds: true, seen: false, game: null });

const whole = (value, min, max) => Number.isInteger(value) && value >= min && value <= max;

// A saved game is taken only when it has the shape of a game: a well of 14 rows of 8 numbers
// from 0 to 10, a piece or none, and whole numbers where the rules have them. Anything else is no game.
function gameFrom(saved) {
  if (saved === null || typeof saved !== "object") return null;
  const { well, piece, next, bag, rng, score, rows, level, status } = saved;
  if (!Array.isArray(well) || well.length !== 14) return null;
  for (const row of well) {
    if (!Array.isArray(row) || row.length !== 8 || !row.every((v) => whole(v, 0, 10))) return null;
  }
  if (piece !== null) {
    if (typeof piece !== "object") return null;
    if (!whole(piece.kind, 1, 10) || !whole(piece.rot, 0, 3) || !whole(piece.x, -3, 8) || !whole(piece.y, -3, 14)) return null;
  }
  if (!whole(next, 1, 10)) return null;
  if (!Array.isArray(bag) || bag.length > 10 || !bag.every((v) => whole(v, 1, 10))) return null;
  if (!whole(rng, 0, 4294967295)) return null;
  if (!whole(score, 0, Number.MAX_SAFE_INTEGER) || !whole(rows, 0, Number.MAX_SAFE_INTEGER) || !whole(level, 1, Number.MAX_SAFE_INTEGER)) return null;
  if (status !== "playing" && status !== "paused" && status !== "over") return null;
  return {
    well: well.map((row) => row.slice()),
    piece: piece && { kind: piece.kind, rot: piece.rot, x: piece.x, y: piece.y },
    next,
    bag: bag.slice(),
    rng, score, rows, level, status,
  };
}

// Reads what was saved. Every part that is not usable is replaced by its fresh value.
export function load(storage) {
  const data = fresh();
  try {
    const text = storage.getItem(KEY);
    if (typeof text !== "string") return data;
    const saved = JSON.parse(text);
    if (saved === null || typeof saved !== "object" || Array.isArray(saved)) return data;
    if (whole(saved.best, 0, Number.MAX_SAFE_INTEGER)) data.best = saved.best;
    if (typeof saved.dark === "boolean") data.dark = saved.dark;
    if (typeof saved.music === "boolean") data.music = saved.music;
    if (typeof saved.sounds === "boolean") data.sounds = saved.sounds;
    if (typeof saved.seen === "boolean") data.seen = saved.seen;
    data.game = gameFrom(saved.game);
    return data;
  } catch {
    return fresh();
  }
}

// Writes everything. Answers whether it worked; it never throws.
export function save(storage, data) {
  try {
    storage.setItem(KEY, JSON.stringify(data));
    return true;
  } catch {
    return false;
  }
}

// Saves a page's data without undoing what another page of the game has saved since this one
// read the storage: a tab left open beside the game on the home screen shares its storage.
// The best score never goes down, and "How to play" stays seen once it has been. A page that has
// no game of its own (own: false: it has not played) leaves the saved game in progress alone.
// Answers what was written, or null when it could not be; it never throws.
export function keep(storage, data, own = true) {
  const there = load(storage);
  const merged = {
    ...data,
    best: Math.max(data.best, there.best),
    seen: data.seen || there.seen,
    game: own ? data.game : there.game,
  };
  return save(storage, merged) ? merged : null;
}

// ---------- The levels of the two volumes ----------
// { v: 1, music, sounds, start }: for each volume the level it has while it is on, a whole number
// from 1 to 10, and, since version 0.2.2, `start`, the level a bar starts at (START). Whether it is on
// stays in "slatefall:v1", as in version 0.1. An entry that is not an object with v: 1, and a level in
// it that is not a whole number from 1 to 10, count as missing.
// Since version 0.2.2 a bar starts at level 6, 16 dB under full (design v1.8, section 9); in versions
// 0.2.0 and 0.2.1 it started at 10, full, which the owner found too loud. Their entries carry no
// `start`: a level of 10 there is a bar never moved, so it starts at START as well; any other level
// there is the player's own choice, and is kept. A page of 0.2.0 or 0.2.1 still open reads the
// levels and leaves `start` out when it writes them back: the next page of 0.2.2 then reads a 10 as
// START, never anything louder.
export const START = 6;

// Reads the two levels. A level that is missing or not usable is taken from `fallback`: START unless
// said otherwise. Answers { music, sounds }; it never throws.
export function loadVolume(storage, fallback = { music: START, sounds: START }) {
  const levels = { music: fallback.music, sounds: fallback.sounds };
  try {
    const text = storage.getItem(VOLUME);
    if (typeof text !== "string") return levels;
    const saved = JSON.parse(text);
    if (saved === null || typeof saved !== "object" || Array.isArray(saved) || saved.v !== 1) return levels;
    // Kept by version 0.2.0 or 0.2.1 (no usable `start`): a level of 10 there starts at START.
    const before = !whole(saved.start, 1, 10);
    const level = (value) => (before && value === 10 ? START : value);
    if (whole(saved.music, 1, 10)) levels.music = level(saved.music);
    if (whole(saved.sounds, 1, 10)) levels.sounds = level(saved.sounds);
    return levels;
  } catch {
    return { music: fallback.music, sounds: fallback.sounds };
  }
}

// Writes the two levels into their own entry, with the level a bar starts at; a level that is not a
// whole number from 1 to 10 is written as 10. Answers whether it worked; it never throws.
export function saveVolume(storage, levels) {
  const level = (value) => (whole(value, 1, 10) ? value : 10);
  try {
    storage.setItem(VOLUME, JSON.stringify({ v: 1, music: level(levels?.music), sounds: level(levels?.sounds), start: START }));
    return true;
  } catch {
    return false;
  }
}

// ---------- The switch Mouse controls ----------
// { v: 1, mouse }: mouse is true while the switch Mouse controls is On, false while it is Off. An
// entry that is not an object with v: 1 and mouse true or false counts as missing.

// Reads the switch. When the entry is missing or not usable, the switch is taken from `fallback`:
// Off, unless said otherwise. Answers { mouse }; it never throws.
export function loadControls(storage, fallback = { mouse: false }) {
  const missing = () => ({ mouse: fallback?.mouse === true });
  try {
    const text = storage.getItem(CONTROLS);
    if (typeof text !== "string") return missing();
    const saved = JSON.parse(text);
    if (saved === null || typeof saved !== "object" || Array.isArray(saved) || saved.v !== 1) return missing();
    if (typeof saved.mouse !== "boolean") return missing();
    return { mouse: saved.mouse };
  } catch {
    return missing();
  }
}

// Writes the switch into its own entry; anything but true is written as Off. Answers whether it
// worked; it never throws.
export function saveControls(storage, controls) {
  try {
    storage.setItem(CONTROLS, JSON.stringify({ v: 1, mouse: controls?.mouse === true }));
    return true;
  } catch {
    return false;
  }
}

// ---------- The switch Vibration ----------
// { v: 1, on }: on is true while the switch Vibration is On, as it is at first, false while it is Off.
// An entry that is not an object with v: 1 and on true or false counts as missing.

// Reads the switch. When the entry is missing or not usable, the switch is taken from `fallback`: On,
// unless said otherwise. Answers { on }; it never throws.
export function loadVibration(storage, fallback = { on: true }) {
  const missing = () => ({ on: fallback?.on !== false });
  try {
    const text = storage.getItem(VIBRATION);
    if (typeof text !== "string") return missing();
    const saved = JSON.parse(text);
    if (saved === null || typeof saved !== "object" || Array.isArray(saved) || saved.v !== 1) return missing();
    if (typeof saved.on !== "boolean") return missing();
    return { on: saved.on };
  } catch {
    return missing();
  }
}

// Writes the switch into its own entry; anything but false is written as On. Answers whether it
// worked; it never throws.
export function saveVibration(storage, vibration) {
  try {
    storage.setItem(VIBRATION, JSON.stringify({ v: 1, on: vibration?.on !== false }));
    return true;
  } catch {
    return false;
  }
}
