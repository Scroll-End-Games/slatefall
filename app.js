// Slatefall: the screen and the loop (design v1.9, sections 6, 7, 9 and 10).
// Draws the state, keeps the beat, shows the panels, and hands buttons, fingers, keys and the mouse to the rules.
import {
  WIDTH, HEIGHT, cells, fits, newGame, move, rotate, softDrop, hardDrop, tick, landing, interval, pause, resume,
} from "./core.js";
import {
  ART, SIGN_HEIGHT, ICONS, textWidth, drawText, drawTitle, titleSize, titleScale, thousands, slotOf, drawTile, pixelRect, drawKey, drawIcon,
  barLayout, levelAt, partAt,
} from "./pixel.js";
import { startInput } from "./input.js";
import {
  KEY, VOLUME, CONTROLS, VIBRATION, load, keep, loadVolume, saveVolume, loadControls, saveControls, loadVibration, saveVibration,
} from "./store.js";
import * as audio from "./sound.js";
import { TEXTS as T } from "./texts.js";

// Whatever goes wrong in the sound, the game goes on without it: no call into sound.js can throw here.
const quiet = (fn) => (...args) => {
  try {
    return fn(...args);
  } catch {
    return undefined;
  }
};
const unlock = quiet(audio.unlock);
const sound = quiet(audio.play);
const hush = quiet(audio.hush);
const rest = quiet(audio.rest);
const setVolume = quiet(audio.setVolume);
const hearVolume = quiet(audio.hearVolume);
const soundState = quiet(audio.state);
const stopSamples = quiet(audio.stopSamples);
const startMusic = quiet(audio.startMusic);
const stopMusic = quiet(audio.stopMusic);
const alive = quiet(audio.alive);
const setLevel = quiet(audio.setLevel);

const root = document.documentElement;
const byId = (id) => document.getElementById(id);
const panel = byId("panel");
const screen = byId("screen");
const wellArea = byId("well-area");
const statusLine = byId("status");
const sheet = byId("sheet");
const sheetBody = byId("sheet-body");
const gameButtons = [...document.querySelectorAll(".pause, .keys .key")];

// ---------- The game, and what is kept beside it ----------

// The seed of a new game is chosen here, never in the rules.
const newSeed = () => Date.now() % 2147483647;

// What is kept on the phone (design section 9). A storage that cannot be reached is simply not used.
const storage = (() => {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
})();
const kept = load(storage);

// A saved game comes back only if it still obeys the rules: a piece that fits and no full row.
function broughtBack(saved) {
  if (!saved || saved.status === "over" || !saved.piece) return null;
  if (!fits(saved.well, saved.piece) || saved.well.some((row) => !row.includes(0))) return null;
  // A game that is brought back starts paused.
  return { ...saved, status: "paused" };
}

const restored = broughtBack(kept.game);
let game = restored ?? pause(newGame(newSeed()));  // a new game waits for Play
let mine = false;     // this page has changed the game since it loaded: the game to keep is its own
let unsaved = false;  // something has changed since the last save, or could not be kept
let lost = storage === null;  // nothing can be kept: the storage cannot be reached, or the last save failed
let broken = false;   // a fault in the game's own code has stopped the game (the safety net, below)
let falling = 0;      // counts the pieces as they come, so that a stroke knows the piece it began on
let best = kept.best;      // the best score
let dark = kept.dark;      // the player's choice: true for dark, false for light, null to follow the system
let music = kept.music;    // the Music switch: on or off
let sounds = kept.sounds;  // the Sounds switch: on or off
let levels = loadVolume(storage);  // the level of each volume while it is on, 1 to 10 (design section 9)
let mouse = loadControls(storage).mouse;  // the switch Mouse controls: on or off (design section 9)
let vibration = loadVibration(storage).on;  // the switch Vibration: on or off (design section 9)
let seen = kept.seen;      // "How to play" has been closed once
let newBest = false;

// The sound engine plays a volume at its level while its switch is on, and not at all while it is off.
const tellVolume = (kind) => setVolume(kind, (kind === "music" ? music : sounds) ? levels[kind] : 0);

// The level a volume bar shows and tells, a whole number from 0 to 10: its volume's level while it is
// on, 0 while it is Off. A level that is not a whole number from 1 to 10 is never shown or told: it
// counts as 10, as the sound engine counts it.
function shownLevel(kind) {
  if (!(kind === "music" ? music : sounds)) return 0;
  const level = levels[kind];
  return Number.isInteger(level) && level >= 1 && level <= 10 ? level : 10;
}

// The switch Mouse controls shows on a PC only: where the screen's main pointer is not coarse, the
// same test How to play uses to choose its lines (design section 9). Where it is not shown, the game
// plays as with the switch Off, whatever is kept, and leaves what is kept as it is.
const coarse = window.matchMedia("(pointer: coarse)");
const onPC = () => !coarse.matches;
// The controls of the switch are in use: on a PC, with the switch On. input.js asks at every key and
// every press, so that a change counts at once.
const mouseControls = () => mouse && onPC();

// ---------- The phone's vibration (design section 10) ----------

// What the game lets the hand feel, softest first, as patterns for the browser's own vibration, in ms.
// The apps for a phone do not use them: they take the word alone and answer it with the phone's own touch
// feedback, which needs no permission (design section 11).
const BUZZES = { tick: 6, land: 10, drop: 16, rows: [18, 40, 18], four: [22, 40, 22, 40, 34], over: 60 };

// The app's own way to the phone's touch feedback: a function that takes one word of BUZZES, or null in
// a browser and in the files for a PC.
const appBuzz = (() => {
  try {
    const android = window.SlatefallTouch;
    if (android && typeof android.buzz === "function") return (word) => android.buzz(word);
    const apple = window.webkit?.messageHandlers?.slatefall;
    if (apple && typeof apple.postMessage === "function") return (word) => apple.postMessage(word);
  } catch {
    // no app: a browser's page
  }
  return null;
})();

// The phone can vibrate for the game: in an app for a phone, or in a browser that offers it on a touch
// screen. An iPhone's browser does not, and there the switch Vibration is not shown.
const canBuzz = () => appBuzz !== null || (coarse.matches && typeof navigator.vibrate === "function");

// Lets the hand feel one of BUZZES. Whatever goes wrong with it, the game goes on without it. A new one
// ends the one before, so a step or a landing stays unfelt until a longer one, as that of full rows, is over.
let feltUntil = -Infinity;
function buzz(word) {
  if (!vibration || broken || !canBuzz()) return;
  const now = performance.now();
  if ((word === "tick" || word === "land") && now < feltUntil) return;
  feltUntil = now + [BUZZES[word]].flat().reduce((sum, ms) => sum + ms, 0);
  try {
    if (appBuzz) appBuzz(word);
    // A browser lets a page vibrate only once it has been touched, and says so in the console before.
    else if (navigator.userActivation?.hasBeenActive !== false) navigator.vibrate(BUZZES[word]);
  } catch {
    // Nothing is felt, and nothing else changes.
  }
}

// Compares the state before and after a call, as soundFor does, and lets the hand feel the one thing
// that matters most: the end of the game, four rows, rows, a drop at once, a landing, a turn or a step
// sideways. A piece that only falls is not felt.
function feelFor(before, after, fn) {
  if (after.well !== before.well) {
    const rows = after.rows - before.rows;
    buzz(after.status === "over" ? "over" : rows >= 4 ? "four" : rows > 0 ? "rows" : fn === hardDrop ? "drop" : "land");
  } else if (fn === move || fn === rotate) buzz("tick");
}

// Saves everything: the four entries of design section 9. A game that is over is not a game in
// progress. Another page of the game may have saved since this one loaded (a tab left open beside
// the game on the home screen), so no page ever lowers the best score, and a page that has not played
// leaves the saved game alone (keep, in store.js). The levels and the switches Mouse controls and
// Vibration go into entries of their own, which no page of version 0.1 writes; a page that does not show
// a switch leaves its entry alone. After a fault nothing is written: what was kept stays as it was.
function persist() {
  if (broken) return;
  const written = keep(storage, { best, dark, music, sounds, seen, game: game.status !== "over" ? game : null }, mine);
  if (written) {
    best = written.best;
    seen = written.seen;
  }
  const leveled = saveVolume(storage, levels);
  const switched = !onPC() || saveControls(storage, { mouse });
  // What could not be kept stays unsaved: it is tried again at the next save and when the page
  // closes. The menu says in one plain line whether anything can be kept (finding A07).
  const felt = !canBuzz() || saveVibration(storage, { on: vibration });
  const failed = !written || !leveled || !switched || !felt;
  unsaved = failed;
  if (lost !== failed) {
    lost = failed;
    if (sheetName === "start" || sheetName === "paused") refreshSheet(sheetName);
  }
}
let beat = 0;      // ms since the last beat
let dirty = true;  // the game screen needs drawing

// Every change of the game goes through here. Answers whether anything changed.
// The state changes at once; what moves on the screen only follows it.
function apply(fn, ...args) {
  if (broken) return false;
  const before = game;
  const after = fn(before, ...args);
  if (after === before) return false;
  const now = performance.now();
  const drawn = before.piece ? shownPiece(now) : null;
  game = after;
  dirty = true;
  mine = true;
  unsaved = true;
  if (after.well !== before.well) falling++;
  moveFor(before, after, fn, drawn, now);
  // A soft drop that moves the piece, or a drop at once, starts the count of the beat again.
  if (fn === softDrop || fn === hardDrop) beat = 0;
  soundFor(before, after, fn);
  feelFor(before, after, fn);
  if (after.status === "over" && before.status !== "over") endGame();
  else if (after.level !== before.level || after.status !== before.status) tellStatus();
  // Saved when a piece settles, and when the game pauses, goes on or ends.
  if (after.well !== before.well || after.status !== before.status) persist();
  return true;
}

// ---------- Movement that follows the state (design section 6) ----------

let motion = { glide: 0, fade: 0, fall: 0, burst: 0, rise: 0, trail: 0, press: 0, level: 0, over: 0, title: 0, rain: 0 };  // ms, read from style.css
let glide = null;    // the falling piece on its way: { fromX, fromY, start }, in squares
let fading = null;   // full rows going: { well, rows, by, start }, the well as it was with them
let coming = null;   // the rows above on their way down: { by, start }, by[y] squares still to fall for row y
let chips = null;    // the chips of full rows: { bits: [{ x, y, vx, vy, tone, life }], start }, in art pixels
let points = null;   // the points of full rows over the well: { text, row, start }
let trail = null;    // the trail of a drop at once: { columns: [{ x, from, to }], start }, in squares
let thud = -Infinity;  // when a drop at once last hit the ground: the whole well gives a little
let pressing = null; // a settled piece giving its short press: { squares, start }
let levelUp = -Infinity;  // when the level last went up
let overTimer = 0;

// ---------- Unhurried presses ----------

// Tells an unhurried press from a hasty one, for the two buttons that end something. A press is
// hasty when it comes less than `rest` ms after start(), or less than HASTE ms after another hasty
// press: a run of quick presses that began too soon stays hasty until it pauses.
const HASTE = 600;      // ms
const OVER_REST = 900;  // ms after a game ends before New game answers; its panel shows after 400
const SURE_REST = 500;  // ms after "Sure? Press again" shows before the second press counts
const FOCUS_REST = 300; // ms after the page gets the keyboard back before the Paused panel takes a press, after the pause on blur
const POINTER_REST = 1000;  // ms the mouse pointer rests during play before it hides

function patience(rest) {
  let from = -Infinity;
  let hasty = -Infinity;
  // How long until a press would count, in ms; 0 when it would count now.
  const left = () => {
    const now = performance.now();
    return Math.max(0, from + rest - now, hasty + HASTE - now);
  };
  return {
    start() {
      from = performance.now();
      hasty = -Infinity;
    },
    left,
    // Takes a press and answers whether it counts.
    press() {
      if (left() === 0) return true;
      hasty = performance.now();
      return false;
    },
  };
}

// After a game ends, New game rests: a press that was meant for the game, such as one more drop,
// never starts the next game before the score has been seen.
const overWait = patience(OVER_REST);

// While New game rests, every press of the mouse anywhere on the page and every press of a game key
// counts as a press of its run, as a press on New game does: clicks or keys meant for the game keep it
// resting until they stop for HASTE ms. input.js tells of each of them.
function anyPress() {
  if (game.status === "over") overWait.press();
}

// A game is being played, with no panel open and no fault. Only then do held keys repeat, and, with
// the switch Mouse controls On, does the mouse turn the piece (input.js); only then, with the switch
// On, does the mouse pointer hide when it rests (below).
const playing = () => !sheetName && !broken && game.status === "playing";

// ---------- The mouse pointer rests during play ----------

// With the switch Mouse controls On, while a game is played, the mouse pointer over the page hides once
// it has not moved for POINTER_REST ms. It shows again at any movement, at once when a panel opens,
// whenever the game is not being played, and at once when the switch is turned Off. With the switch
// Off it stays visible, as in version 0.1.3. A mark on the root hides it (style.css).
let pointerTimer = 0;
let pointerAt = "";  // where the pointer last was: a move event that comes without a movement is none

function showPointer() {
  clearTimeout(pointerTimer);
  root.removeAttribute("data-hide-pointer");
}

// The pointer shows, and hides again once it has rested for POINTER_REST ms while the game is played
// with the switch On.
function restPointer() {
  showPointer();
  pointerTimer = setTimeout(() => {
    if (playing() && mouseControls()) root.setAttribute("data-hide-pointer", "");
  }, POINTER_REST);
}

window.addEventListener("pointermove", (event) => {
  if (event.pointerType === "touch") return;
  const at = `${event.clientX},${event.clientY}`;
  if (at === pointerAt) return;
  pointerAt = at;
  restPointer();
}, true);

// ---------- The press that brings the keyboard back ----------

// When the game has paused itself because its window lost the keyboard, a press on the Paused panel
// that comes while the page has no focus, or within FOCUS_REST ms of the page getting it, presses
// nothing: a click just outside itch.io's frame, or on another window, takes the keyboard away, and the
// next click, meant to turn, would otherwise land on a control of the panel.
let selfPaused = false;     // the Paused panel that is open was opened by the pause on blur
let away = false;           // the window has lost the keyboard (blur) and not got it back yet (focus)
let focusedAt = -Infinity;  // when the page last got the keyboard back
// The window's own blur and focus count beside document.hasFocus(): a press on a volume bar's blocks
// acts at pointerdown, before the focus that the press itself gives the window, and while a frame
// inside the page has the keyboard, document.hasFocus() still answers true.
const clickedBack = () => selfPaused && sheetName === "paused" && (away || !document.hasFocus() || performance.now() - focusedAt < FOCUS_REST);

// Where the falling piece is drawn right now, in squares: on its way during a glide, else where it is.
function shownPiece(now) {
  const { piece } = game;
  if (!glide || !piece) return piece;
  // A frame's time can lie a little before the change it draws, which counts from the moment it was made.
  const t = Math.max(0, (now - glide.start) / motion.glide);
  if (!(t < 1)) {
    glide = null;
    return piece;
  }
  const eased = 1 - (1 - t) * (1 - t);
  return { ...piece, x: glide.fromX + (piece.x - glide.fromX) * eased, y: glide.fromY + (piece.y - glide.fromY) * eased };
}

// Starts what should move after a change of the game.
function moveFor(before, after, fn, drawn, now) {
  if (after.well === before.well) {
    // The same piece moved or turned: it glides from where it was drawn to where it is.
    if (before.piece && after.piece && (after.piece.x !== before.piece.x || after.piece.y !== before.piece.y)) {
      glide = motion.glide > 0 ? { fromX: drawn.x, fromY: drawn.y, start: now } : null;
    }
    return;
  }
  // A piece settled. The next one starts at the top without a glide. The chips and the points of the
  // rows before may go on: they lie over the well and hide nothing that counts.
  glide = null;
  fading = null;
  coming = null;
  pressing = null;
  const settled = fn === hardDrop ? landing(before) : before.piece;
  if (!settled) return;
  const squares = cells(settled.kind, settled.rot).map(([x, y]) => [settled.x + x, settled.y + y]);
  if (fn === hardDrop) dropped(before.piece, settled, now);
  if (after.rows > before.rows && motion.fade > 0) {
    // Full rows fade before the rows above come down: until then the well is shown as it was.
    const well = before.well.map((row) => row.slice());
    for (const [x, y] of squares) well[y][x] = settled.kind;
    const rows = well.map((row, y) => (row.includes(0) ? -1 : y)).filter((y) => y >= 0);
    // The rows that stay, from top to bottom, take the lowest places of the new well.
    const stay = well.map((_, y) => y).filter((y) => !rows.includes(y));
    const by = [...rows.map(() => 0), ...stay.map((y, i) => rows.length + i - y)];
    fading = { well, rows, by, start: now };
    if (motion.burst > 0) chips = { bits: chipsOf(well, rows), start: now };
    // The points of the rows alone, without those of the squares a drop at once fell through.
    const forRows = after.score - before.score - (settled.y - before.piece.y);
    if (motion.rise > 0) points = { text: `+${thousands(forRows)}`, row: rows[0], start: now };
  } else if (after.rows === before.rows && motion.press > 0) {
    pressing = { squares, start: now };
  }
  if (after.level > before.level) levelUp = now;
}

// A drop at once: a trail from where the piece was to where it lies, one strip per column, and the well
// gives a little under it. A drop of a square or two is no more than a landing.
function dropped(from, to, now) {
  if (to.y - from.y < 3) return;
  if (motion.press > 0) thud = now;
  if (!(motion.trail > 0)) return;
  const tops = new Map();
  for (const [x, y] of cells(from.kind, from.rot)) tops.set(x, Math.min(y, tops.get(x) ?? y));
  trail = { columns: [...tops].map(([x, y]) => ({ x: from.x + x, from: from.y + y, to: to.y + y })), start: now };
}

// The chips of full rows: a few bits of every block, thrown up and to the side, in the tones of the look.
const CHIPS = 3;        // of every block
const GRAVITY = 420;    // art pixels per second per second
function chipsOf(well, rows) {
  const bits = [];
  for (const y of rows) {
    for (let x = 0; x < WIDTH; x++) {
      for (let i = 0; i < CHIPS; i++) {
        bits.push({
          x: x * ART + Math.random() * (ART - 1),
          y: y * ART + Math.random() * (ART - 1),
          vx: (Math.random() - 0.5) * 90 + (x - (WIDTH - 1) / 2) * 6,
          vy: -30 - Math.random() * 70,
          tone: 1 + (i % 2),
          life: 0.55 + Math.random() * 0.45,  // of the time the burst takes
        });
      }
    }
  }
  return bits;
}

// Nothing moves on the well any more: a new game, or a game taken over from another page.
function stand() {
  glide = null;
  fading = null;
  coming = null;
  chips = null;
  points = null;
  trail = null;
  thud = -Infinity;
  pressing = null;
  levelUp = -Infinity;
}

// Something is still moving, or has just stopped: the screen is drawn again on this frame.
// The frame after the last movement is drawn too, so that what follows it shows at once:
// the rows that come down, the piece at rest, the level without its plate.
let wasMoving = false;
function moving(now) {
  if (fading && now - fading.start >= motion.fade) {
    // The full rows are gone: the rows above them fall to their new place.
    coming = motion.fall > 0 ? { by: fading.by, start: fading.start + motion.fade } : null;
    fading = null;
  }
  if (coming && now - coming.start >= motion.fall) coming = null;
  if (chips && now - chips.start >= motion.burst) chips = null;
  if (points && now - points.start >= motion.rise) points = null;
  if (trail && now - trail.start >= motion.trail) trail = null;
  if (pressing && now - pressing.start >= motion.press) pressing = null;
  if (glide && now - glide.start >= motion.glide) glide = null;
  const still = Boolean(glide || fading || coming || chips || points || trail || pressing) || now - thud < motion.press || now - levelUp < motion.level;
  const draw = still || wasMoving;
  wasMoving = still;
  return draw;
}

// Compares the state before and after a call and plays the matching sound (design section 10).
function soundFor(before, after, fn) {
  if (after.well !== before.well) {
    // A piece settled: its thud, or the sweep of a drop at once, then one after another
    // the rows, the new level and the end of the game.
    const chain = [fn === hardDrop ? "drop" : "land"];
    const rows = after.rows - before.rows;
    if (rows >= 4) chain.push("four");
    else if (rows > 0) chain.push(["rows", rows]);
    if (after.level > before.level) chain.push("level");
    if (after.status === "over") chain.push("over");
    // What the settling before this one left sounding is cut: two runs never sound on top of each other.
    hush();
    sound(...chain);
  } else if (fn === move) sound("move");
  else if (fn === rotate) sound("turn");
}

function tellStatus() {
  const say = T.status[game.status];
  statusLine.textContent = game.status === "over" ? say(game.score, best) : say(game.score, game.level);
}

// The end of a game: the tune stops and stays off; the falling phrase is already on its way.
function endGame() {
  stopMusic();
  showPointer();
  overWait.start();
  // Another page of the game may have made a better score since this one loaded.
  best = Math.max(best, load(storage).best);
  newBest = game.score > best;
  best = Math.max(best, game.score);
  tellStatus();
  // The last piece stands for a moment before the panel shows.
  clearTimeout(overTimer);
  if (motion.over > 0) overTimer = setTimeout(() => showSheet("over"), motion.over);
  else showSheet("over");
}

// A new game starts the tune from the top.
function startGame() {
  if (broken) return;
  clearTimeout(overTimer);
  stand();
  best = Math.max(best, game.score);
  game = newGame(newSeed());
  mine = true;
  falling++;
  beat = 0;
  dirty = true;
  hideSheet();
  tellStatus();
  // What a volume bar plays to be heard ends: the game has sounds of its own again.
  stopSamples();
  setLevel(game.level);
  startMusic(true);
  restPointer();
  persist();
}

// A resume made by the player plays its blip, and the tune goes on from the bar it stopped in.
// A page that has not played goes on with the game that is kept now: another page of the game may
// have kept a newer one since this page loaded, and the browser may not have said so yet.
// Resume and Play end what a volume bar plays to be heard, before the game's own sounds come back.
function resumeGame() {
  if (broken) return;
  if (!mine) takeGame();
  hideSheet();
  stopSamples();
  if (apply(resume)) {
    sound("resume");
    setLevel(game.level);
    startMusic();
    restPointer();
  }
  beat = 0;
}

// A pause silences everything; made by the player, it then plays its blip.
// The pause by itself, when the page goes out of sight, makes no sound.
function pauseGame(byPlayer = true) {
  if (!apply(pause)) return;
  stopMusic();
  hush();
  if (byPlayer) sound("pause");
  showSheet("paused");
}

// The Play button of the panels a visit starts with.
function play() {
  resumeGame();
}

// "How to play" has been closed once: it will not show by itself again.
function markSeen() {
  if (seen) return;
  seen = true;
  persist();
}

// Steering does nothing while a panel is open, or after a fault; the key then stays with the browser.
function steer(fn, ...args) {
  if (sheetName || broken) return false;
  apply(fn, ...args);
  return true;
}

// The pause button, P and Escape: pause, resume, or one step back out of a help.
function pauseKey() {
  if (broken) return false;
  if (!sheetName) pauseGame();
  else if (sheetName === "paused") resumeGame();
  else if (sheetFrom) showSheet(sheetFrom);
  else if (sheetName === "how") play();
  else return false;
  return true;
}

// ---------- Light and dark ----------

const systemDark = window.matchMedia("(prefers-color-scheme: dark)");
const isDark = () => dark ?? systemDark.matches;

// The player's choice sets a class on the root that wins over the system's setting.
function showSide() {
  root.classList.toggle("dark", dark === true);
  root.classList.toggle("light", dark === false);
  redrawAll();
}

function setDark(value) {
  dark = value;
  showSide();
  persist();
}

// ---------- The look: colours and sizes come from the variables of style.css ----------

let look = null;

function readLook() {
  const css = getComputedStyle(root);
  const colour = (name) => css.getPropertyValue(name).trim();
  const size = (name) => parseFloat(css.getPropertyValue(name)) || 0;
  // A size of the volume bars in whole pixels of the buttons, at least `least` of them.
  const pixels = (name, least) => {
    const n = Math.round(size(name) / size("--px"));
    return Number.isFinite(n) && n >= least ? n : least;
  };
  look = {
    page: colour("--page"),
    screen: colour("--screen"),
    well: colour("--well"),
    grid: colour("--grid"),
    frame: colour("--frame"),
    text: colour("--text"),
    key: colour("--key"),
    edge: colour("--edge"),
    icon: colour("--icon"),
    tones: { 1: colour("--tone-1"), 2: colour("--tone-2"), 3: colour("--tone-3") },
    far: { 1: colour("--far-1"), 2: colour("--far-2"), 3: colour("--far-3") },
    line: colour("--line"),
    title: {
      line: colour("--title-line"), top: colour("--title-top"), bottom: colour("--title-bottom"),
      glint: colour("--title-glint"), shade: colour("--title-shade"),
    },
    inner: size("--inner"),
    partGap: size("--part-gap"),
    labelGap: size("--label-gap"),
    header: size("--header"),
    pause: size("--pause"),
    titleHigh: size("--title-high"),
    titleSmall: size("--title-high-small"),
    px: size("--px"),
    pxLarge: size("--px-large"),
    keysLarge: size("--keys-large"),
    dot: size("--dot"),
    lift: size("--lift"),
    barBlock: pixels("--bar-block", 3),  // a block of a volume bar, in pixels of the buttons
    barGap: pixels("--bar-gap", 1),      // and the gap between two of its blocks
  };
  // The browser's own bars take the page colour of the side in use.
  for (const meta of document.querySelectorAll('meta[name="theme-color"]')) meta.content = look.page;
  // In the Android app the room behind the phone's own bars takes the same colour, also with the switch Dark.
  try {
    window.SlatefallTouch?.ground?.(look.page);
  } catch {
    // The bars keep the colour of the phone's own side.
  }
  // How long things take to move, in ms; all 0 with "reduce motion" on.
  motion = { glide: size("--glide"), fade: size("--fade"), fall: size("--fall"), burst: size("--burst"), rise: size("--rise"), trail: size("--trail"), press: size("--press"), level: size("--level-up"), over: size("--over"), title: size("--title"), rain: size("--rain") };
  // The one button a panel wants pressed first wears the colours the other way round.
  look.primary = { key: look.icon, edge: look.edge, icon: look.key };
}

// ---------- The measures of the screen, in device pixels ----------

let geo = null;

// Lays a canvas on whole device pixels inside the box of the element that holds it: the box is cut
// to the device-pixel grid, and the backing store is that cut box, one to one. Nothing is resampled,
// so pixel art stays sharp at any devicePixelRatio. Answers the canvas's place in CSS pixels too.
function fitCanvas(canvas, box, ratio) {
  const snap = 0.001;  // forgives the last digits of a measured box
  const hair = 0.004;  // keeps a rounded-off size from ever shrinking the picture, which would smooth it
  const left = Math.ceil(box.left * ratio - snap);
  const top = Math.ceil(box.top * ratio - snap);
  const w = Math.max(1, Math.floor(box.right * ratio + snap) - left);
  const h = Math.max(1, Math.floor(box.bottom * ratio + snap) - top);
  if (canvas.width !== w) canvas.width = w;
  if (canvas.height !== h) canvas.height = h;
  canvas.style.left = `${(left + hair) / ratio - box.left}px`;
  canvas.style.top = `${(top + hair) / ratio - box.top}px`;
  canvas.style.width = `${(w + hair) / ratio}px`;
  canvas.style.height = `${(h + hair) / ratio}px`;
  const ctx = canvas.getContext("2d");
  ctx.imageSmoothingEnabled = false;
  return { ctx, w, h, left: left / ratio, top: top / ratio };
}

// The tile of each colour number, drawn once at the given size of an art pixel.
function makeTiles(a) {
  return [0, 1, 2, 3, 4].map((slot) => {
    const tile = document.createElement("canvas");
    tile.width = tile.height = ART * a;
    drawTile(tile.getContext("2d"), 0, 0, a, slot, look.tones);
    return tile;
  });
}

function measure() {
  const ratio = window.devicePixelRatio || 1;
  const box = panel.getBoundingClientRect();
  const area = wellArea.getBoundingClientRect();
  if (box.width < 1 || box.height < 1) return;
  const px = (v) => Math.round(v * ratio);
  const fit = fitCanvas(screen, box, ratio);

  // The square: room for 8 x 14 squares and the frame, an eighth of a square on each side,
  // rounded down so that an eighth of a square is a whole number of device pixels.
  const raw = Math.min(area.width / (WIDTH + 2 / ART), area.height / (HEIGHT + 2 / ART));
  const a = Math.max(1, Math.floor((raw * ratio + 0.001) / ART));
  const cell = ART * a;
  const areaX = px(area.left - fit.left);
  const areaY = px(area.top - fit.top);
  const small = Math.max(1, px(look.dot));
  // The tiles of the next piece are never drawn larger than their size in CSS pixels,
  // so two rows of them always fit under the label.
  const tiny = Math.max(1, Math.floor(look.dot * ratio + 0.001));

  geo = {
    ratio, px,
    ctx: fit.ctx,
    w: fit.w,
    h: fit.h,
    u: Math.max(1, px(look.px)),   // a pixel of the numbers and the button pictures
    dot: small,                    // a dot of the small labels
    tiny,                          // an art pixel of the next piece
    a, cell,
    wellX: areaX + Math.round((px(area.width) - WIDTH * cell) / 2),
    wellY: areaY + Math.round((px(area.height) - HEIGHT * cell) / 2),
    tiles: makeTiles(a),
    smallTiles: makeTiles(tiny),
  };
  dirty = true;
}

// ---------- Drawing the game screen ----------

function drawHeader() {
  const { ctx, px, u, dot, tiny, w, smallTiles } = geo;
  const top = px(look.inner);
  const partGap = px(look.partGap);
  const valueY = top + SIGN_HEIGHT * dot + px(look.labelGap);

  // On the right, beside the pause button: the next piece under its label.
  const square = ART * tiny;
  const column = Math.max(textWidth(T.next, dot), 4 * square);
  const nextX = w - px(look.inner) - px(look.pause) - partGap - column;
  drawText(ctx, T.next, nextX + Math.round((column - textWidth(T.next, dot)) / 2), top, dot, look.text);
  const squares = cells(game.next, 0);
  const minX = Math.min(...squares.map(([x]) => x));
  const minY = Math.min(...squares.map(([, y]) => y));
  const cols = Math.max(...squares.map(([x]) => x)) - minX + 1;
  const rows = Math.max(...squares.map(([, y]) => y)) - minY + 1;
  const pieceX = nextX + Math.round((column - cols * square) / 2);
  const pieceY = valueY + Math.round(((2 - rows) * square) / 2);
  for (const [x, y] of squares) {
    ctx.drawImage(smallTiles[slotOf(game.next)], pieceX + (x - minX) * square, pieceY + (y - minY) * square);
  }

  // Beside it: the level, a small label over its number. It keeps its place whatever the score.
  const level = String(game.level);
  const levelX = nextX - partGap - Math.max(textWidth(T.level, dot), textWidth(level, u));
  drawText(ctx, T.level, levelX, top, dot, look.text);
  if (performance.now() - levelUp < motion.level) {
    // A new level: for a moment its number stands on a plate, the colours the other way round.
    ctx.fillStyle = look.text;
    ctx.fillRect(levelX - u, valueY - u, textWidth(level, u) + 2 * u, (SIGN_HEIGHT + 2) * u);
    drawText(ctx, level, levelX, valueY, u, look.screen);
  } else {
    drawText(ctx, level, levelX, valueY, u, look.text);
  }

  // On the left: the score. A very long score is written smaller, so that it stays clear of the level.
  const left = px(look.inner);
  const score = thousands(game.score);
  const scoreDot = textWidth(score, u) <= levelX - partGap - left ? u : dot;
  drawText(ctx, T.score, left, top, dot, look.text);
  drawText(ctx, score, left, valueY, scoreDot, look.text);
}

// The order in which the art pixels of a fading row go, so that it thins out evenly.
const DISSOLVE = [[0, 8, 2, 10], [12, 4, 14, 6], [3, 11, 1, 9], [15, 7, 13, 5]];

function drawWell(now) {
  const { ctx, a, cell, wellX, tiles } = geo;
  const wide = WIDTH * cell;
  const high = HEIGHT * cell;
  // Under a drop at once the whole well gives half an art pixel and comes back.
  const sway = (from) => Math.max(0, Math.sin((Math.PI * (now - from)) / motion.press));
  const wellY = geo.wellY + (now - thud < motion.press ? Math.round((a / 2) * sway(thud)) : 0);

  // The frame, one art pixel wide, and the well inside it.
  ctx.fillStyle = look.frame;
  ctx.fillRect(wellX - a, wellY - a, wide + 2 * a, high + 2 * a);
  ctx.fillStyle = look.well;
  ctx.fillRect(wellX, wellY, wide, high);

  // The grid: one art pixel in the lower right corner of every square but those of the last
  // column and row, so a tile covers its own square's dot and never part of another.
  ctx.fillStyle = look.grid;
  for (let y = 0; y < HEIGHT - 1; y++) {
    for (let x = 0; x < WIDTH - 1; x++) ctx.fillRect(wellX + x * cell + (ART - 1) * a, wellY + y * cell + (ART - 1) * a, a, a);
  }

  // Nothing is drawn outside the well, also not by a piece that gives its press on the floor.
  ctx.save();
  ctx.beginPath();
  ctx.rect(wellX, wellY, wide, high);
  ctx.clip();

  // The trail of a drop at once: a strip over each column the piece fell through, every other line of it
  // left out, that draws together towards the piece.
  if (trail) {
    const t = Math.min(1, Math.max(0, (now - trail.start) / motion.trail));
    ctx.fillStyle = look.grid;
    for (const { x, from, to } of trail.columns) {
      for (let j = Math.round((from + (to - from) * t) * ART); j < to * ART; j += 2) {
        ctx.fillRect(wellX + x * cell + a, wellY + j * a, cell - 2 * a, a);
      }
    }
  }

  // The settled blocks. While full rows fade, the well is shown as it was with them; then the rows
  // above them fall, faster and faster, to where they are.
  const well = fading ? fading.well : game.well;
  const fallen = coming ? Math.min(1, Math.max(0, (now - coming.start) / motion.fall)) ** 2 : 1;
  const above = (y) => (coming ? Math.round(coming.by[y] * cell * (1 - fallen)) : 0);
  // A piece that has just settled gives a short press: one art pixel down and back.
  const dip = pressing ? Math.round(a * sway(pressing.start)) : 0;
  const pressed = (x, y) => dip > 0 && pressing.squares.some(([px, py]) => px === x && py === y);
  for (let y = 0; y < HEIGHT; y++) {
    for (let x = 0; x < WIDTH; x++) {
      const kind = well[y][x];
      if (kind) ctx.drawImage(tiles[slotOf(kind)], wellX + x * cell, wellY + y * cell - above(y) + (pressed(x, y) ? dip : 0));
    }
  }

  // The full rows thin out, art pixel by art pixel, until they are gone.
  if (fading) {
    const gone = ((now - fading.start) / motion.fade) * 16;
    ctx.fillStyle = look.well;
    for (const y of fading.rows) {
      for (let j = 0; j < ART; j++) {
        for (let i = 0; i < WIDTH * ART; i++) {
          if (DISSOLVE[j % 4][i % 4] < gone) ctx.fillRect(wellX + i * a, wellY + y * cell + j * a, a, a);
        }
      }
    }
  }

  // The points of full rows rise from where the rows were, on a plate, the colours the other way round, as a
  // new level stands in the header: behind the falling piece and its shadow, which count for more.
  if (points) {
    const { u } = geo;
    const t = Math.max(0, (now - points.start) / motion.rise);
    const plateW = textWidth(points.text, u) + 6 * u;
    const plateH = (SIGN_HEIGHT + 4) * u;
    const top = points.row * cell - Math.round(1.5 * cell * (1 - (1 - t) ** 3));
    const plateX = wellX + Math.round((wide - plateW) / 2);
    const plateY = wellY + Math.max(a, top);
    pixelRect(ctx, plateX, plateY, plateW, plateH, u, look.text);
    drawText(ctx, points.text, plateX + 3 * u, plateY + 2 * u, u, look.screen);
  }

  const { piece } = game;
  if (piece) {
    // The landing shadow: one outline round the squares where the piece will land,
    // one art pixel wide and closed at inside corners. It waits while rows are still fading.
    if (!fading) {
      const land = landing(game);
      const shadow = cells(land.kind, land.rot).map(([x, y]) => [land.x + x, land.y + y]);
      const has = (x, y) => shadow.some(([sx, sy]) => sx === x && sy === y);
      ctx.fillStyle = look.line;
      for (const [x, y] of shadow) {
        const sx = wellX + x * cell;
        const sy = wellY + y * cell;
        if (!has(x, y - 1)) ctx.fillRect(sx, sy, cell, a);
        if (!has(x, y + 1)) ctx.fillRect(sx, sy + cell - a, cell, a);
        if (!has(x - 1, y)) ctx.fillRect(sx, sy, a, cell);
        if (!has(x + 1, y)) ctx.fillRect(sx + cell - a, sy, a, cell);
        for (const [dx, dy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
          if (has(x + dx, y) && has(x, y + dy) && !has(x + dx, y + dy)) {
            ctx.fillRect(dx < 0 ? sx : sx + cell - a, dy < 0 ? sy : sy + cell - a, a, a);
          }
        }
      }
    }

    // The falling piece, on its way during a glide, always on whole device pixels.
    const shown = shownPiece(now);
    const pieceX = wellX + Math.round(shown.x * cell);
    const pieceY = wellY + Math.round(shown.y * cell);
    for (const [x, y] of cells(piece.kind, piece.rot)) {
      ctx.drawImage(tiles[slotOf(piece.kind)], pieceX + x * cell, pieceY + y * cell);
    }
  }

  // The chips of full rows, one art pixel each, thrown up and falling.
  if (chips) {
    const since = Math.max(0, now - chips.start);
    const s = since / 1000;
    for (const { x, y, vx, vy, tone, life } of chips.bits) {
      if (since > life * motion.burst) continue;
      ctx.fillStyle = look.tones[tone];
      ctx.fillRect(wellX + Math.round((x + vx * s) * a), wellY + Math.round((y + vy * s + (GRAVITY * s * s) / 2) * a), a, a);
    }
  }
  ctx.restore();
}

function draw(now) {
  if (!geo) return;
  const { ctx, w, h, u } = geo;
  ctx.clearRect(0, 0, w, h);
  // The panel: the screen colour, its corners cut in two pixel steps.
  pixelRect(ctx, 0, 0, w, h, u, look.screen);
  drawHeader();
  drawWell(now);
}

// ---------- Painting the buttons, the lettering and the ground of the panels ----------

// Every element that holds a canvas of its own is listed here with the function that paints it.
const painted = new Map();
const pressed = new Set();

function paint(host) {
  const painter = painted.get(host);
  const canvas = host.querySelector(":scope > canvas");
  const box = host.getBoundingClientRect();
  if (!geo || !painter || !canvas || box.width < 1 || box.height < 1) return;
  const { ctx, w, h } = fitCanvas(canvas, box, geo.ratio);
  ctx.clearRect(0, 0, w, h);
  painter(ctx, w, h);
}

function paintAll() {
  for (const host of [...painted.keys()]) {
    if (host.isConnected) paint(host);
    else painted.delete(host);
  }
}

function redrawAll() {
  readLook();
  measure();
  fitTitle();
  paintAll();
}

function setPressed(button, down) {
  if (down) pressed.add(button);
  else pressed.delete(button);
  paint(button);
}

// The buttons of the game screen: the pause button and the five steering buttons.
for (const button of gameButtons) {
  painted.set(button, (ctx, w, h) => {
    // A tall button, as a phone's screen allows, has a larger picture.
    const large = h >= geo.px(look.keysLarge) ? Math.max(geo.u, geo.px(look.pxLarge)) : geo.u;
    drawKey(ctx, w, h, geo.u, geo.px(look.lift), look, button.dataset.icon, pressed.has(button), large);
  });
}

// The ground of a panel is the screen's own: the screen colour, corners cut in two pixel steps.
painted.set(sheet, (ctx, w, h) => pixelRect(ctx, 0, 0, w, h, geo.u, look.screen));

// ---------- The panels ----------

let sheetName = null;  // the panel that is open: "start", "paused", "over", "how" or "home"
let sheetFrom = null;  // the panel a help was opened from, to go back to

function el(tag, className = "", text = "") {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

// Gives an element a canvas of its own and the function that paints it.
function withCanvas(node, painter) {
  const canvas = el("canvas", "pixels");
  canvas.setAttribute("aria-hidden", "true");
  node.prepend(canvas);
  painted.set(node, painter);
  return node;
}

// A line of pixel lettering, centred. The words are there for screen readers too.
function pixelLine(text, { small = false, kind = "", tag = "p" } = {}) {
  const node = el(tag, `pixel-line${small ? " small" : ""}${kind ? ` ${kind}` : ""}`);
  node.append(el("span", "sr-only", text));
  return withCanvas(node, (ctx, w, h) => {
    // Lettering too wide for its line is written smaller: a large line in the small lettering, and a
    // small line still too wide, in a narrow window at a high scale, a dot smaller until it fits.
    const dot = fittingDot(!small && textWidth(text, geo.u) <= w ? geo.u : geo.dot, [text], w);
    drawText(ctx, text, Math.round((w - textWidth(text, dot)) / 2), Math.round((h - SIGN_HEIGHT * dot) / 2), dot, look.text);
  });
}

// The largest dot, from `dot` down to one device pixel, at which every one of the lines fits `w`.
function fittingDot(dot, lines, w) {
  let fits = dot;
  while (fits > 1 && lines.some((text) => textWidth(text, fits) > w)) fits--;
  return fits;
}

// A button of a panel. `value`, when given, is shown on the right, as for a switch.
function menuKey(label, onPress, { primary = false, value } = {}) {
  const button = el("button", `key wide${primary ? " primary" : ""}`);
  button.type = "button";
  button.setAttribute("aria-label", label);
  const shown = { label, value, primary };
  withCanvas(button, (ctx, w, h) => {
    const picture = { label: shown.label, value: shown.value, dot: geo.dot };
    drawKey(ctx, w, h, geo.u, geo.px(look.lift), shown.primary ? look.primary : look, picture, pressed.has(button));
  });
  // The press that brings the keyboard back after the pause on blur presses nothing (above). Whether a
  // press of a pointer is that press is known when it goes down, before the focus it brings: the click
  // that ends it follows it however long it is held, as on a volume bar. A click with no pointer's press
  // just before it (Enter, the space bar, a screen reader) is asked when it comes.
  let began = null;      // whether the last press of a pointer on this button began as the click back
  let ended = -Infinity; // when that press ended
  button.addEventListener("click", () => {
    const ofPress = began !== null && performance.now() - ended < CLICK_AFTER;
    if (!(ofPress ? began : clickedBack())) onPress();
  });
  button.addEventListener("pointerdown", () => {
    began = clickedBack();
    setPressed(button, true);
  });
  for (const type of ["pointerup", "pointercancel", "pointerleave"]) {
    button.addEventListener(type, () => {
      setPressed(button, false);
      if (began !== null) ended = performance.now();
    });
  }
  // New words are told to screen readers too; `primary` puts on or takes off the colours of the button to press.
  const set = (changes) => {
    Object.assign(shown, changes);
    button.setAttribute("aria-label", shown.label);
    button.classList.toggle("primary", shown.primary);
    paint(button);
  };
  return { button, set };
}

// A switch: a button that shows On or Off and says so to screen readers. Once turned, the menu shows
// it as it is now, so a later word from another page that turns it back builds the menu again.
function switchKey(label, isOn, toggle) {
  const key = menuKey(label, () => {
    toggle();
    key.button.setAttribute("aria-checked", String(isOn()));
    key.set({ value: isOn() ? T.on : T.off });
    if (sheetName) shownMenu = menuShows(sheetName);
  }, { value: isOn() ? T.on : T.off });
  key.button.setAttribute("role", "switch");
  key.button.setAttribute("aria-checked", String(isOn()));
  return key;
}

const sentence = (text, className = "words") => el("p", className, text);

// ---------- The volume bars ----------

// Both menus hold two volume bars, Music and Sounds, where the switches of version 0.1 stood (design
// sections 6, 7 and 10). A bar is a row drawn on its canvas like a switch: its word on the left, and
// on the right ten blocks, as many of them filled as its level (pixel.js lays them out and draws them).
// - The mouse: a press on the blocks sets the level under it at once, and dragging moves it, also off
//   the row: the bar holds the pointer until its button comes up.
// - A finger or a pen: a tap on the blocks sets the level where the finger went down, as it lifts; a
//   finger that moves sideways sets it from then on, wherever it goes, until it lifts; one that moves up
//   or down scrolls the panel and changes nothing (the row keeps touch-action: pan-y). A finger that
//   moves less than SLOP px either way taps.
// - The word: a press on it, a click as on a switch, turns the bar Off, and the next brings back the
//   level it had. So do Enter and the space bar on a bar that has the focus, and a click with no press of
//   a pointer, as a screen reader gives one.
// - The keys: Left and Right step one block, held also with the browser's own repeat; Home sets Off,
//   End 10. Up, Down and Tab stay with the panel's ring.
// Each change is kept (persist) and heard as task 24 made it (hearVolume). A press that brings a bar to
// 0 keeps the level the bar had before that press, for its word to bring back; a key's step is a press
// of its own.
const SLOP = 10;          // px a finger may move on a bar and still tap, as on the playing field (design section 7)
const CLICK_AFTER = 400;  // ms after the end of a press on a bar during which a click is that press's own, as on the pause button
// The keys of a bar that are a go-ahead for sound (design section 10). input.js hears a key only after
// the bar has, so the bar gives the go-ahead itself before its change is heard.
const WAKES = ["ArrowLeft", "ArrowRight", " ", "Enter"];
let held = null;   // the press on a bar's blocks that goes on: { row, id, finger, x, y, way, back, owed, lifted }
let later = null;  // the panel to build again once that press ends, when something it shows changed meanwhile
const barRows = new Map();  // each volume bar of the open panel -> the function that shows it as it is now

// A bar is set to `level`, a whole number from 0 to 10: from 1 up its volume is on at that level; at 0
// it is Off, and `back` is the level its word brings back. Answers whether anything changed.
function setBar(kind, level, back) {
  const kept = level > 0 ? level : back;
  if (level === shownLevel(kind) && kept === levels[kind]) return false;
  if (kind === "music") music = level > 0;
  else sounds = level > 0;
  levels = { ...levels, [kind]: kept };
  tellVolume(kind);
  persist();
  return true;
}

// A bar's word: Off, or back on at the level it had (its last above 0, or the level a bar starts at,
// 6, if it never had one), as the switch did.
function pressWord(kind) {
  if (kind === "music") music = !music;
  else sounds = !sounds;
  tellVolume(kind);
  persist();
}

// The press on a bar's blocks ends: the panel is built again now if something it shows changed meanwhile.
function letGo() {
  held = null;
  if (later === null) return;
  const name = later;
  later = null;
  refreshSheet(name, true);
}

// The layout of a volume bar on a canvas w device pixels wide: its blocks as style.css sizes them, in
// whole pixels of the buttons, clear of the longer of the two words (pixel.js).
const barOn = (w) => barLayout(w, geo.u, Math.max(textWidth(T.music, geo.dot), textWidth(T.sounds, geo.dot)), look.barBlock, look.barGap);

// Where a point of the screen lies on a bar's canvas, in its device pixels, as fitCanvas lays the
// canvas inside the row; and the bar's layout on that canvas.
function pointOn(row, clientX) {
  const box = row.getBoundingClientRect();
  const canvas = row.querySelector(":scope > canvas");
  return { x: clientX * geo.ratio - Math.ceil(box.left * geo.ratio - 0.001), bar: barOn(canvas.width) };
}

// A volume bar, "music" or "sounds". For screen readers it is a slider named Music or Sounds, from 0 to
// 10, with its level told as "Off" or "7 of 10".
function volumeBar(kind) {
  const label = kind === "music" ? T.music : T.sounds;
  const row = el("div", "key wide bar");
  row.setAttribute("role", "slider");
  row.setAttribute("tabindex", "0");
  row.setAttribute("aria-label", label);
  row.setAttribute("aria-valuemin", "0");
  row.setAttribute("aria-valuemax", "10");
  let down = false;       // a press on the word is held: the face lies down, as a switch's does
  let began = null;       // where the last press of a pointer on the row began: "word", "bar", or "back" for the click back
  let ended = -Infinity;  // when that press ended
  // What the bar shows, to the eye and to a screen reader, as it is now.
  const show = () => {
    const level = shownLevel(kind);
    row.setAttribute("aria-valuenow", String(level));
    row.setAttribute("aria-valuetext", level === 0 ? T.off : T.volumeLevel(level));
    paint(row);
  };
  barRows.set(row, show);
  withCanvas(row, (ctx, w, h) => {
    drawKey(ctx, w, h, geo.u, geo.px(look.lift), look, { label, dot: geo.dot, level: shownLevel(kind), bar: barOn(w) }, down);
  });
  show();
  // A change made here: shown at once, and the panel's record of what it shows kept up to date, so that
  // a later word from another page that brings back what the panel was built with still builds it
  // again. Then it is heard, unless a finger moves the bar before its go-ahead for sound, which it gives
  // as it lifts: then the bar is heard at the lift.
  const changed = (press = null) => {
    show();
    if (sheetName) shownMenu = menuShows(sheetName);
    if (press && press.finger && !press.lifted && soundState() !== "running") press.owed = true;
    else hearVolume(kind);
  };
  const word = () => {
    pressWord(kind);
    changed();
  };
  const slide = (press, clientX) => {
    const { x, bar } = pointOn(row, clientX);
    if (setBar(kind, levelAt(bar, x), press.back)) changed(press);
  };
  const ownPress = (event) => (held && held.row === row && event.pointerId === held.id ? held : null);

  row.addEventListener("pointerdown", (event) => {
    // A press whose release never came, as when the mouse is let go outside the game's frame (some
    // browsers do not tell the frame), is over once the same pointer goes down again. Should that build
    // the panel again, this row has gone with it, and the next press is the new panel's.
    if (held && held.id === event.pointerId) letGo();
    if (broken || !geo || event.button !== 0 || held || !row.isConnected) return;
    const { x, bar } = pointOn(row, event.clientX);
    // The press that brings the keyboard back after the pause on blur presses nothing (clickedBack).
    began = clickedBack() ? "back" : partAt(bar, x);
    if (began === "word") {
      down = true;
      paint(row);
    }
    if (began !== "bar") return;
    held = { row, id: event.pointerId, finger: event.pointerType !== "mouse", x: event.clientX, y: event.clientY, way: null, back: levels[kind], owed: false, lifted: false };
    if (held.finger) return;
    // A pointer made by a script cannot be captured; the bar then follows the mouse over the row only.
    try {
      row.setPointerCapture(event.pointerId);
    } catch {
      // Nothing more: the press goes on all the same.
    }
    slide(held, event.clientX);
  });
  row.addEventListener("pointermove", (event) => {
    const press = ownPress(event);
    if (!press) return;
    if (press.finger && press.way === null) {
      const dx = event.clientX - press.x;
      const dy = event.clientY - press.y;
      if (Math.max(Math.abs(dx), Math.abs(dy)) < SLOP) return;
      press.way = Math.abs(dx) > Math.abs(dy) ? "sideways" : "upright";
    }
    if (press.way !== "upright") slide(press, event.clientX);
  });
  // A press ends: lifted (pointerup), or taken away (pointercancel, as when the panel scrolls, or the
  // capture lost). A finger that has not moved taps as it lifts.
  const end = (event, lifted) => {
    if (began !== null) ended = performance.now();
    if (down) {
      down = false;
      paint(row);
    }
    const press = ownPress(event);
    if (!press) return;
    press.lifted = true;
    if (lifted && press.finger && press.way === null) slide(press, press.x);
    else if (lifted && press.owed) hearVolume(kind);
    letGo();
  };
  row.addEventListener("pointerup", (event) => end(event, true));
  row.addEventListener("pointercancel", (event) => end(event, false));
  row.addEventListener("lostpointercapture", (event) => end(event, false));
  row.addEventListener("pointerleave", () => {
    if (!down) return;
    down = false;
    paint(row);
  });
  // A click that ends a press of a pointer on the row is that press's: on the word it is a press on the
  // word, on the blocks or as the click back it is nothing more. A click with no press of a pointer, as
  // a screen reader gives one, is a press on the word.
  row.addEventListener("click", () => {
    if (broken) return;
    const ofPress = began !== null && (held?.row === row || performance.now() - ended < CLICK_AFTER);
    if (ofPress ? began !== "word" : clickedBack()) return;
    word();
  });
  row.addEventListener("keydown", (event) => {
    if (broken || event.ctrlKey || event.altKey || event.metaKey) return;
    const { key } = event;
    const level = shownLevel(kind);
    let to = null;
    if (key === "ArrowLeft") to = Math.max(0, level - 1);
    else if (key === "ArrowRight") to = Math.min(10, level + 1);
    else if (key === "Home") to = 0;
    else if (key === "End") to = 10;
    else if (key !== "Enter" && key !== " ") return;
    // The bar takes these keys from the browser: the space bar, Home and End never scroll the panel.
    event.preventDefault();
    if (clickedBack()) return;
    if (WAKES.includes(key)) unlock();
    if (to !== null) {
      if (setBar(kind, to, levels[kind])) changed();
    } else if (!event.repeat) {
      // Held down, Enter and the space bar turn the bar once.
      word();
    }
  });
  return row;
}

// The volume bars and the switches of the menus (design section 6): in both, the bars Music and Sounds
// and the switch Dark, and right after it on a PC the switch Mouse controls, which counts at once, and
// turned Off the pointer shows again at once. On a phone that can vibrate, Paused has the switch
// Vibration there, which is felt as it is turned On; the menu a visit starts with leaves it out, so
// that its title keeps its room on a low screen.
function controls(menu) {
  const keys = [volumeBar("music"), volumeBar("sounds"), switchKey(T.dark, isDark, () => setDark(!isDark())).button];
  if (menu === "paused" && canBuzz()) {
    keys.push(switchKey(T.vibration, () => vibration, () => {
      vibration = !vibration;
      buzz("drop");
      persist();
    }).button);
  }
  if (onPC()) {
    keys.push(switchKey(T.mouseControls, () => mouse, () => {
      mouse = !mouse;
      showPointer();
      persist();
    }).button);
  }
  return keys;
}

// The page runs inside another site's frame, as on itch.io. A page that cannot even read which window is
// on top counts as framed: it then leaves out what only a page of its own can offer.
function inFrame() {
  try {
    return window.top !== window;
  } catch {
    return true;
  }
}

// Where the game runs as a download file (design section 11), known by the address each one serves it
// from: "android", the Android app (https, appassets.androidplatform.net); "iphone", the iPhone app (its
// own scheme, slatefall:); "pc", the files for Windows,
// Mac and Linux (http, 127.0.0.1 or localhost, port 58174); null, a browser, also for a page that cannot
// read its own address (design section 9, since version 0.2.1).
function appPlace() {
  try {
    const { protocol, hostname, port } = window.location;
    if (protocol === "https:" && hostname === "appassets.androidplatform.net" && !port) return "android";
    if (protocol === "slatefall:") return "iphone";
    if (protocol === "http:" && (hostname === "127.0.0.1" || hostname === "localhost") && port === "58174") return "pc";
  } catch {
    // no address to read: a browser's page
  }
  return null;
}

// In the Android app "Add to home screen" asks the app, which answers this request itself and shows
// Android's own window for putting the icon on the home screen (design section 11.2). "asked": Android
// has shown it, and the menu stays. Any other answer, none, or a failed request: the help with its one
// line for the app. A second press while the request is on its way asks nothing more.
const HOME_SCREEN_REQUEST = "app/home-screen";
let askingHome = false;
function askHomeScreen(from) {
  if (askingHome) return;
  askingHome = true;
  let asked;
  try {
    asked = window.fetch(HOME_SCREEN_REQUEST, { cache: "no-store" }).then((reply) => (reply.ok ? reply.text() : ""));
  } catch {
    asked = Promise.resolve("");
  }
  asked
    .catch(() => "")
    .then((answer) => {
      askingHome = false;
      if (String(answer).trim() !== "asked" && (sheetName === "start" || sheetName === "paused")) showSheet("home", from);
    });
}

// The two helps, as both menus offer them. A game that already runs from the home screen needs no help
// with it, and inside another site's frame the help would put that site's page on the home screen, not
// the game, and the game's offline worker does not install there (design section 9). In the Android
// app the button asks the app itself; the iPhone app stands on the home screen already, and the files
// for a PC have none: both leave it out.
function helps(from) {
  const keys = [menuKey(T.howToPlay, () => showSheet("how", from)).button];
  const place = appPlace();
  const standalone = window.matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
  if (place === "android") keys.push(menuKey(T.homeScreen, () => askHomeScreen(from)).button);
  else if (!place && !standalone && !inFrame()) keys.push(menuKey(T.homeScreen, () => showSheet("home", from)).button);
  return keys;
}

// The foot of both menus: the version over the copyright line, two lines of small lettering in one
// element with no room between them (design section 6). A screen reader is told both.
function footLines() {
  const lines = [`${T.versionLabel} ${T.version}`, T.copyright];
  const node = el("p", "pixel-line small foot");
  for (const line of lines) node.append(el("span", "sr-only", line));
  return withCanvas(node, (ctx, w, h) => {
    // Both lines at one size: a dot smaller where the copyright line would not fit (a window 360 px
    // wide at 125%: 393 device pixels for 390).
    const dot = fittingDot(geo.dot, lines, w);
    const half = h / 2;
    lines.forEach((text, i) => {
      drawText(ctx, text, Math.round((w - textWidth(text, dot)) / 2), Math.round(i * half + (half - SIGN_HEIGHT * dot) / 2), dot, look.text);
    });
  });
}

// The title: the game's name, large, on the panel a visit starts with (design section 6).
// Its last line falls into place when the panel opens: sign after sign, each landing with the
// small press of a piece that settles. With "reduce motion" on it simply stands there.
let titleHost = null;       // the title that is on the screen, if any
let titleStart = -Infinity; // when it showed
let titleSub = 0;           // one small pixel of it in device pixels, as its panel allows (fitTitle)
let steady = false;         // the open menu is being built again as it is: its title stays where it stands

// Behind the title a couple of the game's own pieces fall, square by square, in quieter tones: they
// say what the game is about, and the name stays easy to read. With "reduce motion" on they stand still.
const RAIN = 4;       // how many pieces fall at a time
const RAIN_TOP = -4;  // the row a piece starts from, above the canvas
const RAIN_ROOM = 6;  // how many squares of open ground the rain gets above the title, where the screen has the room
let rain = null;      // { cols, rows, pieces: [{ kind, rot, third, x, y }] }, in squares of the rain
let rainAt = 0;       // when the pieces last fell a square

const pick = (n) => Math.floor(Math.random() * n);

// A new piece for the rain: any of the ten, turned any way, somewhere in its own third of the width.
function rainPiece(cols, third, y) {
  const kind = 1 + pick(10);
  const rot = pick(4);
  const wide = Math.max(...cells(kind, rot).map(([x]) => x)) + 1;
  const from = Math.floor((third * cols) / RAIN);
  const room = Math.max(1, Math.floor(cols / RAIN) - wide + 1);
  return { kind, rot, third, x: Math.min(cols - wide, from + pick(room)), y };
}

// The rain on a canvas of w x h, where one art pixel is `a` device pixels. The pieces keep an even
// distance from top to bottom, each in its own part of the width, so that one of them is always in view.
function drawRain(ctx, w, h, a) {
  const square = ART * a;
  const cols = Math.max(RAIN * 2, Math.floor(w / square));
  const rows = Math.ceil(h / square);
  if (!rain || rain.cols !== cols || rain.rows !== rows) {
    // Which part of the width comes first is left to chance, so that the pieces do not come down like a stair.
    const order = Array.from({ length: RAIN }, (_, i) => i).sort(() => Math.random() - 0.5);
    const round = rows + 1 - RAIN_TOP;
    rain = { cols, rows, pieces: order.map((third, i) => rainPiece(cols, third, RAIN_TOP + Math.round((i * round) / RAIN))) };
  }
  const left = Math.floor((w - cols * square) / 2);
  for (const piece of rain.pieces) {
    for (const [x, y] of cells(piece.kind, piece.rot)) {
      const top = (piece.y + y) * square;
      if (top + square > 0 && top < h) drawTile(ctx, left + (piece.x + x) * square, top, a, slotOf(piece.kind), look.far);
    }
  }
}

// Every piece of the rain falls one square; one that has left at the bottom comes again at the top.
function stepRain() {
  if (!rain) return;
  rain.pieces = rain.pieces.map((piece) => (piece.y >= rain.rows ? rainPiece(rain.cols, piece.third, RAIN_TOP) : { ...piece, y: piece.y + 1 }));
}

// How far above its place sign i of the n signs of the last line stands right now, in device
// pixels; null while it has not appeared yet. One small pixel of the title is `sub` device pixels.
// A sign falls two dots, which are four small pixels.
function titleLift(i, n, sub) {
  if (!(motion.title > 0)) return 0;
  // The signs start one after another; each falls for 1.45 and presses for 0.9 of the time between two starts.
  const step = motion.title / (n - 1 + 2.35);
  const since = performance.now() - titleStart - i * step;
  if (since < 0) return null;
  const fall = 1.45 * step;
  const press = 0.9 * step;
  if (since < fall) return Math.round(4 * sub * (1 - (since / fall) ** 2));
  if (since < fall + press) return -Math.round(sub * Math.sin((Math.PI * (since - fall)) / press));
  return 0;
}

// small: the title stays at its smaller size, as above "How to play"; otherwise it may grow to its full size.
function titleArt(small = false) {
  const node = el("h2", `title-art${small ? " small" : ""}`);
  node.append(el("span", "sr-only", T.name));
  titleHost = node;
  if (!steady) {
    titleStart = performance.now();
    rain = null;
    rainAt = titleStart;
  }
  return withCanvas(node, (ctx, w, h) => {
    // A square of the rain is as wide as a stroke of the title's letters: four of its small pixels.
    const sub = titleSub || titleScale(w, h, T.nameLines);
    drawRain(ctx, w, h, Math.max(1, Math.floor(sub / 2)));
    drawTitle(ctx, w, h, T.nameLines, look.title, titleLift, true, sub);
  });
}

// The title takes the room its panel leaves it: as large as whole device pixels allow, up to its
// full size. On a low screen it shrinks, so that the buttons under it need no scrolling.
// Its box is made exactly as high as the title is drawn, so no room is lost.
function fitTitle() {
  if (!titleHost || !titleHost.isConnected || !geo) return;
  const [across, rows] = titleSize(T.nameLines);
  const most = titleHost.classList.contains("small") ? look.titleSmall : look.titleHigh;
  const style = getComputedStyle(sheetBody);
  const box = titleHost.getBoundingClientRect();
  const others = titleHost.parentElement.getBoundingClientRect().height - box.height;
  const room = sheetBody.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom) - others;
  // One small pixel of the title, in device pixels: what its height may be and its column's width allow.
  const small = Math.max(1, Math.min(
    Math.floor((Math.min(most, room) * geo.ratio + 0.001) / rows),
    Math.floor((box.width * geo.ratio + 0.001) / across),
  ));
  // Where the screen has room left, the box is a few squares of the rain higher than the title,
  // which stands at its foot: the pieces are seen falling on the open ground above the name
  // before they pass behind its letters.
  titleSub = small;
  const square = ART * Math.max(1, Math.floor(small / 2));
  const spare = Math.max(0, Math.min(Math.floor((room * geo.ratio - small * rows) / square), RAIN_ROOM));
  titleHost.style.height = `${(small * rows + spare * square) / geo.ratio}px`;
}

// The best score, in both menus, once there is one.
const bestLine = () => (best > 0 ? [pixelLine(`${T.best} ${thousands(best)}`, { small: true })] : []);

// When nothing can be kept, both menus say so in one plain line (finding A07).
const unkeptLine = () => (lost ? [sentence(T.unkept, "words spaced")] : []);

const SHEETS = {
  // What a visit starts with once "How to play" has been seen.
  start(column) {
    column.append(
      titleArt(),
      ...bestLine(),
      menuKey(T.play, play, { primary: true }).button,
      ...controls("start"),
      ...helps("start"),
      ...unkeptLine(),
      footLines(),
    );
    return T.name;
  },

  paused(column) {
    // New game asks once more when there is a game to lose, and takes the answer only from an
    // unhurried press: a double tap or a held key never loses the game.
    const worth = game.score > 0 || game.well.some((row) => row.some((v) => v !== 0));
    const sure = patience(SURE_REST);
    let armed = false;
    const fresh = menuKey(T.newGame, () => {
      if (worth && !armed) {
        armed = true;
        sure.start();
        fresh.set({ label: T.sure });
        setTimeout(() => {
          armed = false;
          fresh.set({ label: T.newGame });
        }, 3000);
        return;
      }
      if (!worth || sure.press()) startGame();
    });
    column.append(
      pixelLine(T.paused, { kind: "title", tag: "h2" }),
      ...bestLine(),
      menuKey(T.resume, resumeGame, { primary: true }).button,
      fresh.button,
      ...controls("paused"),
      ...helps("paused"),
      ...unkeptLine(),
      footLines(),
    );
    return T.paused;
  },

  over(column) {
    column.append(
      pixelLine(T.gameOver, { kind: "title", tag: "h2" }),
      pixelLine(`${T.score} ${thousands(game.score)}`),
      pixelLine(`${T.best} ${thousands(best)}`),
    );
    if (newBest) column.append(pixelLine(T.newBest, { small: true }));
    // How far the game came: its level and its rows.
    column.append(pixelLine(`${T.level} ${game.level}   ${T.rows} ${thousands(game.rows)}`, { small: true }));
    // New game rests for a moment after the end of a game. It wears the colours of the button to
    // press only once it answers, and a press that comes too soon puts that moment off.
    let timer = 0;
    const again = menuKey(T.newGame, () => {
      if (overWait.press()) startGame();
      else ready();
    });
    const ready = (first = false) => {
      clearTimeout(timer);
      const left = overWait.left();
      again.set({ primary: left === 0 });
      if (left > 0 && (first === true || again.button.isConnected)) timer = setTimeout(ready, left + 5);
    };
    again.button.classList.add("spaced");
    column.append(again.button);
    ready(true);
    return T.gameOver;
  },

  // Four short lines, each with a small picture, and one under them: for fingers on a touch screen;
  // on a PC for the controls that are on, the keys of version 0.1 or, with the switch Mouse controls
  // On, the mouse and the letters (design section 9). The pictures stay as they are.
  how(column) {
    const touch = coarse.matches;
    const [lines, also] = touch ? [T.how.touch, T.how.touchAlso] : mouseControls() ? [T.how.mouse, T.how.mouseAlso] : [T.how.keys, T.how.keysAlso];
    const pictures = [["left", "right"], ["turn"], ["down", "drop"], null];
    // At the first start of a visit the game's name stands above it, a little smaller.
    if (!sheetFrom) column.append(titleArt(true));
    column.append(pixelLine(T.howToPlay, { kind: "title", tag: "h2" }));
    lines.forEach((text, i) => {
      const row = el("div", "how-row");
      const picture = withCanvas(el("div", "how-picture"), (ctx, w, h) => {
        const icons = pictures[i];
        if (icons) {
          // The pictures stand side by side, three dots apart, in the middle.
          const widths = icons.map((name) => ICONS[name][0].length * geo.dot);
          const gap = 3 * geo.dot;
          let x = Math.round((w - widths.reduce((sum, v) => sum + v, 0) - gap * (icons.length - 1)) / 2);
          icons.forEach((name, n) => {
            drawIcon(ctx, name, x + widths[n] / 2, h / 2, geo.dot, look.text);
            x += widths[n] + gap;
          });
        } else {
          // A full row: four tiles side by side.
          const size = ART * geo.tiny;
          const x0 = Math.round((w - 4 * size) / 2);
          const y0 = Math.round((h - size) / 2);
          for (let n = 0; n < 4; n++) ctx.drawImage(geo.smallTiles[n], x0 + n * size, y0);
        }
      });
      row.append(picture, sentence(text));
      column.append(row);
    });
    column.append(sentence(also, "words spaced"));
    const close = sheetFrom ? menuKey(T.back, () => showSheet(sheetFrom), { primary: true }) : menuKey(T.play, play, { primary: true });
    // From a menu it also leads to the privacy text, which both stores want inside an app.
    const more = sheetFrom ? [menuKey(T.privacy.title, () => showSheet("privacy", sheetFrom)).button] : [];
    const foot = [...more, close.button];
    foot[0].classList.add("spaced");
    column.append(...foot);
    return T.howToPlay;
  },

  // What the game keeps and what it sends: the words of privacy.html, the page the stores link to.
  privacy(column) {
    column.append(pixelLine(T.privacy.title, { kind: "title", tag: "h2" }));
    for (const line of T.privacy.lines) column.append(sentence(line, "words spaced"));
    const back = menuKey(T.back, () => showSheet(sheetFrom || "paused"), { primary: true }).button;
    back.classList.add("spaced");
    column.append(back);
    return T.privacy.title;
  },

  // Three short how-tos (design section 9). On a PC its own comes first, then the phones' in their order
  // of version 0.1; on a phone the one that fits the phone first, the other phone's, then the PC's.
  // In the Android app, when Android could not show its own window: one line instead (since 0.2.1).
  home(column) {
    if (appPlace() === "android") {
      column.append(pixelLine(T.homeScreen, { kind: "title", tag: "h2" }), sentence(T.home.app));
    } else {
      const apple = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
      const phones = apple ? [T.home.iphone, T.home.android] : [T.home.android, T.home.iphone];
      const order = onPC() ? [T.home.pc, ...phones] : [...phones, T.home.pc];
      column.append(pixelLine(T.homeScreen, { kind: "title", tag: "h2" }), sentence(T.home.intro));
      for (const how of order) {
        const block = el("p", "words spaced");
        block.append(el("strong", "", `${how.title}: `), how.text);
        column.append(block);
      }
    }
    const back = menuKey(T.back, () => showSheet(sheetFrom || "paused"), { primary: true }).button;
    back.classList.add("spaced");
    column.append(back);
    return T.homeScreen;
  },
};

function showSheet(name, from = null) {
  if (sheetName === "how" && name !== "how") markSeen();
  sheetName = name;
  sheetFrom = from;
  titleHost = null;
  // A press on a bar of the panel that goes away goes with it.
  held = null;
  later = null;
  barRows.clear();
  // A Paused panel built again stays the one the pause on blur opened; another panel is not.
  if (name !== "paused") selfPaused = false;
  showPointer();
  const column = el("div", "sheet-column");
  sheet.setAttribute("aria-label", SHEETS[name](column));
  sheetBody.replaceChildren(column);
  sheetBody.scrollTop = 0;
  sheet.hidden = false;
  shownMenu = menuShows(name);
  fitTitle();
  paintAll();
  // The keyboard starts on the button the panel wants pressed first.
  (column.querySelector(".key.primary") || column.querySelector(".key"))?.focus({ preventScroll: true });
}

function hideSheet() {
  if (sheetName === "how") markSeen();
  sheetName = null;
  sheetFrom = null;
  selfPaused = false;
  held = null;
  later = null;
  barRows.clear();
  sheet.hidden = true;
  sheetBody.replaceChildren();
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
}

// What a menu shows, in short: its name, the best score, the levels its two volume bars show, the
// switches and whether Mouse controls is among them, the line on keeping, and whether New game asks
// first. How to play shows the controls that are on: those of a finger, or on a PC those of the switch;
// it holds no bar. The help for the home screen shows its how-tos in the order of a PC or of a phone.
const menuShows = (name) => JSON.stringify(name === "how"
  ? [name, onPC(), mouseControls()]
  : name === "home"
  ? [name, onPC()]
  : name === "privacy"
  ? [name]
  : [name, best, shownLevel("music"), shownLevel("sounds"), isDark(), onPC(), mouseControls(), canBuzz() && vibration, lost, game.score > 0 || game.well.some((row) => row.some((v) => v !== 0))]);
let shownMenu = "";  // what the open panel showed when it was built

// Builds the open menu or How to play again, as `name`, with what is known now, but only when that has
// changed, or when `force` says so: a press on a button that a rebuild would have changed nothing on is
// never lost. The focus stays on the button or the bar it was on, a title that is already on the screen
// stays where it stands, and How to play still goes back to where it was opened from. While a bar's
// blocks are held, the panel is built again only once the press ends, so that the press goes on; the
// bars show their levels as they are meanwhile.
function refreshSheet(name, force = false) {
  if (!force && name === sheetName && menuShows(name) === shownMenu) return;
  if (held) {
    later = name;
    for (const show of barRows.values()) show();
    return;
  }
  const focused = sheet.contains(document.activeElement) ? document.activeElement.getAttribute("aria-label") : null;
  steady = name === sheetName;
  try {
    showSheet(name, steady ? sheetFrom : null);
  } finally {
    steady = false;
  }
  if (focused) [...sheet.querySelectorAll(".key")].find((key) => key.getAttribute("aria-label") === focused)?.focus({ preventScroll: true });
}

// ---------- Another open page of the game ----------

// The page holds the game that is kept now, paused, or a new game when none is kept. Answers whether
// a game is kept.
function takeGame() {
  const back = broughtBack(load(storage).game);
  game = back ?? pause(newGame(newSeed()));
  stand();
  falling++;
  dirty = true;
  return back !== null;
}

// Another page of the game has kept something: the browser says so with a storage event (finding
// A06). The side, the two volumes (On or Off, and their levels, which the bars show), the switch Mouse
// controls, the best score and "How to play" seen are taken over as they are kept now, so that this
// page never writes its older choices over newer ones. A switch turned on by a page of version 0.1, which knows no
// levels, comes back at the level that is kept, never at full; a level that is missing or broken
// there stays as this page has it, and so does the switch Mouse controls. A level taken over plays
// nothing: only a volume bar moved here is heard. Mouse controls turned Off there shows the pointer
// here again at once, and How to play, open here, shows the lines of the switch as it now stands. A
// page that has not played takes over the game in progress too, and its menu shows that game, paused:
// its Play goes on with it instead of putting an older game in its place. So does a page whose game is
// over once another page keeps one in progress: its New game then asks first, as over any game to lose.
function takeOver() {
  if (broken) return;
  const there = load(storage);
  const heard = loadVolume(storage, levels);
  const switched = loadControls(storage, { mouse });
  vibration = loadVibration(storage, { on: vibration }).on;
  if (switched.mouse !== mouse) {
    mouse = switched.mouse;
    restPointer();
  }
  best = Math.max(best, there.best);
  seen = seen || there.seen;
  if (there.music !== music || heard.music !== levels.music) {
    music = there.music;
    levels = { ...levels, music: heard.music };
    tellVolume("music");
  }
  if (there.sounds !== sounds || heard.sounds !== levels.sounds) {
    sounds = there.sounds;
    levels = { ...levels, sounds: heard.sounds };
    tellVolume("sounds");
  }
  if (there.dark !== dark) {
    dark = there.dark;
    showSide();
  }
  if (!mine) {
    const menu = takeGame() ? "paused" : "start";
    tellStatus();
    if (sheetFrom === "start" || sheetFrom === "paused") sheetFrom = menu;
    if (sheetName === "start" || sheetName === "paused") refreshSheet(menu);
  } else if (game.status === "over" && broughtBack(there.game)) {
    // The game that is kept is now this page's to show, not its own to write: it has not played it.
    clearTimeout(overTimer);
    mine = false;
    takeGame();
    tellStatus();
    showSheet("paused");
  } else if (sheetName === "paused") {
    refreshSheet("paused");
  }
  // How to play shows the controls that are on: it is built again when the switch has changed.
  if (sheetName === "how") refreshSheet("how");
}

// The line round the button that has the focus shows only while the keys are in use: a key marks
// the root, and a finger or the mouse takes the mark away (style.css draws the line).
window.addEventListener("keydown", () => {
  if (!root.hasAttribute("data-keys")) root.setAttribute("data-keys", "");
}, true);
window.addEventListener("pointerdown", () => root.removeAttribute("data-keys"), true);

// In a panel, Tab and the up and down arrows go round its buttons and its volume bars, in their order
// on the panel. A held Enter is one press, as a held space bar is: the browser would press the focused
// button again at each of its repeats, and a repeat could answer "Sure? Press again" by itself or turn
// a switch over and over (light and dark flashing at the keyboard's pace).
sheet.addEventListener("keydown", (event) => {
  if (event.key === "Enter" && event.repeat) {
    event.preventDefault();
    return;
  }
  const keys = [...sheet.querySelectorAll(".key")];
  if (keys.length === 0) return;
  const at = keys.indexOf(document.activeElement);
  let to = -1;
  if (event.key === "Tab") to = event.shiftKey ? (at <= 0 ? keys.length - 1 : at - 1) : (at + 1) % keys.length;
  else if (event.key === "ArrowDown") to = (at + 1) % keys.length;
  else if (event.key === "ArrowUp") to = at <= 0 ? keys.length - 1 : at - 1;
  if (to < 0) return;
  event.preventDefault();
  keys[to].focus();
});

// ---------- The safety net ----------

// A fault in the game's own code never leaves a frozen picture with the tune going on, nor an empty
// page (finding A08). The game stops where it is, everything falls silent, and one plain line says
// so over the page, in the phone's own typeface: the drawing may be what failed. What was kept is
// left alone, so a reload brings back the game as it was last saved, paused. The fault itself goes
// to the console only, never to the screen.
function fault(error) {
  if (broken) return;
  broken = true;
  console.error(error);
  try {
    if (game.status === "playing") game = pause(game);
  } catch {
    // The game stays as it was: nothing plays it any more.
  }
  stopMusic();
  rest();  // every effect falls silent too, and out of sight the sound engine rests
  showPointer();
  const line = el("p", "fault", T.fault);
  line.setAttribute("role", "alert");
  document.body.append(line);
  // Nothing under the line takes a press or the focus any more.
  document.querySelector("main")?.setAttribute("inert", "");
}

// A redraw that the browser asks for (a new size, sharpness or side) has the same safety net.
const guarded = (fn) => (...args) => {
  if (broken) return undefined;
  try {
    return fn(...args);
  } catch (error) {
    fault(error);
    return undefined;
  }
};

// ---------- The loop ----------

let last = 0;
const FRAME_GAP = 1000;  // ms between two frames after which the game counts as having been out of sight

function frame(now) {
  if (broken) return;
  try {
    // No frame for more than a second: the page was not being drawn, though nobody said so (a host
    // can hide a page without telling it). The game pauses, as it does when it leaves the screen.
    if (last && now - last > FRAME_GAP && game.status === "playing") pauseGame(false);
    // A long gap between two frames counts as a short one: the piece never jumps rows.
    const passed = last ? Math.min(now - last, 100) : 0;
    last = now;
    // The tune plays at the pace of the level (design section 10), and only while frames come.
    setLevel(game.level);
    alive();
    if (game.status === "playing") {
      beat += passed;
      const length = interval(game.level);
      if (beat >= length) {
        beat -= length;
        apply(tick);
      }
    }
    // The title's last line falls into place: its canvas is drawn again until every sign has landed.
    if (titleHost && titleHost.isConnected) {
      const falling = motion.rain > 0 && now - rainAt >= motion.rain;
      if (falling) {
        rainAt = now;
        stepRain();
      }
      if (falling || now - titleStart <= motion.title + 40) paint(titleHost);
    }
    // While something moves, every frame is drawn.
    if (moving(now)) dirty = true;
    if (dirty) {
      dirty = false;
      draw(now);
    }
  } catch (error) {
    // A fault while the game is played or drawn: the safety net, and no more frames.
    fault(error);
    return;
  }
  requestAnimationFrame(frame);
}

// ---------- Start ----------

// A fault while starting, as in a browser too old for the game, shows the plain line of the safety
// net instead of an empty page.
try {
  byId("name").textContent = T.name;
  screen.setAttribute("aria-label", T.field);
  byId("keys").setAttribute("aria-label", T.steering);
  for (const button of gameButtons) button.setAttribute("aria-label", T.buttons[button.dataset.act]);

  startInput({
    actions: {
      left: () => steer(move, -1),
      right: () => steer(move, 1),
      down: () => steer(softDrop),
      turn: () => steer(rotate),
      drop: () => steer(hardDrop),
      pause: pauseKey,
    },
    // The five steering buttons and the pause button.
    buttons: gameButtons.map((element) => ({ element, act: element.dataset.act })),
    press: setPressed,
    // A finger on the panel below the header steers too.
    strokes: {
      element: panel, top: () => wellArea.getBoundingClientRect().top - 1, open: () => !sheetName, piece: () => falling,
      move: (dx) => !sheetName && apply(move, dx),
    },
    squareSize: () => (geo ? geo.cell / geo.ratio : 32),
    unlock,
    playing,
    anyPress,
    mouseControls,
  });

  // The game pauses by itself when the page goes out of sight, and the sound rests. A volume bar held
  // then is let go: its pointer may come up where the page no longer hears it.
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) return;
    if (held) letGo();
    pauseGame(false);
    rest();
  });

  // It pauses by itself too when its window loses the keyboard while it stays on the screen: on a
  // PC, a click on another window, after which the keys no longer reach the game (finding A03). The
  // press that brings the keyboard back then presses nothing on the Paused panel (clickedBack).
  // A volume bar heard in a menu falls silent too, and one held is let go.
  window.addEventListener("blur", (event) => {
    if (event.target !== window) return;
    away = true;
    if (held) letGo();
    stopSamples();
    if (!playing()) return;
    pauseGame(false);
    selfPaused = sheetName === "paused";
  });
  window.addEventListener("focus", (event) => {
    if (event.target !== window) return;
    away = false;
    focusedAt = performance.now();
  });

  // Whatever closes the page, the game as it stands is kept. A page that has changed nothing writes
  // nothing: it would only undo what another page of the game has saved.
  window.addEventListener("pagehide", () => {
    if (unsaved) persist();
  });

  // A page brought back by the browser's back or forward button was kept frozen meanwhile, and no
  // notice of what another page kept reached it there: it takes that over as it comes back, so that its
  // next save does not put its old levels or its old switch back (the second review of task 27).
  window.addEventListener("pageshow", (event) => {
    if (event.persisted) takeOver();
  });

  // Another page of the game has kept something (finding A06), in any of the four entries.
  window.addEventListener("storage", (event) => {
    if (event.storageArea === storage && (event.key === KEY || event.key === VOLUME || event.key === CONTROLS || event.key === VIBRATION) && event.newValue !== null) takeOver();
  });

  // Draw again when the screen changes size, sharpness or side.
  new ResizeObserver(guarded(redrawAll)).observe(panel);
  new ResizeObserver(guarded(redrawAll)).observe(wellArea);
  systemDark.addEventListener("change", guarded(redrawAll));
  // "Reduce motion" may be switched while the game is open: by the system, or by the mark on the root.
  window.matchMedia("(prefers-reduced-motion: reduce)").addEventListener("change", guarded(readLook));
  new MutationObserver(guarded(readLook)).observe(root, { attributes: true, attributeFilter: ["data-motion"] });
  (function watchRatio() {
    window.matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`).addEventListener("change", guarded(() => {
      redrawAll();
      watchRatio();
    }), { once: true });
  })();
  // A PC whose touch screen comes and goes, as a 2-in-1 whose keyboard is taken off or put back, can
  // change (pointer: coarse) while the game is open. An open menu is then built again, with the switch
  // Mouse controls or without it and with the focus kept, How to play with the lines for the screen as
  // it is now, the help for the home screen with its how-tos in the screen's order, and the pointer
  // shows. Nothing is written: what is kept stays as it is.
  coarse.addEventListener("change", guarded(() => {
    restPointer();
    if (sheetName === "start" || sheetName === "paused" || sheetName === "how" || sheetName === "home") refreshSheet(sheetName);
  }));

  // What was kept comes back: the side, the switches at their levels, and the game, which waits paused.
  tellVolume("music");
  tellVolume("sounds");
  showSide();
  tellStatus();
  // A visit starts with the game that was in progress, or with "How to play" until it has been
  // closed once, and with the menu after that.
  showSheet(restored ? "paused" : seen ? "start" : "how");
  requestAnimationFrame(frame);
} catch (error) {
  fault(error);
}

// Playing without internet: a worker keeps every file of the game (sw.js). Where a page may not have
// one, as in a frame of another site that is closed off, even asking for it fails: the game plays all
// the same, only not without internet. That is no fault of the game's own code.
try {
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
} catch {
  // No worker: nothing else changes.
}

// For the checks: a look at the game from the preview's script tool, through import("./app.js").
export const check = {
  state: () => game,
  set: (state) => { game = state; beat = 0; dirty = true; mine = true; unsaved = true; falling++; tellStatus(); },
  sheet: () => sheetName,
  best: () => best,
  measures: () => geo && { ratio: geo.ratio, a: geo.a, cell: geo.cell, wellX: geo.wellX, wellY: geo.wellY, w: geo.w, h: geo.h },
  // What is moving on the screen right now, and where the falling piece is drawn.
  motion: () => {
    const now = performance.now();
    const shown = game.piece ? shownPiece(now) : null;
    return {
      times: { ...motion },
      glide: Boolean(glide), fading: fading ? fading.rows.slice() : null, pressing: Boolean(pressing),
      coming: coming ? coming.by.slice() : null, chips: chips ? chips.bits.length : 0, points: points?.text ?? null, trail: Boolean(trail), thud: now - thud < motion.press,
      levelUp: now - levelUp < motion.level,
      shown: shown && { x: shown.x, y: shown.y },
    };
  },
};
