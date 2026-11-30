// Buttons, fingers, keys and the mouse, turned into calls (design v1.5, section 7).
// Nothing is imported: app.js hands over the functions to call. Nothing else reads them.
// On a PC the switch Mouse controls chooses what the keys and the mouse do: Off, which it is at first,
// the keys of version 0.1, and the mouse steers through the buttons on the screen only; On, S, D, F,
// J, K, L, E and I as well, and a press of the mouse turns the piece.

// ---------- The numbers of section 7 ----------

const REPEAT_DELAY = 170;    // ms a held left or right button or key waits before it repeats
const REPEAT_EVERY = 50;     // ms between two repeats of a held button or key
const DIRECTION_AFTER = 12;  // px of travel that decide the direction of a stroke
const TAP_TIME = 250;        // ms: a finger that lifts within this time ...
const TAP_REACH = 10;        // px: ... and within this reach of where it went down is a tap
const FLICK_SPEED = 1.2;     // px per ms: lifting faster than this while going down ...
const FLICK_SQUARES = 2;     // ... after at least this many squares of travel drops the piece at once
const SPEED_WINDOW = 100;    // ms before the finger lifts over which its speed is taken
const CLICK_AFTER = 400;     // ms after a press ends within which a click still belongs to that press

// Which key does what, in one table: for each action, the keys (`key`, a letter in lower case) and the
// places on the keyboard (`code`) that do it whatever the switch, and the letters, by their place,
// that do it only while the switch Mouse controls is On. Those letters, S, D, F, J, K, L, E and I, go
// by their place, which carries the same letters on QWERTY, AZERTY and QWERTZ, and so they also work
// on Dvorak, Colemak and other layouts, where How to play's letters are printed elsewhere. X and P go
// by their place or by their letter, so that they also work on a Cyrillic or Greek layout. The arrows,
// the space bar and Escape go by their key.
const KEYS = {
  left: { keys: ["ArrowLeft"], letters: ["KeyS", "KeyJ"] },
  right: { keys: ["ArrowRight"], letters: ["KeyF", "KeyL"] },
  down: { keys: ["ArrowDown"], letters: ["KeyD", "KeyK"] },
  turn: { keys: ["ArrowUp", "x"], places: ["KeyX"], letters: ["KeyE", "KeyI"] },
  drop: { keys: [" ", "Spacebar"] },
  pause: { keys: ["p", "Escape"], places: ["KeyP"] },
};
const lookUp = (part) => new Map(Object.entries(KEYS).flatMap(([name, row]) => (row[part] ?? []).map((one) => [one, name])));
const BY_KEY = lookUp("keys");
const BY_PLACE = lookUp("places");
const BY_LETTER = lookUp("letters");

// A key's name as the table writes it: a letter in lower case, any other key as the browser names it.
const keyName = (event) => (typeof event.key === "string" && event.key.length === 1 ? event.key.toLowerCase() : event.key);

// Whether a key is one of the letters of Mouse controls, with the switch On (`mouse`).
const isLetter = (event, mouse) => mouse && BY_LETTER.has(event.code);

// What a key does: found by its place first, and only when its place does nothing, by its key, so
// that one press never does two things. With the switch On the places of the letters are looked up
// too; with it Off they are not looked up at all, as in version 0.1.3. On the French BÉPO layout the
// key in E's place types P: with the switch On it turns, and with it Off it pauses.
function actionOf(event, mouse) {
  if (isLetter(event, mouse)) return BY_LETTER.get(event.code);
  return BY_PLACE.get(event.code) ?? BY_KEY.get(keyName(event)) ?? null;
}

// How a held button or key repeats: [ms before the first repeat, ms between repeats]. The others act once per press.
const REPEATS = {
  left: [REPEAT_DELAY, REPEAT_EVERY],
  right: [REPEAT_DELAY, REPEAT_EVERY],
  down: [REPEAT_EVERY, REPEAT_EVERY],
};

// actions: { left, right, down, turn, drop, pause }, each a function. A key whose action answers
//   false was not wanted, and the browser keeps it.
// buttons: a list of { element, act } for the buttons on the screen.
// press(element, down): shows a button pressed or let go.
// strokes: { element, top(), open(), piece() }: the element whose touches are strokes, from the client y
//   of top() downwards; whether strokes are taken right now (not while a panel lies on the game); and a
//   number that changes with every new piece, so that a stroke steers only the piece it began on.
// squareSize(): the size of a square of the well in CSS pixels, as it is now.
// unlock(): wakes the sound; called on every event that browsers count as the player's go-ahead for it.
// playing(): whether a game is being played with no panel open. Only then do held keys repeat, and,
//   with the switch Mouse controls On, does the mouse turn the piece, and do the wheel and the
//   browser's menu stay away from the page.
// anyPress(): told of every press of the mouse anywhere on the page and of every press of a game key,
//   before it acts (app.js counts them while New game rests after a game ends).
// mouseControls(): whether the switch Mouse controls is On; Off where the switch is not shown. It is
//   asked at every key, every press and every repeat, so that a change counts at once.
export function startInput({ actions, buttons = [], press = () => {}, strokes = null, squareSize = () => 32, unlock = () => {}, playing = () => true, anyPress = () => {}, mouseControls = () => false }) {
  // ---------- The go-ahead for sound (design section 10) ----------

  // A press of the mouse counts; a finger or a pen counts when it lifts, not when it goes down.
  window.addEventListener("pointerdown", (event) => {
    if (event.pointerType === "mouse") unlock();
  }, true);
  window.addEventListener("pointerup", (event) => {
    if (event.pointerType !== "mouse") unlock();
  }, true);
  // A click of the player's own counts too: a screen reader presses a button with a click and no pointer.
  window.addEventListener("click", (event) => {
    if (event.isTrusted) unlock();
  }, true);

  // ---------- Keys held down, repeated on the game's own clock ----------

  // Every game key that is down, from its keydown to its keyup, found by its place (or by its name, for a
  // key that comes without a place): what it does, whether the game took its press from the browser, and
  // whether it is one of the letters of Mouse controls.
  const keysDown = new Map();
  const idOf = (event) => event.code || keyName(event);

  // A held action repeats while any of its keys is held. While left and right are both held, only the one
  // pressed last repeats; down repeats beside a held direction.
  const holding = { left: new Set(), right: new Set(), down: new Set() };
  const timers = { left: 0, right: 0, down: 0 };
  const OTHER = { left: "right", right: "left" };
  let lead = null;  // "left" or "right": the direction pressed last, which repeats while both are held

  // The action acts again after `wait` ms, then every REPEAT_EVERY ms, as long as a game is played and
  // one of its keys still counts: a letter of Mouse controls stops once the switch is Off, which
  // another open page can do while a game is played.
  function repeatAfter(name, wait) {
    clearTimeout(timers[name]);
    const again = () => {
      if (!playing()) {
        stopRepeats();
        return;
      }
      if (!mouseControls()) letLettersGo();
      if (holding[name].size === 0) return;
      actions[name]();
      timers[name] = setTimeout(again, REPEATS[name][1]);
    };
    timers[name] = setTimeout(again, wait);
  }

  // A key that has just acted holds its action.
  function hold(name, id) {
    holding[name].add(id);
    if (OTHER[name]) {
      // The direction pressed last repeats; the other one waits while this one is held.
      lead = name;
      clearTimeout(timers[OTHER[name]]);
    }
    repeatAfter(name, REPEATS[name][0]);
  }

  // A key of a held action is let go. Once none of its keys is held the action stops, and a direction
  // that stops hands the repeat back to the other one, if that is still held: it acts again after
  // REPEAT_DELAY ms.
  function letGo(name, id) {
    const keys = holding[name];
    if (!keys || !keys.delete(id) || keys.size > 0) return;
    clearTimeout(timers[name]);
    if (lead !== name) return;
    lead = null;
    const back = OTHER[name];
    if (holding[back].size > 0) {
      lead = back;
      repeatAfter(back, REPEAT_DELAY);
    }
  }

  // Every repeat stops: a panel has opened, or the game is no longer being played.
  function stopRepeats() {
    for (const name of Object.keys(holding)) {
      holding[name].clear();
      clearTimeout(timers[name]);
    }
    lead = null;
  }

  // The window has lost the keyboard, the page is hidden, Command has come up on a Mac, or the browser's
  // menu has opened: a key let go meanwhile sends no keyup here, so every key is forgotten, and one
  // still held does nothing until it is pressed again.
  function forgetKeys() {
    keysDown.clear();
    stopRepeats();
  }

  // The switch Mouse controls is Off: the letters held are no game keys any more. They are let go as
  // if they had come up, and the browser's repeats of them, and their keyup, stay with the browser.
  function letLettersGo() {
    for (const [id, known] of keysDown) {
      if (!known.letter) continue;
      keysDown.delete(id);
      letGo(known.name, id);
    }
  }

  window.addEventListener("keydown", (event) => {
    // A key pressed with Ctrl, Alt or Meta held is the browser's.
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    // Enter presses the button of a panel that has the focus: a go-ahead too.
    if (event.key === "Enter") unlock();
    // The letters of Mouse controls are game keys only while the switch is On.
    const mouse = mouseControls();
    const name = actionOf(event, mouse);
    if (!name) return;
    // The game's own keys count as a go-ahead, except Escape, which browsers do not count.
    if (event.key !== "Escape") unlock();
    const id = idOf(event);
    const known = keysDown.get(id);
    // The browser's own repeats, and a key that is down already, do nothing: a held key repeats on the
    // game's own clock. They stay where the key's press went, with the game or with the browser.
    if (event.repeat || known) {
      if (known?.taken) event.preventDefault();
      return;
    }
    anyPress();
    const taken = actions[name]() !== false;
    keysDown.set(id, { name, taken, letter: isLetter(event, mouse) });
    // The keys never scroll the page.
    if (taken) event.preventDefault();
    if (!playing()) stopRepeats();
    else if (taken && REPEATS[name]) hold(name, id);
  });

  window.addEventListener("keyup", (event) => {
    // On a Mac a key let go while Command is held sends no keyup. So when Command comes up (Meta, the
    // Windows key on other PCs), whatever the switch, every key is forgotten, as when the window loses
    // the keyboard.
    if (event.key === "Meta") {
      forgetKeys();
      return;
    }
    const id = idOf(event);
    const known = keysDown.get(id);
    if (!known) return;
    keysDown.delete(id);
    letGo(known.name, id);
  });

  // ---------- The buttons: each follows its own finger ----------

  const held = new Map();   // pointer id -> { element, timer }
  const ended = new Map();  // button -> when the last press on it ended

  const isHeld = (element) => [...held.values()].some((hold) => hold.element === element);

  function release(pointerId) {
    const hold = held.get(pointerId);
    if (!hold) return;
    clearTimeout(hold.timer);
    held.delete(pointerId);
    ended.set(hold.element, performance.now());
    if (!isHeld(hold.element)) press(hold.element, false);
  }

  function releaseAll() {
    for (const pointerId of [...held.keys()]) release(pointerId);
  }

  for (const { element, act } of buttons) {
    element.addEventListener("pointerdown", (event) => {
      if (event.pointerType === "mouse" && event.button !== 0) return;
      // No focus, no selection, no long-press menu: the space bar can never press a button.
      event.preventDefault();
      release(event.pointerId);
      // The button acts at once.
      actions[act]();
      // A button that opens a panel, as the pause button does, stops the repeat of a held key as well.
      if (!playing()) stopRepeats();
      const hold = { element, timer: 0 };
      held.set(event.pointerId, hold);
      press(element, true);
      const repeat = REPEATS[act];
      if (repeat) {
        const again = () => {
          actions[act]();
          hold.timer = setTimeout(again, repeat[1]);
        };
        hold.timer = setTimeout(again, repeat[0]);
      }
      // After acting: a pointer made by a script cannot be captured, and that must not stop the press.
      try {
        element.setPointerCapture(event.pointerId);
      } catch {
        // The window's own pointerup and pointercancel below still end the press.
      }
    });

    // A click is ignored: the press has already acted. The one exception is the pause button
    // pressed through a screen reader, which sends a click and no pointer. A click that ends a
    // press, however long the button was held, is never taken for one.
    element.addEventListener("click", (event) => {
      event.preventDefault();
      if (act !== "pause" || isHeld(element)) return;
      if (performance.now() - (ended.get(element) ?? -Infinity) < CLICK_AFTER) return;
      actions.pause();
    });
  }

  // ---------- The mouse ----------

  // Whether a press landed on one of the buttons, which do their own job.
  const onButton = (target) => {
    for (let node = target; node; node = node.parentElement) {
      if (buttons.some(({ element }) => element === node)) return true;
    }
    return false;
  };

  // Every press of the mouse is told, whatever its button and whatever the switch.
  window.addEventListener("pointerdown", (event) => {
    if (event.pointerType === "mouse") anyPress();
  }, true);

  // With the switch Mouse controls On, a press of the main button anywhere on the page but on a button
  // turns the piece, at once, once per press, while a game is played. With Ctrl, Alt or Meta held it
  // turns nothing; the right and the middle button do nothing in the game. With the switch Off a press
  // of the mouse does nothing to the piece, as in version 0.1.3. A finger or a pen keeps its strokes.
  window.addEventListener("pointerdown", (event) => {
    if (event.pointerType !== "mouse" || event.button !== 0 || event.ctrlKey || event.metaKey || event.altKey) return;
    if (!playing() || !mouseControls() || onButton(event.target)) return;
    actions.turn();
  });

  // The wheel does nothing in the game. With the switch On, while a game is played it does not scroll
  // the page around it either, such as itch.io's page around the game's frame; with it Off the wheel is
  // the browser's, as in version 0.1.3.
  window.addEventListener("wheel", (event) => {
    if (playing() && mouseControls()) event.preventDefault();
  }, { passive: false });

  // ---------- Strokes of a finger on the panel ----------

  let stroke = null;

  // A stroke belongs to the piece that was falling when the finger went down. Once that piece has
  // settled, the rest of the stroke does nothing: it never steers or drops the piece that comes next.
  const spent = (one) => Boolean(strokes.piece) && strokes.piece() !== one.piece;

  // The end of a stroke: a tap turns, a quick flick down drops at once.
  function finish(event, lifted) {
    if (!stroke || event.pointerId !== stroke.id) return;
    const done = stroke;
    stroke = null;
    if (!lifted || spent(done)) return;
    const dx = event.clientX - done.x;
    const dy = event.clientY - done.y;
    if (!done.direction) {
      // A short touch that stayed where it went down is a tap: turn.
      if (event.timeStamp - done.time <= TAP_TIME && Math.hypot(dx, dy) <= TAP_REACH) actions.turn();
      return;
    }
    if (done.direction !== "down") return;
    // The speed over the last moments before the finger lifted.
    const since = event.timeStamp - SPEED_WINDOW;
    let from = done.trail[0];
    for (const point of done.trail) {
      if (point[0] > since) break;
      from = point;
    }
    const time = event.timeStamp - from[0];
    const speed = time > 0 ? (event.clientY - from[1]) / time : 0;
    if (dy >= FLICK_SQUARES * Math.max(1, squareSize()) && speed > FLICK_SPEED) actions.drop();
  }

  // A finger that lifts, or a pointer that is cancelled, ends its stroke and stops its button's repeat.
  window.addEventListener("pointerup", (event) => {
    release(event.pointerId);
    finish(event, true);
  });
  window.addEventListener("pointercancel", (event) => {
    release(event.pointerId);
    finish(event, false);
  });
  window.addEventListener("blur", () => {
    releaseAll();
    stroke = null;
    forgetKeys();
  });
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) return;
    releaseAll();
    stroke = null;
    forgetKeys();
  });

  if (strokes) {
    strokes.element.addEventListener("pointerdown", (event) => {
      // A finger or a pen, whatever the switch; the mouse has the buttons, and its press with the switch On.
      if (event.pointerType === "mouse" || stroke || event.clientY < strokes.top() || !strokes.open()) return;
      stroke = {
        id: event.pointerId,
        x: event.clientX,
        y: event.clientY,
        time: event.timeStamp,
        piece: strokes.piece ? strokes.piece() : 0,  // the piece this stroke steers
        direction: null,  // "side", "down" or "up", decided by the first DIRECTION_AFTER px
        steps: 0,         // squares of travel already answered
        trail: [[event.timeStamp, event.clientY]],
      };
      try {
        strokes.element.setPointerCapture(event.pointerId);
      } catch {
        // A pointer made by a script cannot be captured; the stroke still works inside the element.
      }
    });

    strokes.element.addEventListener("pointermove", (event) => {
      if (!stroke || event.pointerId !== stroke.id || spent(stroke)) return;
      const dx = event.clientX - stroke.x;
      const dy = event.clientY - stroke.y;
      stroke.trail.push([event.timeStamp, event.clientY]);
      while (stroke.trail.length > 2 && stroke.trail[1][0] < event.timeStamp - SPEED_WINDOW) stroke.trail.shift();
      if (!stroke.direction) {
        if (Math.hypot(dx, dy) < DIRECTION_AFTER) return;
        stroke.direction = Math.abs(dx) >= Math.abs(dy) ? "side" : dy > 0 ? "down" : "up";
      }
      const square = Math.max(1, squareSize());
      if (stroke.direction === "side") {
        // Every square of travel moves the piece one square in that direction.
        while (dx - stroke.steps * square >= square) {
          actions.right();
          stroke.steps++;
        }
        while (dx - stroke.steps * square <= -square) {
          actions.left();
          stroke.steps--;
        }
      } else if (stroke.direction === "down") {
        // Every square of travel lets the piece fall one square.
        while (dy - stroke.steps * square >= square) {
          actions.down();
          stroke.steps++;
        }
      }
    });
  }

  // Never a long-press menu on a touch screen, nor over a held button, whatever the switch; and with the
  // switch On, no browser menu over the game while it is played, for the mouse too. A menu that does
  // open takes the keyboard, and a key let go while it is open sends its keyup there: every key is
  // forgotten, as when the window loses the keyboard.
  window.addEventListener("contextmenu", (event) => {
    if ((playing() && mouseControls()) || event.pointerType === "touch" || event.pointerType === "pen" || held.size > 0) event.preventDefault();
    else forgetKeys();
  });
}
