// Picks quiz questions, bringing back the ones the learner got wrong.
//
// A missed question joins a review list with a "boost". Each new question is either a
// review question (picked by boost) or a random one. The bigger the boosts on the list,
// the likelier a review question is, up to MAX_REVIEW_SHARE. Each correct answer halves
// the boost and waits longer before asking again. After CORRECT_TO_CLEAR correct answers
// in a row it leaves the list, and is back to the same chance as every other sentence.
// A miss at any point starts it over.

const REVIEW_KEY = "linguaLabReview";
const MISS_BOOST = 8;           // Boost right after a miss
const BOOST_DECAY = 0.5;        // Each correct answer multiplies the boost by this
const CORRECT_TO_CLEAR = 3;     // Correct answers in a row that take it off the list
const FIRST_GAP = 3;            // Questions before a miss can come back (doubles after each correct answer)
const RANDOM_WEIGHT = 10;       // How strongly the random questions compete with the boosts
const MAX_REVIEW_SHARE = 0.5;   // Review questions never take more than this share

const reviewKey = (lang, en, blank) => [lang, en, blank.toLowerCase()].join("|");

function emptyReview() {
  return { version: 1, count: 0, items: {} };
}

// Saved progress is only a convenience, so anything unreadable starts afresh
// Each page keeps its own list under its own key, because pruneReview drops what that page doesn't know
function loadReview(storageKey = REVIEW_KEY) {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey));
    if (saved?.version !== 1 || typeof saved.count !== "number" || typeof saved.items !== "object") return emptyReview();
    for (const [key, item] of Object.entries(saved.items)) {
      const ok = item && typeof item.boost === "number" && typeof item.due === "number" && typeof item.streak === "number"
        && typeof item.lang === "string" && typeof item.en === "string" && typeof item.blank === "string";
      if (!ok) delete saved.items[key];
    }
    return saved;
  } catch {
    return emptyReview();
  }
}

function saveReview(state, storageKey = REVIEW_KEY) {
  try { localStorage.setItem(storageKey, JSON.stringify(state)); } catch {}
}

// The data is regenerated from time to time, so forget questions that no longer exist
function pruneReview(state, sentences) {
  const byEn = new Map(sentences.map(s => [s.en, s]));
  for (const [key, item] of Object.entries(state.items)) {
    const blanks = byEn.get(item.en)?.blanks?.[item.lang] || [];
    if (!blanks.some(b => b.toLowerCase() === item.blank.toLowerCase())) delete state.items[key];
  }
}

// Returns { sentence, blank, review }. `pool` holds the sentences usable for this language pair.
function pickNext(state, pool, to, rand, lastEn) {
  state.count++;
  const byEn = new Map(pool.map(s => [s.en, s]));
  const due = Object.values(state.items).filter(item =>
    item.lang === to && item.due <= state.count && item.en !== lastEn && byEn.has(item.en));
  const total = due.reduce((sum, item) => sum + item.boost, 0);
  const share = Math.min(total / (total + RANDOM_WEIGHT), MAX_REVIEW_SHARE);

  if (due.length && rand() < share) {
    let r = rand() * total;
    const item = due.find(i => (r -= i.boost) < 0) || due[due.length - 1];
    // If the learner skips it with Next, it waits its gap again instead of coming straight back.
    // Answering it replaces this through recordMiss or recordCorrect.
    item.due = state.count + FIRST_GAP * 2 ** item.streak;
    const sentence = byEn.get(item.en);
    // Use the blank's spelling in the sentence, which may be capitalised
    const blank = sentence.blanks[to].find(b => b.toLowerCase() === item.blank.toLowerCase());
    return { sentence, blank, review: true };
  }

  // Any sentence but the one just shown
  const lastIndex = pool.findIndex(s => s.en === lastEn);
  let index;
  if (lastIndex < 0 || pool.length === 1) {
    index = Math.floor(rand() * pool.length);
  } else {
    index = Math.floor(rand() * (pool.length - 1));
    if (index >= lastIndex) index++;
  }
  const sentence = pool[index];
  const blanks = sentence.blanks[to];
  return { sentence, blank: blanks[Math.floor(rand() * blanks.length)], review: false };
}

// Returns the question's earlier state, so a miss can be undone
function recordMiss(state, lang, en, blank) {
  const key = reviewKey(lang, en, blank);
  const before = state.items[key];
  state.items[key] = { lang, en, blank: blank.toLowerCase(), boost: MISS_BOOST, streak: 0, due: state.count + FIRST_GAP };
  return before;
}

function recordCorrect(state, lang, en, blank) {
  const key = reviewKey(lang, en, blank);
  const item = state.items[key];
  if (!item) return;
  item.streak++;
  if (item.streak >= CORRECT_TO_CLEAR) {
    delete state.items[key];
    return;
  }
  item.boost = MISS_BOOST * BOOST_DECAY ** item.streak;
  item.due = state.count + FIRST_GAP * 2 ** item.streak;
}

function undoMiss(state, lang, en, blank, before) {
  const key = reviewKey(lang, en, blank);
  if (before) state.items[key] = before;
  else delete state.items[key];
}
