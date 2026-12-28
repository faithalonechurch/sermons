const base = new URL("../", import.meta.url).pathname; // the scripts are in assets/, wherever the website has that
const PAGE = 15;

const $ = (id) => document.getElementById(id);
const input = $("ck-q");
const selects = { topic: $("ck-f-topic"), speaker: $("ck-f-speaker"), book: $("ck-f-book"), year: $("ck-f-year") };
const sortSelect = $("ck-f-sort");
const resultsEl = $("ck-results");
const listEl = $("ck-result-list");
const countEl = $("ck-result-count");
const moreBtn = $("ck-more");
const recentEl = $("ck-recent");

let pagefind;
let about = { topics: [], books: {} };
let current = [];
let shown = 0;
let token = 0;

const BOOK_ORDER = [
  "Genesis", "Exodus", "Leviticus", "Numbers", "Deuteronomy", "Joshua", "Judges", "Ruth",
  "1 Samuel", "2 Samuel", "1 Kings", "2 Kings", "1 Chronicles", "2 Chronicles", "Ezra",
  "Nehemiah", "Esther", "Job", "Psalms", "Proverbs", "Ecclesiastes", "Song of Solomon",
  "Isaiah", "Jeremiah", "Lamentations", "Ezekiel", "Daniel", "Hosea", "Joel", "Amos",
  "Obadiah", "Jonah", "Micah", "Nahum", "Habakkuk", "Zephaniah", "Haggai", "Zechariah",
  "Malachi", "Matthew", "Mark", "Luke", "John", "Acts", "Romans", "1 Corinthians",
  "2 Corinthians", "Galatians", "Ephesians", "Philippians", "Colossians", "1 Thessalonians",
  "2 Thessalonians", "1 Timothy", "2 Timothy", "Titus", "Philemon", "Hebrews", "James",
  "1 Peter", "2 Peter", "1 John", "2 John", "3 John", "Jude", "Revelation",
];

function fillSelect(select, values, order) {
  const names = Object.keys(values || {});
  names.sort(order);
  for (const name of names) {
    const opt = document.createElement("option");
    opt.value = name;
    opt.textContent = `${name} (${values[name]})`;
    select.append(opt);
  }
}

function readState() {
  const p = new URLSearchParams(location.search);
  input.value = p.get("q") || "";
  for (const [key, el] of Object.entries(selects)) el.value = p.get(key) || "";
  sortSelect.value = p.get("sort") || "";
}

function writeState() {
  const p = new URLSearchParams();
  if (input.value.trim()) p.set("q", input.value.trim());
  for (const [key, el] of Object.entries(selects)) if (el.value) p.set(key, el.value);
  if (sortSelect.value) p.set("sort", sortSelect.value);
  const qs = p.toString();
  history.replaceState(null, "", qs ? `?${qs}` : location.pathname);
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

async function renderMore() {
  const mine = token;
  const batch = await Promise.all(current.slice(shown, shown + PAGE).map((r) => r.data()));
  if (mine !== token) return;
  for (const data of batch) {
    const li = el("li", "ck-result");
    const link = el("a", "ck-title", data.meta.title);
    link.href = data.url;
    const meta = el("span", "ck-meta", [data.meta.date, data.meta.speaker].filter(Boolean).join(" · "));
    if (data.meta.passage) meta.append(" ", el("span", "ck-pill", data.meta.passage));
    if (data.meta.topics) meta.append(el("span", "ck-result-topics", data.meta.topics.split(", ").join(" · ")));
    const excerpt = el("p", "ck-excerpt");
    // The page starts with search-only text (title, topics, synonyms) ending in "§". When the
    // match is in there, the sermon is about the search term: show its summary, not that text.
    const hidden = data.content.slice(0, data.content.indexOf("§") + 1);
    const quoted = data.excerpt.replace(/<[^>]+>/g, "").replace(/&[a-z#0-9]+;/g, " ").trim().slice(0, 24);
    if (hidden && quoted && hidden.includes(quoted) && data.meta.summary) {
      excerpt.textContent = data.meta.summary;
      excerpt.classList.add("ck-about-match");
    } else {
      excerpt.innerHTML = data.excerpt; // Pagefind escapes content and only adds <mark>
    }
    li.append(link, meta, excerpt);
    listEl.append(li);
  }
  shown += batch.length;
  moreBtn.hidden = shown >= current.length;
}

// Topics whose name, synonyms or description match the query, shown above the sermons.
const STOP = new Set(["the", "and", "of", "for", "in", "to", "a", "is", "on", "with", "gods", "god"]);
const words = (text) => text.toLowerCase().replace(/[’']/g, "").split(/[^a-z0-9]+/).filter(Boolean);

function matchTopics(query) {
  const all = words(query);
  const terms = all.filter((w) => !STOP.has(w) && w.length > 2);
  const use = terms.length ? terms : all.filter((w) => w.length > 2);
  if (!use.length) return [];
  const hit = (hay, term) => hay.some((w) => w.startsWith(term) || (term.length > 4 && term.startsWith(w) && w.length > 3));
  const scored = [];
  for (const topic of about.topics) {
    const name = words(topic.name);
    const also = words((topic.synonyms || []).join(" "));
    const about = words(topic.about);
    const inName = use.filter((t) => hit(name, t)).length;
    const inAlso = use.filter((t) => hit(also, t)).length;
    const inAll = use.filter((t) => hit(name, t) || hit(also, t) || hit(about, t)).length;
    if (inAll < use.length) continue;
    scored.push({ topic, score: inName * 10 + inAlso * 3 + (inName === use.length ? 100 : 0) });
  }
  return scored.sort((a, b) => b.score - a.score || b.topic.sermons - a.topic.sermons).slice(0, 3).map((s) => s.topic);
}

function renderTopics(query) {
  const hits = query ? matchTopics(query) : [];
  const box = $("ck-topic-hits");
  const list = $("ck-topic-hit-list");
  list.replaceChildren();
  for (const topic of hits) {
    const card = el("a", "ck-topic-card");
    card.href = base + topic.url;
    const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
    card.append(
      el("b", null, topic.name),
      el("span", "ck-about", topic.about),
      el("span", "ck-tally", plural(topic.sermons, "sermon") + (topic.sections ? ` · ${plural(topic.sections, "section")}` : "")),
    );
    const li = el("li");
    li.append(card);
    list.append(li);
  }
  box.hidden = !hits.length;
}

// A query that is a Scripture reference ("Matthew 12", "John 1:23", "Rom 8:28-30") lists the
// sermons preached from or mentioning that passage, ahead of the word-for-word results.
function parseRef(query) {
  const m = query.trim().toLowerCase().replace(/\./g, "").replace(/\s+/g, " ")
    .match(/^(.+?) (\d{1,3})(?:\s*[:v]\s*(\d{1,3})(?:\s*[-–]\s*(\d{1,3}))?)?$/);
  if (!m) return null;
  const book = about.books[m[1]];
  if (!book) return null;
  const chapter = Number(m[2]);
  const lo = m[3] ? Number(m[3]) : null;
  const hi = m[4] ? Number(m[4]) : lo;
  const display = book[0] === "Psalms" ? "Psalm" : book[0];
  return { name: book[0], slug: book[1], chapter, lo, hi, label: `${display} ${chapter}` + (lo ? `:${lo}` + (hi > lo ? `-${hi}` : "") : "") };
}

function refRows(entries, heading) {
  if (!entries.length) return [];
  const list = el("ul", "ck-rows");
  for (const e of entries) {
    const li = el("li", "ck-row");
    const main = el("div", "ck-row-main");
    const link = el("a", "ck-row-title", e.title);
    link.href = `${base}sermon/${e.id}/` + (e.t != null ? `?t=${e.t}` : "");
    main.append(link, el("span", "ck-row-speaker", [e.date, e.speaker].filter(Boolean).join(" · ")));
    li.append(el("span", "ck-row-date"), main, el("span", "ck-pill", e.labels.join(", ")));
    list.append(li);
  }
  return [el("p", "ck-section-label", heading), list];
}

async function renderRef(query, mine) {
  const box = $("ck-ref-hits");
  const ref = parseRef(query);
  if (!ref) { box.hidden = true; return; }
  let data;
  try {
    data = await (await fetch(`${base}refs/${ref.slug}.json`)).json();
  } catch (err) {
    box.hidden = true;
    return;
  }
  if (mine !== token) return;
  const chapter = data[ref.chapter] || { preached: [], mentioned: [] };
  const whole = (e) => e.v[0] === 1 && e.v[1] === 999;
  // With a verse in the query, a sermon that only names the chapter is a looser match.
  const exact = (e) => ref.lo == null || (!whole(e) && e.v[0] <= ref.hi && e.v[1] >= ref.lo);
  const loose = (e) => ref.lo != null && whole(e);
  // One row per sermon: the first time the passage comes up, with every matching reference.
  const group = (entries, test = exact) => {
    const bySermon = new Map();
    for (const e of entries.filter(test)) {
      const row = bySermon.get(e.id) || { ...e, labels: [] };
      if (!row.labels.includes(e.label)) row.labels.push(e.label);
      if (e.t != null && e.t < row.t) row.t = e.t;
      bySermon.set(e.id, row);
    }
    return [...bySermon.values()].sort((a, b) => b.id.localeCompare(a.id));
  };
  const preached = group(chapter.preached);
  const seen = new Set(preached.map((e) => e.id));
  const mentioned = group(chapter.mentioned).filter((e) => !seen.has(e.id));
  for (const e of mentioned) seen.add(e.id);
  const chapterOnly = group([...chapter.preached, ...chapter.mentioned], loose).filter((e) => !seen.has(e.id));
  const display = ref.label.split(":")[0];
  $("ck-ref-title").textContent = ref.label;
  const all = $("ck-ref-all");
  all.textContent = `All of ${ref.name} →`;
  all.href = `${base}scripture/${ref.slug}/#c${ref.chapter}`;
  const body = $("ck-ref-body");
  body.replaceChildren(
    ...refRows(preached, `Preached from ${ref.label}`),
    ...refRows(mentioned, `Mentioned in ${mentioned.length} other sermon${mentioned.length === 1 ? "" : "s"}`),
    ...refRows(chapterOnly, `Refers to ${display} without naming a verse`),
  );
  if (!preached.length && !mentioned.length && !chapterOnly.length) body.append(el("p", "ck-fine", `No sermon preaches from or mentions ${ref.label} yet.`));
  box.hidden = false;
}

async function run() {
  const mine = ++token;
  writeState();
  const query = input.value.trim();
  const filters = {};
  for (const [key, select] of Object.entries(selects)) if (select.value) filters[key] = select.value;
  const active = query || Object.keys(filters).length;
  resultsEl.hidden = !active;
  renderTopics(query);
  renderRef(query, mine);
  recentEl.hidden = !!active;
  if (!active) return;

  const options = { filters };
  if (sortSelect.value || !query) options.sort = { date: sortSelect.value || "desc" };
  const search = await pagefind.search(query || null, options);
  if (mine !== token) return;
  current = search.results;
  shown = 0;
  listEl.replaceChildren();
  countEl.textContent = current.length
    ? `${current.length} sermon${current.length === 1 ? "" : "s"}`
    : "No sermons match. Try fewer words, or remove a filter.";
  await renderMore();
}

let timer;
const debounced = () => {
  clearTimeout(timer);
  timer = setTimeout(run, 200);
};

async function init() {
  $("ck-search-form").addEventListener("submit", (event) => event.preventDefault());
  readState();
  try {
    about = await (await fetch(`${base}assets/ck-search.json`)).json();
  } catch (err) {
    /* the words are still searched, without topics and references */
  }
  try {
    pagefind = await import(`${base}pagefind/pagefind.js`);
  } catch (err) {
    countEl.textContent = "Search index isn't available.";
    resultsEl.hidden = false;
    return;
  }
  await pagefind.options({ highlightParam: "highlight", excerptLength: 40 });
  await pagefind.init();
  const filters = await pagefind.filters();
  const wanted = Object.fromEntries(Object.entries(selects).map(([k, s]) => [k, s.value]));
  fillSelect(selects.topic, filters.topic, (a, b) => a.localeCompare(b));
  selects.topic.hidden = !Object.keys(filters.topic || {}).length;
  fillSelect(selects.speaker, filters.speaker, (a, b) => filters.speaker[b] - filters.speaker[a] || a.localeCompare(b));
  selects.speaker.hidden = Object.keys(filters.speaker || {}).length < 2;
  fillSelect(selects.book, filters.book, (a, b) => (BOOK_ORDER.indexOf(a) + 1 || 99) - (BOOK_ORDER.indexOf(b) + 1 || 99)); // "Topical" last
  fillSelect(selects.year, filters.year, (a, b) => b.localeCompare(a));
  // Restore selections from the URL now that the options exist.
  const p = new URLSearchParams(location.search);
  for (const [key, select] of Object.entries(selects)) select.value = p.get(key) || wanted[key] || "";

  input.addEventListener("input", debounced);
  for (const select of [...Object.values(selects), sortSelect]) select.addEventListener("change", run);
  moreBtn.addEventListener("click", renderMore);
  run();
}

if (input) init(); // with no sermon yet, there is nothing to search
