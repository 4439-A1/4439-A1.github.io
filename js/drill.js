// Conjugation drill: questions come from the verb tables in data/cheatsheet.json,
// and review.js brings back the ones the learner gets wrong.
const DRILL_SETTINGS_KEY = "linguaLabDrillSettings";
const DRILL_REVIEW_KEY = "linguaLabDrillReview";
const PARTICIPLE = "Past participle";
const PERSONS = new Set([
  "io", "tu", "lui/lei", "noi", "voi", "loro", "Lei (formal)",
  "je", "il/elle", "nous", "vous", "ils/elles",
]);
// Other answers that are also right, by language and form
const ALSO_RIGHT = {
  it: { "va'": ["vai"], "fa'": ["fai"], "sta'": ["stai"], "da'": ["dai"] },   // tu imperatives
  fr: {},
};

let allQuestions = [], verbMeanings = {}, tenseOrder = {};
let examples = {};   // Question id -> a Tatoeba sentence using that form (tools/build_drill_examples.py)
let current = null, answered = false, score = 0, total = 0, missedBefore;
const drillReview = loadReview(DRILL_REVIEW_KEY);
const $ = id => document.getElementById(id);

// Turns the cheatsheet's tables into one question per form
function buildQuestions(sheet) {
  const questions = [];
  for (const [lang, data] of Object.entries(sheet)) {
    verbMeanings[lang] = data.verbs || {};
    tenseOrder[lang] = [];
    const add = (tense, verb, person, form, kind, extra = {}) => {
      if (!tenseOrder[lang].includes(tense)) tenseOrder[lang].push(tense);
      questions.push({ id: [lang, tense, verb, person].join("|"), lang, tense, verb, person, form, kind, ...extra });
    };
    for (const section of data.sections) {
      for (const table of section.tables || []) {
        const kind = table.caption === "Regular verbs" ? "regular" : "irregular";
        const [, ...columns] = table.headers;
        if (PERSONS.has(columns[0])) {
          // A row per verb: ["venire", "vengo", "vieni", …]
          for (const [verb, ...forms] of table.rows) {
            forms.forEach((form, i) => add(section.title, verb, columns[i], form, kind));
          }
        } else if (PERSONS.has(table.rows[0]?.[0])) {
          // A row per person: ["io", "parlo", "credo", …]
          for (const [person, ...forms] of table.rows) {
            forms.forEach((form, i) => add(section.title, columns[i], person, form, kind));
          }
        } else if (table.caption === "Forming the participle") {
          // Examples like "parlare → parlato"
          for (const row of table.rows) {
            const [verb, form] = row[2].split(" → ");
            add(PARTICIPLE, verb, "past participle", form, "regular");
          }
        } else if (table.caption === "Irregular participles") {
          for (const [verb, form, helper] of table.rows) {
            add(PARTICIPLE, verb, "past participle", form, "irregular", { helper });
          }
        }
      }
    }
  }
  return questions;
}

// Accents matter here (parlo and parlò are different forms), so only tidy up the typing
function tidy(s) {
  return s.normalize("NFC").replace(/’/g, "'").trim().toLowerCase();
}

// Returns "right", "accent" (right letters, wrong accents or apostrophe) or "wrong"
function judge(typed, q) {
  const answers = [q.form, ...(ALSO_RIGHT[q.lang][q.form] || [])].map(tidy);
  const t = tidy(typed);
  if (answers.includes(t)) return "right";
  const bare = s => normalize(s).replace(/'/g, "");
  if (t && answers.some(a => bare(a) === bare(t))) return "accent";
  return "wrong";
}

// Settings: language, verb kind and the ticked tenses for each language
function loadSettings() {
  try {
    const s = JSON.parse(localStorage.getItem(DRILL_SETTINGS_KEY));
    if (s && typeof s === "object") return s;
  } catch {}
  return {};
}
const settings = Object.assign({ lang: "it", kind: "all", tenses: {} }, loadSettings());

function saveSettings() {
  try { localStorage.setItem(DRILL_SETTINGS_KEY, JSON.stringify(settings)); } catch {}
}

function chosenTenses(lang) {
  const saved = settings.tenses[lang];
  const valid = Array.isArray(saved) ? saved.filter(t => tenseOrder[lang].includes(t)) : null;
  return valid || [tenseOrder[lang][0]];   // The present tense to start with
}

function checkbox(text, checked) {
  const label = document.createElement("label");
  const input = document.createElement("input");
  input.type = "checkbox";
  input.checked = checked;
  label.append(input, " " + text);
  return { label, input };
}

function renderTenses() {
  const box = $("tenses");
  box.innerHTML = "";
  const chosen = chosenTenses(settings.lang);
  const tenses = tenseOrder[settings.lang];

  // "All tenses" ticks or unticks every box, and shows a dash when only some are ticked
  const all = checkbox("All tenses", false);
  all.label.className = "all-tenses";
  box.appendChild(all.label);
  const boxes = [];
  const update = () => {
    const ticked = boxes.filter(b => b.checked).map(b => b.value);
    all.input.checked = ticked.length === boxes.length;
    all.input.indeterminate = ticked.length > 0 && ticked.length < boxes.length;
    settings.tenses[settings.lang] = ticked;
    saveSettings();
  };
  all.input.onchange = () => {
    for (const b of boxes) b.checked = all.input.checked;
    update();
    nextQuestion();
  };

  for (const tense of tenses) {
    const name = tense.replace(/^Past: /, "");   // "Past: imperfetto" -> "Imperfetto"
    const { label, input } = checkbox(name[0].toUpperCase() + name.slice(1), chosen.includes(tense));
    input.value = tense;
    input.onchange = () => { update(); nextQuestion(); };
    boxes.push(input);
    box.appendChild(label);
  }
  all.input.checked = chosen.length === tenses.length;
  all.input.indeterminate = chosen.length > 0 && chosen.length < tenses.length;
}

function questionPool() {
  const tenses = chosenTenses(settings.lang);
  return allQuestions.filter(q => q.lang === settings.lang && tenses.includes(q.tense)
    && (settings.kind === "all" || q.kind === settings.kind));
}

// review.js works with sentences, so give each question that shape
const asReviewItem = q => ({ en: q.id, blanks: { [q.lang]: [q.form] }, question: q });

function nextQuestion() {
  const pool = questionPool().map(asReviewItem);
  $("feedback").textContent = ""; $("feedback").className = "";
  if (!pool.length) {
    current = null;
    for (const id of ["tense", "verb", "meaning", "person"]) $(id).textContent = "";
    $("example").hidden = true;
    $("answer").disabled = true;
    $("feedback").textContent = "Tick at least one tense with verbs of this kind.";
    return;
  }
  const next = pickNext(drillReview, pool, settings.lang, Math.random, current?.id);
  saveReview(drillReview, DRILL_REVIEW_KEY);
  current = next.sentence.question;
  answered = false;

  $("tense").textContent = current.tense;
  $("verb").textContent = current.verb;
  const meaning = verbMeanings[current.lang][current.verb];
  $("meaning").textContent = meaning ? `(${meaning})` : "";
  $("person").textContent = current.person;
  showExample(false);
  const input = $("answer");
  input.disabled = false;
  input.value = "";
  input.focus();
}

// The example sentence, with the verb hidden until the question is answered.
// Tatoeba text goes in as text only, never as HTML.
function showExample(filled) {
  const example = current && examples[current.id];
  $("example").hidden = !example;
  if (!example) return;
  const sentence = $("exampleText");
  sentence.innerHTML = "";
  const gap = document.createElement("span");
  gap.className = filled ? "drill-gap filled" : "drill-gap";
  gap.textContent = filled ? example.form : "_____";
  sentence.append(example.before, gap, example.after);
  $("exampleEnglish").textContent = example.en;
}

function answerText() {
  return `"${current.form}"` + (current.helper ? `, with ${current.helper}` : "");
}

function check() {
  if (!current || answered) return;
  const result = judge($("answer").value, current);
  if (result !== "right" && !$("answer").value.trim()) return;   // Nothing typed yet
  answered = true; total++;
  if (result === "right") {
    score++;
    $("feedback").textContent = "✓ Correct!" + (current.helper ? ` It takes ${current.helper}.` : "");
    $("feedback").className = "ok";
    recordCorrect(drillReview, current.lang, current.id, current.form);
  } else {
    $("feedback").textContent = (result === "accent" ? "✗ Nearly! Check the accents and apostrophes: " : "✗ ") + `the answer is ${answerText()}`;
    $("feedback").className = "bad";
    missedBefore = recordMiss(drillReview, current.lang, current.id, current.form);
  }
  saveReview(drillReview, DRILL_REVIEW_KEY);
  showExample(true);
  $("score").textContent = score; $("total").textContent = total;
  $("answer").focus();   // So Enter moves on
}

function reveal() {
  if (!current) return;
  $("answer").value = current.form;
  if (!answered) {
    answered = true; total++;
    recordMiss(drillReview, current.lang, current.id, current.form);
    saveReview(drillReview, DRILL_REVIEW_KEY);
    $("feedback").textContent = `The answer is ${answerText()}`;
    $("feedback").className = "";
    $("total").textContent = total;
  }
  showExample(true);
  $("answer").focus();
}

async function initDrill() {
  // The drill works without examples, so a failed load just leaves them out
  const [sheet, loadedExamples] = await Promise.all([
    loadJSON("data/cheatsheet.json"),
    loadJSON("data/drill_examples.json").catch(() => ({})),
  ]);
  allQuestions = buildQuestions(sheet);
  examples = loadedExamples;
  // Against every question, so unticking a tense doesn't forget its mistakes
  pruneReview(drillReview, allQuestions.map(asReviewItem));
  if (!tenseOrder[settings.lang]) settings.lang = "it";
  if (!["all", "regular", "irregular"].includes(settings.kind)) settings.kind = "all";

  $("drillLang").value = settings.lang;
  $("drillKind").value = settings.kind;
  $("drillLang").onchange = () => {
    settings.lang = $("drillLang").value;
    saveSettings(); renderTenses(); nextQuestion();
  };
  $("drillKind").onchange = () => {
    settings.kind = $("drillKind").value;
    saveSettings(); nextQuestion();
  };
  $("check").onclick = check;
  $("reveal").onclick = reveal;
  $("next").onclick = nextQuestion;
  $("answer").addEventListener("keydown", e => {
    if (e.key === "Enter") answered ? nextQuestion() : check();
  });
  renderTenses();
  nextQuestion();
}

initDrill().catch(err => { $("feedback").textContent = err.message; });
