// Every word on the screen, and the version (design v1.5, sections 2 and 9). Nothing is imported.
// Only two lines of text live elsewhere, because they are needed before any script runs:
// the page's title and the "needs JavaScript" line, both in index.html.
// Short words are drawn in the pixel lettering, which has capitals only; sentences use the phone's own typeface.

export const TEXTS = {
  version: "0.3.0",
  name: "Slatefall",
  // The name as its title shows it, large and in two lines; together they spell the name.
  nameLines: ["Slate", "fall"],

  // The game screen
  score: "Score",
  level: "Level",
  next: "Next",
  best: "Best",
  rows: "Rows",

  // What the buttons are called, for screen readers
  buttons: {
    left: "Left",
    right: "Right",
    down: "Down: fall faster",
    drop: "Drop at once",
    turn: "Turn",
    pause: "Pause",
  },
  steering: "Steering",
  field: "The playing field",

  // The panels
  play: "Play",
  paused: "Paused",
  resume: "Resume",
  newGame: "New game",
  sure: "Sure? Press again",
  gameOver: "Game over",
  newBest: "New best!",
  howToPlay: "How to play",
  homeScreen: "Add to home screen",
  music: "Music",
  sounds: "Sounds",
  dark: "Dark",
  // The switch for the phone's soft vibration, in Paused right after Dark, on a phone that can (design section 6)
  vibration: "Vibration",
  // The switch for the controls of version 0.2 on a PC, in both menus right after Dark (design section 6)
  mouseControls: "Mouse controls",
  on: "On",
  off: "Off",
  // What a screen reader is told of a volume bar's level, from 1 to 10 (design section 10); at 0, "Off".
  volumeLevel: (level) => `${level} of 10`,
  back: "Back",
  versionLabel: "Version",
  // The foot of both menus, under the version: the owner's approved words, as the itch.io page's T11
  // (design section 6). The pixel lettering writes it in capitals.
  copyright: "© 2026 Scroll End Games",

  // One plain line in both menus when nothing can be kept: the browser blocks the storage (as when
  // all cookies are blocked), or the storage is full. A private window keeps the game until it closes.
  unkept: "This browser keeps nothing: your best score ends with this visit.",
  // One plain line over the page when the game's own code fails
  fault: "Something went wrong. Your best score is safe. Please reload.",

  // How to play: four short lines and one under them, for fingers on a touch screen, and on a PC for
  // the controls that are on, by the switch Mouse controls (design section 9).
  how: {
    touch: [
      "Move the piece with the left and right buttons.",
      "Turn it with the turn button.",
      "The down button lets it fall faster. The drop button drops it at once.",
      "Fill a row from wall to wall and it disappears.",
    ],
    touchAlso: "The playing field answers your finger too: slide to move, tap to turn, slide down to fall faster, flick down to drop.",
    // With the switch Off, as at first: the lines of version 0.1, word for word, and one more sentence
    // under them.
    keys: [
      "Move the piece with the left and right arrow keys.",
      "Turn it with the up arrow, or X.",
      "The down arrow lets it fall faster. The space bar drops it at once.",
      "Fill a row from wall to wall and it disappears.",
    ],
    keysAlso: "P or Escape pauses. The buttons under the playing field work with the mouse. Prefer the mouse? Turn on Mouse controls in the menu.",
    // With the switch On: the owner's approved words of 28 November 2026.
    mouse: [
      "S and F move the piece left and right.",
      "Click on the playing field to turn it, or press E.",
      "D lets it fall faster. The space bar drops it at once.",
      "Fill a row from wall to wall and it disappears.",
    ],
    mouseAlso: "Mouse in your left hand? J and L move, K falls faster, I turns. The arrow keys and X work too. Escape or P pauses.",
  },

  // The privacy text, in the panel How to play leads to from a menu, and word for word in privacy.html,
  // the page both stores link to (test/offline.test.js compares the two).
  privacy: {
    title: "Privacy",
    lines: [
      "Slatefall keeps three things on your device: the game in progress, your best score and your settings.",
      "It sends nothing to us or to anyone else. It has no accounts, no ads and no tracking, and it asks for no permissions.",
      "To remove what it keeps, remove the app, or clear this site's data in your browser.",
      "The store or website you get the game from keeps its own records, under its own privacy policy.",
      "Slatefall is made by Scroll End Games. Questions? Write to us under the game's page on scroll-end-games.itch.io.",
    ],
  },

  // Help for the home screen: one short how-to per kind of phone, and since version 0.2 one for a PC
  // (design section 9)
  home: {
    intro: "Put the game on your home screen and it opens like an app.",
    pc: {
      title: "PC",
      text: "In Chrome or Edge, click the install button at the right end of the address bar. In Safari on a Mac, choose File, then Add to Dock.",
    },
    android: {
      title: "Android",
      text: "Open the browser's menu (the three dots) and choose \"Add to Home screen\" or \"Install app\".",
    },
    iphone: {
      title: "iPhone",
      text: "Open the game in Safari, tap the Share button, and choose \"Add to Home Screen\".",
    },
    // In the Android app, when Android cannot show its own window for it (since version 0.2.1)
    app: "Hold the Slatefall icon in your list of apps and drag it to your home screen.",
  },

  // What a screen reader is told when the game changes
  status: {
    playing: (score, level) => `Score ${score}, level ${level}.`,
    paused: (score, level) => `Paused. Score ${score}, level ${level}.`,
    over: (score, best) => `Game over. Score ${score}. Best ${best}.`,
  },
};
