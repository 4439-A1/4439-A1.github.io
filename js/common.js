const LANG_NAMES = { en: "English", it: "Italian", fr: "French" };

async function loadJSON(path) {
  // Ask the server each time, so a data update can't pair new code with an old cached file
  const res = await fetch(path, { cache: "no-cache" });
  if (!res.ok) throw new Error(`Could not load ${path}`);
  return res.json();
}

// Lowercase + strip accents, for lenient answer checking
function normalize(s) {
  return s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "")
          .replace(/[’]/g, "'").trim();
}

// Look up a word, handling elisions like l'eau, dell'acqua, j'ai
function lookup(dict, lang, raw) {
  const table = dict[lang] || {};
  const w = raw.toLowerCase().replace(/’/g, "'");
  if (table[w]) return { word: w, ...table[w] };
  const parts = w.split("'");
  for (const p of [parts[parts.length - 1], parts[0] + "'"]) {
    if (table[p]) return { word: p, ...table[p] };
  }
  return null;
}

// The text for a word's tooltip, also shown under an answered question
function definitionText(entry, lang) {
  const ipa = entry.ipa ? ` ${entry.ipa}` : "";
  return `${entry.word}${ipa}\n🇬🇧 ${entry.en}` + (entry.native ? `\n${lang === "it" ? "🇮🇹" : "🇫🇷"} ${entry.native}` : "");
}

// One definition bubble for the whole page: hover with a mouse, tap on a phone
let wordTip = null, tipWord = null, lastPointer = "mouse";

function showWordTip(span) {
  if (!wordTip) {
    wordTip = document.createElement("div");
    wordTip.className = "word-tip";
    wordTip.setAttribute("role", "tooltip");
    document.body.appendChild(wordTip);
  }
  tipWord = span;
  wordTip.textContent = span.dataset.tip;
  wordTip.hidden = false;

  // Above the word if it fits, otherwise below, and never past the screen's edges
  const gap = 8, margin = 8;
  const word = span.getBoundingClientRect(), tip = wordTip.getBoundingClientRect();
  const pageWidth = document.documentElement.clientWidth;
  let left = word.left + word.width / 2 - tip.width / 2;
  left = Math.max(margin, Math.min(left, pageWidth - tip.width - margin));
  let top = word.top - tip.height - gap;
  if (top < margin) top = word.bottom + gap;
  wordTip.style.left = `${left + window.scrollX}px`;
  wordTip.style.top = `${top + window.scrollY}px`;
}

function hideWordTip() {
  if (wordTip) wordTip.hidden = true;
  tipWord = null;
}

function setUpWordTips(container) {
  if (container.dataset.tips) return;
  container.dataset.tips = "on";
  // Listeners on the sentence itself: iOS won't send taps on plain text up to the document
  container.addEventListener("pointerover", e => {
    const span = e.target.closest?.(".word");
    if (span && e.pointerType === "mouse") showWordTip(span);
  });
  container.addEventListener("pointerout", e => {
    if (e.pointerType === "mouse" && e.target.closest?.(".word") === tipWord) hideWordTip();
  });
  // Safari doesn't always say on a click whether it came from a finger, so note it here
  container.addEventListener("pointerdown", e => { lastPointer = e.pointerType; });
  container.addEventListener("click", e => {
    const span = e.target.closest?.(".word");
    if (!span) return;
    // A tap on the open word closes it; a mouse click keeps the hover bubble open
    const isOpen = span === tipWord && !wordTip.hidden;
    isOpen && lastPointer !== "mouse" ? hideWordTip() : showWordTip(span);
  });
}

// Touching anywhere else closes it. iOS sends no click for taps on plain text, but always a pointerdown.
document.addEventListener("pointerdown", e => {
  if (!e.target.closest?.(".word")) hideWordTip();
});
document.addEventListener("keydown", e => { if (e.key === "Escape") hideWordTip(); });
// iOS resizes the window while scrolling as its toolbar hides, so only react to a real width change
let tipPageWidth = window.innerWidth;
window.addEventListener("resize", () => {
  if (window.innerWidth !== tipPageWidth) hideWordTip();
  tipPageWidth = window.innerWidth;
});

// Turn a sentence into hoverable spans (only for it/fr)
function renderWords(container, sentence, lang, dict, blankWord = null) {
  setUpWordTips(container);
  hideWordTip();
  container.innerHTML = "";
  const tokens = sentence.match(/[\p{L}'’]+|[^\p{L}'’]+/gu) || [];
  let blankDone = false;
  for (const tok of tokens) {
    if (blankWord && !blankDone && tok.toLowerCase() === blankWord.toLowerCase()) {
      const input = document.createElement("input");
      input.className = "blank";
      input.id = "answer";
      input.autocomplete = "off";
      input.dataset.answer = tok;
      container.appendChild(input);
      blankDone = true;
      continue;
    }
    const entry = /\p{L}/u.test(tok) && lang !== "en" ? lookup(dict, lang, tok) : null;
    if (entry) {
      const span = document.createElement("span");
      span.className = "word";
      span.textContent = tok;
      span.dataset.tip = definitionText(entry, lang);
      container.appendChild(span);
    } else {
      container.appendChild(document.createTextNode(tok));
    }
  }
}
