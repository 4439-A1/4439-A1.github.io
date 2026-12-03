"""Find a real example sentence for each conjugation drill question.

Reads the verb tables in data/cheatsheet.json and the Tatoeba and kaikki downloads that
tools/build_data.py leaves in tools/cache/, and writes data/drill_examples.json:

    {"it|Future|venire|noi": {"before": "Domani ", "form": "verremo", "after": " a trovarti.",
                              "en": "We'll come and see you tomorrow."}, ...}

A sentence is only used when it's clear which tense and person the verb form is in.
Many forms belong to several (parliamo is present, subjunctive and imperative), so it
uses a few safe clues from the sentence and skips anything still unclear.

Run it after build_data.py has downloaded the data:  python3 tools/build_drill_examples.py
"""
import bz2
import csv
import json
import re
import tarfile
import unicodedata
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).parent.parent
CACHE = Path(__file__).parent / "cache"
PAIRS_CACHE = CACHE / "drill_pairs.json"
TATOEBA = {"en": "eng", "it": "ita", "fr": "fra"}
MAX_WORDS = 12
GOOD_LENGTH = range(4, 9)   # Words. Shorter ones are often fragments, longer ones are harder to read.

PERSONS = {"io", "tu", "lui/lei", "noi", "voi", "loro", "Lei (formal)",
           "je", "il/elle", "nous", "vous", "ils/elles"}
PARTICIPLE = "Past participle"
SUBJUNCTIVE = "Present subjunctive"
IMPERATIVE = "Imperative"

# Subject pronouns, and the little words that can sit between one and its verb
SUBJECTS = {
    "it": {"io": "io", "tu": "tu", "lui": "lui/lei", "lei": "lui/lei", "noi": "noi", "voi": "voi", "loro": "loro"},
    "fr": {"je": "je", "j'": "je", "tu": "tu", "il": "il/elle", "elle": "il/elle", "on": "il/elle",
           "nous": "nous", "vous": "vous", "ils": "ils/elles", "elles": "ils/elles"},
}
BETWEEN = {
    "it": {"non", "mi", "ti", "si", "ci", "vi", "lo", "la", "li", "le", "gli", "ne", "m'", "t'", "s'", "c'", "l'"},
    "fr": {"ne", "n'", "me", "m'", "te", "t'", "se", "s'", "le", "la", "l'", "les", "lui", "leur", "y", "en",
           "nous", "vous"},
}
THAT = {"it": {"che", "ch'"}, "fr": {"que", "qu'"}}   # Words that introduce a subjunctive

# Parts of speech that make a form risky: "fa" is also "ago", "bois" is also "wood"
NOT_VERB = {"noun", "adj", "adv", "num", "name", "prep", "conj", "pron", "det", "article"}
# Forms checked by hand and kept anyway, because the other word is rare in everyday
# sentences (do is also a musical note, verrai is also a form of the rare verb verrer).
# Still skipped: real clashes like letto (bed), fa (ago), suis (suivre), été (summer),
# and Italian voi forms that are also participles (sono andate, sono finite).
KEEP = {
    "it": {"aperto", "bevuto", "chiuso", "credo", "deste", "desti", "detto", "devi", "dia", "do", "ebbi",
           "ero", "facciate", "fai", "fate", "feci", "fu", "ha", "hai", "hanno", "ho", "messo", "morto",
           "nato", "parlato", "possa", "preso", "sai", "scritto", "so", "sono", "starai", "starò", "stai",
           "stia", "terrei", "vado", "vai", "venuto"},
    "fr": {"a", "aille", "aillent", "ailles", "as", "aura", "auras", "devons", "dit", "dites", "dus", "dîmes",
           "dû", "est", "eus", "fait", "faites", "fini", "finis", "fut", "irait", "mets", "mirent", "mis",
           "ouvert", "parlé", "pris", "pu", "pus", "sommes", "sus", "va", "vais", "venait", "vendu", "verra",
           "verrai", "verraient", "verrais", "verrait", "verras", "verrez", "verriez", "verrions", "verrons",
           "virent", "vont", "voulus", "vu", "écrit", "étais"},
}

TOKEN = re.compile(r"\w+'?")

# Sentences with any of these words are skipped: this is for learners of all ages
CRUDE = {
    "it": {"cazzo", "cazzi", "cazzate", "merda", "stronzo", "stronza", "stronzi", "puttana", "puttane", "culo",
           "fanculo", "vaffanculo", "coglione", "coglioni", "troia", "fottuto", "fottuta", "fottere", "scopare"},
    "fr": {"putain", "merde", "merdes", "bordel", "salaud", "salope", "connard", "connasse", "conne", "con",
           "cons", "enculé", "foutre", "fous", "fout", "chier", "bite", "cul", "baiser", "pute"},
    "en": {"fuck", "fucking", "fucked", "shit", "bitch", "bastard", "dick", "cock", "cunt", "whore", "pussy",
           "ass", "asshole", "crap", "piss", "damn"},
}


def is_crude(lang, text, english):
    words = {w.lower().rstrip("'") for w in TOKEN.findall(text)}
    english_words = {w.lower() for w in re.findall(r"[A-Za-z]+", english)}
    return bool(words & CRUDE[lang] or english_words & CRUDE["en"])
WORD_FIELD = re.compile(r'"word": "([^"]*)"')


def tidy(text):
    return unicodedata.normalize("NFC", text).replace("’", "'")


def readings(sheet):
    """lang -> form -> {(verb, tense, person)} for every form in the cheatsheet, participles too."""
    found = {lang: defaultdict(set) for lang in sheet}
    for lang, data in sheet.items():
        for section in data["sections"]:
            for table in section.get("tables", []):
                headers, rows = table["headers"], table["rows"]
                if headers[1] in PERSONS:
                    for verb, *forms in rows:
                        for person, form in zip(headers[1:], forms):
                            found[lang][form].add((verb, section["title"], person))
                elif rows and rows[0][0] in PERSONS:
                    for person, *forms in rows:
                        for verb, form in zip(headers[1:], forms):
                            found[lang][form].add((verb, section["title"], person))
                elif table.get("caption") == "Irregular participles":
                    for verb, form, _helper in rows:
                        found[lang][form].add((verb, PARTICIPLE, "past participle"))
                elif table.get("caption") == "Forming the participle":
                    for row in rows:
                        verb, form = row[2].split(" → ")
                        found[lang][form].add((verb, PARTICIPLE, "past participle"))
    return found


def risky_forms(lang, forms):
    """Forms that are also another kind of word, or a form of a verb the drill doesn't know."""
    verbs_of = defaultdict(set)
    for form, rs in forms.items():
        verbs_of[form] = {verb for verb, _, _ in rs}
    risky = {}
    with open(CACHE / f"kaikki_{lang}.jsonl", encoding="utf-8") as f:
        for line in f:
            # Parsing every entry is slow, so only parse lines that mention one of the forms
            if not any(tidy(w) in forms for w in WORD_FIELD.findall(line)):
                continue
            e = json.loads(line)
            w = tidy(e.get("word", ""))
            if w not in forms or w in KEEP[lang]:
                continue
            pos = e.get("pos")
            if pos in NOT_VERB:
                risky.setdefault(w, f"also a {pos}")
            elif pos == "verb":
                for sense in e.get("senses", []):
                    for base in sense.get("form_of", []):
                        b = tidy(base.get("word", "")).removesuffix(" and")   # Kaikki quirk: "avere and"
                        if b and b not in verbs_of[w] and b != w:
                            risky.setdefault(w, f"also a form of {b}")
    return risky


def load_sentences(code):
    out = {}
    with bz2.open(CACHE / f"{TATOEBA[code]}_sentences.tsv.bz2", "rt", encoding="utf-8", newline="") as f:
        for sid, _lang, text in csv.reader(f, delimiter="\t", quoting=csv.QUOTE_NONE):
            if len(text.split()) <= MAX_WORDS:
                out[int(sid)] = text
    return out


def get_pairs():
    """{"it": {sentence: [English translations]}, "fr": {...}}"""
    if PAIRS_CACHE.exists() and PAIRS_CACHE.stat().st_size > 0:
        print(f"Using cached {PAIRS_CACHE.name}")
        return json.loads(PAIRS_CACHE.read_text(encoding="utf-8"))
    print("Reading Tatoeba sentences and links (a minute or two)")
    en, it, fr = (load_sentences(c) for c in ("en", "it", "fr"))
    pairs = {"it": defaultdict(list), "fr": defaultdict(list)}
    with tarfile.open(CACHE / "links.tar.bz2", "r:bz2") as tar:
        for line in tar.extractfile(tar.getmember("links.csv")):
            a, b = map(int, line.split(b"\t"))
            if b in en:
                if a in it:
                    pairs["it"][it[a]].append(en[b])
                elif a in fr:
                    pairs["fr"][fr[a]].append(en[b])
    tmp = PAIRS_CACHE.with_suffix(".json.part")
    tmp.write_text(json.dumps(pairs, ensure_ascii=False), encoding="utf-8")
    tmp.rename(PAIRS_CACHE)
    return pairs


def subject_before(lang, tokens, i):
    """The person of the subject pronoun just before tokens[i], or None."""
    j = i - 1
    while j >= 0:
        t = tokens[j].lower()
        if t in SUBJECTS[lang]:
            before = tokens[j - 1].lower() if j > 0 else ""
            # "Il nous voit": nous is an object when another subject comes before it
            if t in BETWEEN[lang] and before in SUBJECTS[lang]:
                j -= 1
                continue
            # "Ne vous inquiétez pas": a subject never comes straight after ne, so this is a command
            if t in BETWEEN[lang] and before in ("ne", "n'"):
                return None
            return SUBJECTS[lang][t]
        if t not in BETWEEN[lang]:
            return None
        j -= 1
    return None


NEGATIVE = {"it": {"non"}, "fr": {"ne", "n'"}}


def resolve(lang, tokens, i, options, question):
    """Narrow the possible readings of tokens[i] using the sentence around it."""
    options = set(options)
    # A command starts the sentence, after at most "non"/"ne" and object pronouns ("Mi dia",
    # "N'aie pas peur"), and isn't a question. Elsewhere the same form is usually a subjunctive.
    if question or any(t.lower() not in BETWEEN[lang] | NEGATIVE[lang] for t in tokens[:i]):
        options = {r for r in options if r[1] != IMPERATIVE}
    if not THAT[lang] & {t.lower() for t in tokens[:i]}:
        options = {r for r in options if r[1] != SUBJUNCTIVE}
    person = subject_before(lang, tokens, i)
    if person:
        options = {r for r in options if r[2] == person and r[1] != IMPERATIVE}
    return options


def find_examples(lang, pairs, forms, risky):
    found = defaultdict(list)   # question id -> [(sort key, example)]
    for sentence, translations in pairs.items():
        text = tidy(sentence)
        english = min(translations, key=len)
        if is_crude(lang, text, english):
            continue
        tokens = [m for m in TOKEN.finditer(text)]
        words = [m.group() for m in tokens]
        for i, word in enumerate(words):
            # Capitals only count at the start of the sentence ("Vienne" is a city)
            form = word.lower() if i == 0 else word
            if form not in forms or form in risky or words.count(word) > 1:
                continue
            options = resolve(lang, words, i, forms[form], text.rstrip().endswith("?"))
            if len(options) != 1:
                continue
            verb, tense, person = options.pop()
            m = tokens[i]
            n = len(words)
            key = (n not in GOOD_LENGTH, abs(n - 6), len(text), text)
            found["|".join([lang, tense, verb, person])].append((key, {
                "before": text[:m.start()], "form": m.group(), "after": text[m.end():], "en": english,
            }))
    return {qid: min(options, key=lambda o: o[0])[1] for qid, options in found.items()}


if __name__ == "__main__":
    sheet = json.loads((ROOT / "data" / "cheatsheet.json").read_text(encoding="utf-8"))
    all_readings = readings(sheet)
    pairs = get_pairs()
    examples = {}
    for lang in ("it", "fr"):
        forms = all_readings[lang]
        print(f"Checking {lang} forms against kaikki_{lang}.jsonl")
        risky = risky_forms(lang, forms)
        print(f"  Skipping {len(risky)} risky forms: " + ", ".join(f"{w} ({why})" for w, why in sorted(risky.items())))
        found = find_examples(lang, pairs[lang], forms, risky)
        examples.update(found)
        totals, hits = defaultdict(int), defaultdict(int)
        for rs in forms.values():
            for verb, tense, person in rs:
                totals[tense] += 1
                hits[tense] += "|".join([lang, tense, verb, person]) in found
        print(f"  {len(found)} questions have an example")
        for tense in totals:
            print(f"    {tense}: {hits[tense]} of {totals[tense]}")
    out = ROOT / "data" / "drill_examples.json"
    out.write_text(json.dumps(examples, ensure_ascii=False, sort_keys=True, separators=(",", ":")) + "\n", encoding="utf-8")
    print(f"Wrote {out.relative_to(ROOT)} ({out.stat().st_size // 1024} KB)")
