// The grammar panel beside each page's content. Needs common.js and <aside id="cheatsheet">.
const CHEATSHEET_LANG_KEY = "linguaLabCheatsheetLang";
let cheatsheetData = null, cheatsheetLang = "it";
// On narrow screens the panel sits under the page and starts closed (see style.css)
let cheatsheetOpen = false;

try {
  const saved = localStorage.getItem(CHEATSHEET_LANG_KEY);
  if (saved === "it" || saved === "fr") cheatsheetLang = saved;
} catch {}

function cheatElement(tag, text) {
  const el = document.createElement(tag);
  if (text) el.textContent = text;
  return el;
}

function renderCheatTable(table, className = "cheat-table") {
  const wrap = cheatElement("div");
  wrap.className = className;
  const el = cheatElement("table");
  if (table.caption) el.appendChild(cheatElement("caption", table.caption));

  const headRow = cheatElement("tr");
  for (const h of table.headers) {
    const th = cheatElement("th", h);
    th.scope = "col";
    headRow.appendChild(th);
  }
  const head = cheatElement("thead");
  head.appendChild(headRow);
  el.appendChild(head);

  const body = cheatElement("tbody");
  for (const row of table.rows) {
    const tr = cheatElement("tr");
    row.forEach((cell, i) => {
      const td = cheatElement(i === 0 ? "th" : "td", cell);
      if (i === 0) td.scope = "row";
      tr.appendChild(td);
    });
    body.appendChild(tr);
  }
  el.appendChild(body);
  wrap.appendChild(el);
  return wrap;
}

// Tables with a column per person are too wide for a phone, so they also get a
// singular half and a plural half. style.css shows one version or the other.
const SPLIT_FROM_COLUMNS = 7;

function columns(table, from, to, caption) {
  const pick = row => [row[0], ...row.slice(from, to)];
  return { caption, headers: pick(table.headers), rows: table.rows.map(pick) };
}

function renderCheatTables(table) {
  if (table.headers.length < SPLIT_FROM_COLUMNS) return [renderCheatTable(table)];
  const middle = 1 + Math.ceil((table.headers.length - 1) / 2);
  return [
    renderCheatTable(table, "cheat-table cheat-wide"),
    renderCheatTable(columns(table, 1, middle, table.caption), "cheat-table cheat-narrow"),
    renderCheatTable(columns(table, middle, table.headers.length), "cheat-table cheat-narrow"),
  ];
}

function renderCheatSection(section, open) {
  const details = cheatElement("details");
  details.open = open;
  details.appendChild(cheatElement("summary", section.title));
  if (section.intro) details.appendChild(cheatElement("p", section.intro));
  for (const table of section.tables || []) {
    for (const el of renderCheatTables(table)) details.appendChild(el);
  }
  if (section.notes) {
    const list = cheatElement("ul");
    for (const note of section.notes) list.appendChild(cheatElement("li", note));
    details.appendChild(list);
  }
  return details;
}

function renderCheatsheet() {
  const panel = document.getElementById("cheatsheet");
  if (!cheatsheetData) return;
  panel.innerHTML = "";
  panel.classList.toggle("collapsed", !cheatsheetOpen);

  const header = cheatElement("div");
  header.className = "cheat-header";
  header.appendChild(cheatElement("h2", "Grammar cheatsheet"));
  const toggle = cheatElement("button", cheatsheetOpen ? "Hide" : "Show");
  toggle.type = "button";
  toggle.className = "cheat-toggle secondary";
  toggle.setAttribute("aria-expanded", cheatsheetOpen);
  toggle.setAttribute("aria-controls", "cheatsheet");
  toggle.onclick = () => {
    // No re-render, so sections the learner opened stay open
    cheatsheetOpen = !cheatsheetOpen;
    panel.classList.toggle("collapsed", !cheatsheetOpen);
    toggle.textContent = cheatsheetOpen ? "Hide" : "Show";
    toggle.setAttribute("aria-expanded", cheatsheetOpen);
  };
  const tabs = cheatElement("div");
  tabs.className = "cheat-tabs";
  for (const lang of ["it", "fr"]) {
    const tab = cheatElement("button", cheatsheetData[lang].name);
    tab.type = "button";
    tab.className = lang === cheatsheetLang ? "" : "secondary";
    tab.setAttribute("aria-pressed", lang === cheatsheetLang);
    tab.onclick = () => {
      setCheatsheetLang(lang);
      document.querySelector(`.cheat-tabs button[aria-pressed="true"]`)?.focus();
    };
    tabs.appendChild(tab);
  }
  header.appendChild(tabs);
  header.appendChild(toggle);
  panel.appendChild(header);

  cheatsheetData[cheatsheetLang].sections.forEach((section, i) => {
    panel.appendChild(renderCheatSection(section, i === 0));
  });
}

function setCheatsheetLang(lang) {
  if (lang === cheatsheetLang && document.querySelector(".cheat-tabs")) return;
  cheatsheetLang = lang;
  try { localStorage.setItem(CHEATSHEET_LANG_KEY, lang); } catch {}
  renderCheatsheet();
  document.getElementById("cheatsheet").scrollTop = 0;
}

// The quiz shows the language being practised, or the other one when answering in English
function followQuizLanguages(from, to) {
  const lang = to !== "en" ? to : from;
  if (lang !== "en") setCheatsheetLang(lang);
}

loadJSON("data/cheatsheet.json")
  .then(data => { cheatsheetData = data; renderCheatsheet(); })
  .catch(err => { document.getElementById("cheatsheet").textContent = err.message; });
