const DAY = 86400000;
const KEY = "piecemeal.gh.v1";
const { tracks, topics, phrases } = window.CATALOG;

const $view = document.querySelector("#view");
const $title = document.querySelector("#title");
const $kicker = document.querySelector("#kicker");

function load() {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || "null");
    if (raw && raw.cards && raw.weeks) return raw;
  } catch (_) {}
  return { cards: {}, weeks: {}, lastTopicId: null };
}
function save(state) {
  localStorage.setItem(KEY, JSON.stringify(state));
}
function weekKey(date) {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const day = d.getDay();
  d.setDate(d.getDate() + (day === 0 ? -6 : 1 - day));
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${m}-${dd}`;
}
function shiftWeek(key, n) {
  const [y, m, d] = key.split("-").map(Number);
  const dt = new Date(y, m - 1, d);
  dt.setDate(dt.getDate() + n * 7);
  return weekKey(dt);
}
function emptyWeek() {
  return { attempts: 0, nailed: 0, byTopic: {}, owned: {} };
}
function ensureWeek(state, now = Date.now()) {
  const key = weekKey(new Date(now));
  if (state.weeks[key]) return state;
  const owned = {};
  for (const topic of topics) owned[topic.id] = countOwned(state, topic.id);
  return { ...state, weeks: { ...state.weeks, [key]: { ...emptyWeek(), owned } } };
}
function isOwned(card) {
  return !!card && card.lastGrade === "nailed" && card.streak >= 2 && card.intervalDays >= 3;
}
function countOwned(state, topicId) {
  return phrases.filter((p) => p.topicId === topicId && isOwned(state.cards[p.id])).length;
}
function applyGrade(prev, grade, now) {
  const base = prev || { streak: 0, lapses: 0, intervalDays: 0, ease: 2.3, dueAt: now, lastGrade: null, nails: 0 };
  let { streak, lapses, intervalDays, ease, nails } = base;
  if (grade === "nailed") {
    streak += 1;
    nails += 1;
    intervalDays = streak === 1 ? 1 : streak === 2 ? 3 : Math.max(intervalDays + 1, Math.round(intervalDays * ease));
    ease = Math.min(2.8, ease + 0.08);
  } else if (grade === "shaky") {
    streak = 1;
    intervalDays = 1;
    ease = Math.max(1.4, ease - 0.12);
  } else {
    lapses += 1;
    streak = 0;
    intervalDays = 0;
    ease = Math.max(1.3, ease - 0.2);
  }
  return { streak, lapses, intervalDays, ease, nails, lastGrade: grade, dueAt: grade === "miss" ? now : now + intervalDays * DAY };
}
function recordGrade(state, phraseId, grade, now = Date.now()) {
  const phrase = phrases.find((p) => p.id === phraseId);
  if (!phrase) return state;
  const base = ensureWeek(state, now);
  const key = weekKey(new Date(now));
  const card = applyGrade(base.cards[phraseId], grade, now);
  const cards = { ...base.cards, [phraseId]: card };
  const next = { ...base, cards };
  const week = { ...base.weeks[key] };
  const topicPrev = week.byTopic[phrase.topicId] || { attempts: 0, nailed: 0 };
  week.attempts += 1;
  week.nailed += grade === "nailed" ? 1 : 0;
  week.byTopic = { ...week.byTopic, [phrase.topicId]: { attempts: topicPrev.attempts + 1, nailed: topicPrev.nailed + (grade === "nailed" ? 1 : 0) } };
  week.owned = { ...week.owned, [phrase.topicId]: countOwned(next, phrase.topicId) };
  return { ...next, lastTopicId: phrase.topicId, weeks: { ...base.weeks, [key]: week } };
}
function dueCount(state, topicId, now = Date.now()) {
  return phrases.filter((p) => p.topicId === topicId && (!(state.cards[p.id]) || state.cards[p.id].dueAt <= now)).length;
}
function queueFor(state, topicId, now = Date.now()) {
  const list = phrases.filter((p) => p.topicId === topicId);
  const unseen = list.filter((p) => !state.cards[p.id]);
  const due = list.filter((p) => state.cards[p.id] && state.cards[p.id].dueAt <= now);
  const rest = list.filter((p) => state.cards[p.id] && state.cards[p.id].dueAt > now);
  return [...unseen, ...due, ...rest].slice(0, 4);
}
function topicById(id) {
  return topics.find((t) => t.id === id);
}
function esc(s) {
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}
function fill(frame, word) {
  return frame.replace("{slot}", word);
}

let state = ensureWeek(load());
save(state);
let session = null;

function setChrome(kicker, title, tab) {
  $kicker.textContent = kicker;
  $title.textContent = title;
  document.querySelectorAll("#tabs a").forEach((a) => {
    a.setAttribute("aria-current", a.dataset.tab === tab ? "page" : "false");
  });
  document.querySelector(".tabs").hidden = tab === "practice";
  document.body.style.paddingBottom = tab === "practice" ? "24px" : "";
}

function renderToday() {
  setChrome("American English", "Piecemeal", "today");
  const now = Date.now();
  const focus = topicById(state.lastTopicId) || topics.find((t) => dueCount(state, t.id, now) > 0) || topics[0];
  const due = dueCount(state, focus.id, now);
  const owned = countOwned(state, focus.id);
  $view.innerHTML = `
    <div class="stack">
      <article class="card">
        <p class="kicker">${esc(tracks.find((t) => t.id === focus.track).title)}</p>
        <h2>${esc(focus.title)}</h2>
        <p>${esc(focus.blurb)}</p>
        <p class="meta" style="margin-top:8px">${due} due · ${owned}/8 owned</p>
        <div class="actions">
          <a class="btn" href="#/practice/${focus.id}">Practice 4 lines</a>
          <a class="quiet" href="#/topic/${focus.id}">Read the list</a>
        </div>
      </article>
      <article class="card">
        <h2>How a line sticks</h2>
        <p><strong>Sticky Scene.</strong> Picture the moment, then the line.</p>
        <p style="margin-top:8px"><strong>Slot Swap.</strong> Keep the chunk. Change one piece so it is about your week.</p>
        <p style="margin-top:8px"><strong>Beat the Fade.</strong> Say it with the line hidden. Nailed waits a day, then three, then longer. Only inside this topic.</p>
      </article>
      <article class="card">
        <h2>On your phone</h2>
        <p>This is the same kind of install as DE Daily. No Play Store.</p>
        <p class="note" style="margin-top:8px">Android Chrome: menu, then Install app. iPhone Safari: Share, then Add to Home Screen.</p>
      </article>
    </div>`;
}

function renderTopics() {
  setChrome("One topic at a time", "Topics", "topics");
  const now = Date.now();
  $view.innerHTML = tracks.map((track) => `
    <section class="group">
      <h3>${esc(track.title)}</h3>
      <div class="stack">
        ${topics.filter((t) => t.track === track.id).map((topic) => `
          <a class="row" href="#/topic/${topic.id}">
            <strong>${esc(topic.title)}</strong>
            <span>${esc(topic.blurb)}</span>
            <span style="display:block;margin-top:6px">${countOwned(state, topic.id)}/8 owned · ${dueCount(state, topic.id, now)} due</span>
          </a>`).join("")}
      </div>
    </section>`).join("");
}

function renderTopic(id) {
  const topic = topicById(id);
  if (!topic) return renderTopics();
  setChrome(topic.where, topic.title, "topics");
  const lines = phrases.filter((p) => p.topicId === id);
  $view.innerHTML = `
    <p>${esc(topic.blurb)}</p>
    <div class="actions">
      <a class="btn" href="#/practice/${id}?mode=piece">Practice 4 lines</a>
      <a class="quiet" href="#/practice/${id}?mode=fade">Beat the fade</a>
    </div>
    <div style="margin-top:8px">
      ${lines.map((p, i) => `
        <div class="line">
          <b>${i + 1}</b>
          <div>
            <div class="plain">${esc(p.plain)}</div>
            <div class="american">${esc(p.line)}</div>
          </div>
        </div>`).join("")}
    </div>`;
}

function startSession(id, mode) {
  const topic = topicById(id);
  if (!topic) return renderTopics();
  const items = queueFor(state, id).map((phrase) => ({ phrase, step: mode === "fade" ? "recall" : "scene", pick: phrase.slot.options[0] }));
  session = { topic, mode, items, index: 0, done: false };
  renderPractice();
}

function renderPractice() {
  if (!session) return;
  const { topic, items, index, done, mode } = session;
  setChrome(mode === "fade" ? "Beat the fade" : "Four lines", topic.title, "practice");
  if (done || index >= items.length) {
    session.done = true;
    const owned = countOwned(state, topic.id);
    $view.innerHTML = `
      <article class="card">
        <h2>That's the piece.</h2>
        <p>${owned}/8 owned in ${esc(topic.title)}. A line is owned after two nails, with the next review at least three days out.</p>
        <div class="actions">
          <a class="btn" href="#/topic/${topic.id}">Back to the list</a>
          <a class="quiet" href="#/week">Week</a>
        </div>
      </article>`;
    return;
  }
  const item = items[index];
  const p = item.phrase;
  const n = `${index + 1} of ${items.length}`;
  if (item.step === "scene") {
    $view.innerHTML = `
      <p class="meta">${n} · Sticky Scene</p>
      <p class="scene" style="margin-top:12px">${esc(p.scene)}</p>
      <p style="margin-top:12px">${esc(p.line)}</p>
      <p class="note" style="margin-top:8px">${esc(p.note)}</p>
      <div class="actions"><button class="btn" id="next">I can picture it</button></div>`;
    document.querySelector("#next").onclick = () => { item.step = "swap"; renderPractice(); };
    return;
  }
  if (item.step === "swap") {
    $view.innerHTML = `
      <p class="meta">${n} · Slot Swap</p>
      <p style="margin-top:10px">${esc(p.slot.hint)}</p>
      <div class="choices" style="margin-top:12px">
        ${p.slot.options.map((opt) => `<button class="quiet" data-opt="${esc(opt)}" aria-pressed="${opt === item.pick}">${esc(opt)}</button>`).join("")}
      </div>
      <p class="preview" style="margin-top:16px">${esc(fill(p.slot.frame, item.pick))}</p>
      <div class="actions"><button class="btn" id="next">Say it once</button></div>`;
    document.querySelectorAll("[data-opt]").forEach((btn) => {
      btn.onclick = () => { item.pick = btn.dataset.opt; renderPractice(); };
    });
    document.querySelector("#next").onclick = () => { item.step = "recall"; renderPractice(); };
    return;
  }
  $view.innerHTML = `
    <p class="meta">${n} · Beat the Fade</p>
    <p class="scene" style="margin-top:12px">${esc(p.cue)}</p>
    <p class="note" style="margin-top:8px">Say the American line out loud. Then grade yourself.</p>
    <div class="grades" style="margin-top:16px">
      <button class="btn" data-grade="nailed">Nailed</button>
      <button class="quiet" data-grade="shaky">Shaky</button>
      <button class="quiet" data-grade="miss">Missed</button>
    </div>
    <p style="margin-top:14px"><button class="ghost" id="peek">Show the line</button></p>
    <p id="peeked" hidden class="preview" style="margin-top:8px">${esc(p.line)}</p>`;
  document.querySelector("#peek").onclick = () => { document.querySelector("#peeked").hidden = false; };
  document.querySelectorAll("[data-grade]").forEach((btn) => {
    btn.onclick = () => {
      state = recordGrade(state, p.id, btn.dataset.grade);
      save(state);
      if (btn.dataset.grade === "miss" && mode === "fade") items.push({ phrase: p, step: "recall", pick: p.slot.options[0] });
      session.index += 1;
      renderPractice();
    };
  });
}

function pct(n, d) {
  if (!d) return 0;
  return Math.round((n / d) * 100);
}
function renderWeek() {
  setChrome("This week only", "Week", "week");
  state = ensureWeek(state);
  save(state);
  const key = weekKey(new Date());
  const prevKey = shiftWeek(key, -1);
  const week = state.weeks[key];
  const prev = state.weeks[prevKey];
  const recall = pct(week.nailed, week.attempts);
  const prevRecall = prev ? pct(prev.nailed, prev.attempts) : null;
  const delta = prevRecall == null ? "No earlier week yet." : `${recall - prevRecall >= 0 ? "+" : ""}${recall - prevRecall} pts vs last week`;
  $view.innerHTML = `
    <article class="card">
      <h2>${recall}%</h2>
      <p>${week.attempts} ${week.attempts === 1 ? "try" : "tries"} · ${week.nailed} nailed</p>
      <p class="note">${delta}</p>
      <div class="bar" style="margin-top:12px"><i style="width:${recall}%"></i></div>
    </article>
    <div class="stack">
      ${topics.map((topic) => {
        const row = week.byTopic[topic.id] || { attempts: 0, nailed: 0 };
        const owned = week.owned[topic.id] ?? countOwned(state, topic.id);
        const before = prev && prev.owned ? prev.owned[topic.id] || 0 : null;
        const change = before == null ? "" : `${owned - before >= 0 ? "+" : ""}${owned - before} owned`;
        return `<a class="row" href="#/topic/${topic.id}"><strong>${esc(topic.title)}</strong><span>${pct(row.nailed, row.attempts)}% recall · ${owned}/8 owned ${change}</span></a>`;
      }).join("")}
    </div>
    <div class="actions">
      <button class="quiet" id="export">Save a backup</button>
      <label class="quiet">Restore<input id="import" type="file" accept="application/json" hidden /></label>
    </div>
    <p class="note" style="margin-top:8px">Backup is a file on this phone. Clearing the browser clears practice unless you restore it.</p>`;
  document.querySelector("#export").onclick = () => {
    const blob = new Blob([JSON.stringify(state)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "piecemeal-progress.json";
    a.click();
  };
  document.querySelector("#import").onchange = async (event) => {
    const file = event.target.files && event.target.files[0];
    if (!file) return;
    try {
      const next = JSON.parse(await file.text());
      if (!next.cards || !next.weeks) throw new Error("bad");
      state = ensureWeek(next);
      save(state);
      renderWeek();
    } catch (_) {
      alert("That file is not a Piecemeal backup.");
    }
  };
}

function route() {
  const hash = location.hash.replace(/^#/, "") || "/";
  const [path, query] = hash.split("?");
  const parts = path.split("/").filter(Boolean);
  if (parts[0] === "topics") return renderTopics();
  if (parts[0] === "topic" && parts[1]) return renderTopic(parts[1]);
  if (parts[0] === "week") return renderWeek();
  if (parts[0] === "practice" && parts[1]) {
    const mode = new URLSearchParams(query || "").get("mode") === "fade" ? "fade" : "piece";
    if (!session || session.topic.id !== parts[1] || session.mode !== mode) startSession(parts[1], mode);
    else renderPractice();
    return;
  }
  session = null;
  renderToday();
}

window.addEventListener("hashchange", () => {
  if (!location.hash.startsWith("#/practice")) session = null;
  route();
});
if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("./sw.js").catch(() => {});
}
route();
