// Buttons, fingers, keys and the mouse, turned into calls (design v1.9, section 7).
// Nothing is imported: app.js hands over the functions to call. Nothing else reads them.
// On a PC the switch Mouse controls chooses what the keys and the mouse do: Off, which it is at first,
// the keys of version 0.1, and the mouse steers through the buttons on the screen only; On, S, D, F,
// J, K, L, E and I as well, and a press of the mouse turns the piece.

// ---------- The numbers of section 7 ----------

const REPEAT_DELAY = 150;    // ms a held left or right button or key waits before it repeats
const REPEAT_EVERY = 40;     // ms between two repeats of a held button or key
const DIRECTION_AFTER = 12;  // px of travel that decide the direction of a stroke
const TAP_TIME = 300;        // ms: a finger that lifts within this time ...
const TAP_REACH = 12;        // px: ... and within this reach of where it went down is a tap
const FOLLOW_AFTER = 0.6;    // squares the finger stands ahead of the piece before the piece follows it one square
const BACK_AFTER = 0.8;      // ... and one square back the way it came: a thumb that rolls as it lifts takes no step back
const ROLL_AFTER = 12;       // px a finger travels on the buttons before it can press another one by sliding
const BEND_AFTER = 0.9;      // squares of travel the other way since the last step that give a stroke a new direction ...
const BEND_CLEAR = 1.5;      // ... when they are at least this many times the travel in the old one
const FLICK_SPEED = 1.2;     // px per ms: lifting faster than this while going down ...
const FLICK_SQUARES = 2;     // ... after at least this many squares of travel drops the piece at once
const SPEED_WINDOW = 100;    // ms before the finger lifts over which its speed is taken
const REST = 50;             // ms without a move: the finger rested, and what comes after is a movement of its own
const FRAME = 16;            // ms before the first move after a rest at which that movement began, about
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
// strokes: { element, top(), open(), piece(), move(dx) }: the element whose touches are strokes, from the
//   client y of top() downwards; whether strokes are taken right now (not while a panel lies on the game);
//   a number that changes with every new piece, so that a stroke steers only the piece it began on; and a
//   step sideways that answers whether the piece moved, so that a finger that comes back from a wall is
//   followed at once.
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

  const held = new Map();   // pointer id -> { element, act, timer, leads, x, y }
  const ended = new Map();  // button -> when the last press on it ended

  const isHeld = (element) => [...held.values()].some((hold) => hold.element === element);

  function release(pointerId) {
    const hold = held.get(pointerId);
    if (!hold) return;
    clearTimeout(hold.timer);
    held.delete(pointerId);
    ended.set(hold.element, performance.now());
    if (!isHeld(hold.element)) press(hold.element, false);
    // Another finger that still holds a rival button takes the repeat back, as with the keys.
    const back = hold.leads ? rivals(hold).pop() : null;
    if (back) repeat(back, REPEAT_DELAY);
  }

  // The buttons other fingers hold that steer the same way as this one, or against it: left and right are
  // one piece's, and a button under two fingers is still one button. Only the one pressed last repeats.
  const rivals = (hold) => [...held.values()].filter((other) => other !== hold && REPEATS[other.act] && (other.act === hold.act || other.act === OTHER[hold.act]));

  // The button acts again after `wait` ms, then at its pace, until it is let go or a rival takes over.
  function repeat(hold, wait) {
    for (const other of rivals(hold)) {
      other.leads = false;
      clearTimeout(other.timer);
    }
    hold.leads = true;
    const again = () => {
      actions[hold.act]();
      hold.timer = setTimeout(again, REPEATS[hold.act][1]);
    };
    hold.timer = setTimeout(again, wait);
  }

  function releaseAll() {
    for (const pointerId of [...held.keys()]) release(pointerId);
  }

  // A finger at (x, y) holds a button from now on: the button acts at once, and repeats if its action does.
  function begin(pointerId, element, act, x, y) {
    release(pointerId);
    actions[act]();
    // A button that opens a panel, as the pause button does, stops the repeat of a held key as well.
    if (!playing()) stopRepeats();
    const hold = { element, act, timer: 0, leads: false, x, y };
    held.set(pointerId, hold);
    press(element, true);
    if (REPEATS[act]) repeat(hold, REPEATS[act][0]);
  }

  // The button whose action repeats (left, right or down) that lies under a point of the screen, if any.
  function repeatingAt(x, y) {
    const under = document.elementFromPoint?.(x, y);
    return buttons.find(({ element, act }) => REPEATS[act] && under && (element === under || element.contains(under)));
  }

  for (const { element, act } of buttons) {
    element.addEventListener("pointerdown", (event) => {
      if (event.pointerType === "mouse" && event.button !== 0) return;
      // No focus, no selection, no long-press menu: the space bar can never press a button.
      event.preventDefault();
      begin(event.pointerId, element, act, event.clientX, event.clientY);
      // After acting: a pointer made by a script cannot be captured, and that must not stop the press.
      try {
        element.setPointerCapture(event.pointerId);
      } catch {
        // The window's own pointerup and pointercancel below still end the press.
      }
    });

    // A finger that holds left, right or down and slides onto another of the three holds that one from
    // then on, without lifting: a thumb rolls from left to right. Turn and drop, which act once, are never
    // pressed by sliding, and off the buttons the finger keeps the one it held. It takes ROLL_AFTER px
    // since the press, or since the last change: a thumb on the border of two buttons presses one of them.
    element.addEventListener("pointermove", (event) => {
      if (event.pointerType === "mouse") return;
      const hold = held.get(event.pointerId);
      if (!hold || !REPEATS[hold.act] || !playing()) return;
      if (Math.hypot(event.clientX - hold.x, event.clientY - hold.y) < ROLL_AFTER) return;
      const next = repeatingAt(event.clientX, event.clientY);
      if (next && next.element !== hold.element) begin(event.pointerId, next.element, next.act, event.clientX, event.clientY);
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

  // Each finger on the field has a stroke of its own: two quick taps of two fingers turn twice, and a finger
  // left resting on it is in no other's way.
  const drawn = new Map();  // pointer id -> stroke

  // A stroke belongs to the piece that was falling when the finger went down. Once that piece has
  // settled, the rest of the stroke does nothing: it never steers or drops the piece that comes next.
  const spent = (one) => Boolean(strokes.piece) && strokes.piece() !== one.piece;

  // How the finger went down in the last SPEED_WINDOW ms before it lifted at `time` and `y`: its speed in px
  // per ms, and where that movement began. What lies before the window, or before a rest, does not count.
  function wayDown(trail, time, y) {
    const since = time - SPEED_WINDOW;
    const points = [...trail, [time, y]];
    let i = points.length - 1;
    while (i > 0 && points[i][0] - points[i - 1][0] <= REST && points[i - 1][0] >= since) i--;
    let [from, top] = points[i];
    const before = points[i - 1];
    let rested = -Infinity;
    if (before && from - before[0] > REST) {
      // The finger rested at the point before; its first move came with the next frame.
      from -= FRAME;
      top = rested = before[1];
    } else if (before && from > since) {
      // The point before lies outside the window: where the finger was at its edge.
      top -= ((top - before[1]) * (from - since)) / (from - before[0]);
      from = since;
    }
    return { speed: time > from ? (y - top) / (time - from) : 0, rested };
  }

  // The end of a stroke: a tap turns, a quick flick down drops at once.
  function finish(event, lifted) {
    const done = drawn.get(event.pointerId);
    if (!done) return;
    drawn.delete(event.pointerId);
    if (!lifted || spent(done)) return;
    if (!done.way) {
      const dx = event.clientX - done.x;
      const dy = event.clientY - done.y;
      // A short touch that stayed where it went down is a tap: turn.
      if (event.timeStamp - done.time <= TAP_TIME && Math.hypot(dx, dy) <= TAP_REACH) actions.turn();
      return;
    }
    if (done.way !== "down") return;
    const { speed, rested } = wayDown(done.trail, event.timeStamp, event.clientY);
    const far = event.clientY - Math.max(done.downFrom, rested);
    if (far >= FLICK_SQUARES * Math.max(1, squareSize()) && speed > FLICK_SPEED) actions.drop();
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
    drawn.clear();
    forgetKeys();
  });
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) return;
    releaseAll();
    drawn.clear();
    forgetKeys();
  });

  if (strokes) {
    strokes.element.addEventListener("pointerdown", (event) => {
      // A finger or a pen, whatever the switch; the mouse has the buttons, and its press with the switch On.
      if (event.pointerType === "mouse" || event.clientY < strokes.top() || !strokes.open()) return;
      drawn.set(event.pointerId, {
        x: event.clientX,
        y: event.clientY,
        time: event.timeStamp,
        piece: strokes.piece ? strokes.piece() : 0,  // the piece this stroke steers
        way: null,        // "side", "down" or "up": decided by the first DIRECTION_AFTER px, then by a bend
        fromX: event.clientX,     // where the finger stood when it was level with the piece: the piece
        fromY: event.clientY,     // follows once the finger is FOLLOW_AFTER squares from there
        wall: 0,                  // 1 or -1 while the piece could not go on that way, to the right or left,
        triedX: event.clientX,    // and where the finger was when it last tried
        atX: event.clientX,       // where the finger was at the last step, for a bend
        atY: event.clientY,
        downFrom: event.clientY,  // where the travel down began, for a flick
        last: 0,                  // the way of the last step, 1 or -1: the step back takes BACK_AFTER
        trail: [[event.timeStamp, event.clientY]],
      });
      try {
        strokes.element.setPointerCapture(event.pointerId);
      } catch {
        // A pointer made by a script cannot be captured; the stroke still works inside the element.
      }
    });

    strokes.element.addEventListener("pointermove", (event) => {
      const stroke = drawn.get(event.pointerId);
      if (!stroke || spent(stroke)) return;
      // A page that was busy gets several moves as one event, which carries each of them with its own time.
      const told = event.getCoalescedEvents?.() ?? [];
      for (const one of told.length ? told : [event]) stroke.trail.push([one.timeStamp, one.clientY]);
      while (stroke.trail.length > 2 && stroke.trail[1][0] < event.timeStamp - SPEED_WINDOW) stroke.trail.shift();
      follow(stroke, event.clientX, event.clientY);
    });
  }

  // The piece follows the finger, which is now at (x, y).
  function follow(one, x, y) {
    const square = Math.max(1, squareSize());
    if (!one.way) {
      const dx = x - one.x;
      const dy = y - one.y;
      if (Math.hypot(dx, dy) < DIRECTION_AFTER) return;
      one.way = Math.abs(dx) >= Math.abs(dy) ? "side" : dy > 0 ? "down" : "up";
    } else {
      bend(one, x, y, square);
    }
    const reach = FOLLOW_AFTER * square;
    if (one.way === "side") {
      // The piece follows a square at a time and stays under the finger. Where it cannot move, at a wall
      // or a block, the finger counts from the farthest point it goes on to, so that the way back is
      // answered at once; it tries the wall again every FOLLOW_AFTER squares, as a block may end there.
      if (one.wall && (x - one.fromX) * one.wall > 0) {
        one.fromX = (x - one.triedX) * one.wall < reach ? x : one.triedX;
      }
      for (;;) {
        const dx = x > one.fromX ? 1 : -1;
        if (Math.abs(x - one.fromX) < (dx === -one.last ? BACK_AFTER * square : reach)) break;
        const moved = strokes.move(dx);
        one.wall = moved ? 0 : dx;
        one.last = moved ? dx : 0;
        one.triedX = x;
        one.fromX = moved ? one.fromX + dx * square : x;
        one.atX = x;
        one.atY = y;
      }
    } else if (one.way === "down") {
      while (y - one.fromY >= reach) {
        actions.down();
        one.fromY += square;
        one.atX = x;
        one.atY = y;
      }
    }
  }

  // A stroke that bends goes on in its new direction without the finger lifting: a slide sideways that
  // ends in a flick down, or the other way round. The wobble of a thumb never bends it: it takes
  // BEND_AFTER squares since the last step, clearly the other way.
  function bend(one, x, y, square) {
    // A finger that goes up counts from its highest point: a flick may begin with a swing.
    if (y < one.atY) {
      one.atY = y;
      if (one.way !== "side") one.atX = x;
    }
    const across = Math.abs(x - one.atX);
    const down = y - one.atY;
    if (one.way !== "side" && across >= BEND_AFTER * square && across > BEND_CLEAR * Math.abs(down)) {
      one.way = "side";
      one.fromX = one.atX;
      one.wall = 0;
      one.last = 0;
    } else if (one.way !== "down" && down >= BEND_AFTER * square && down > BEND_CLEAR * across) {
      one.way = "down";
      one.fromY = one.atY;
      one.downFrom = one.atY;
      // A flick's speed is that of the way down alone, from where the finger left the line it slid along.
      let left = one.trail.length - 1;
      while (left > 0 && one.trail[left][1] - one.atY >= 0.15 * square) left--;
      one.trail.splice(0, left);
    }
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
