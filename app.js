"use strict";
// 子育て英語カード：日本語フレーズ → 英語の言い方を、間隔反復（忘れかけた頃に再出題）で覚える。
// 学習記録はこの端末の localStorage にだけ保存する（送信しない）。

const VERSION = "2026-11-30";
const KEY = "ek-state-v1";
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

let CARDS = [];
let S = { cards: {}, newPerDay: 5, newDay: -1, newCount: 0, cat: "全部" };
let queue = [];
let flipped = false;

function load() { try { const v = JSON.parse(localStorage.getItem(KEY)); if (v) S = Object.assign(S, v); } catch (e) {} }
function save() { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) {} }
function today() { const d = new Date(); return Math.floor((d.getTime() - d.getTimezoneOffset() * 60000) / 86400000); }

// ---- 出題の順番 ----
function inFilter(c) { return S.cat === "全部" || c.scene === S.cat; }
function newLeft() {
  if (S.newDay !== today()) { S.newDay = today(); S.newCount = 0; }
  return Math.max(0, S.newPerDay - S.newCount);
}
function buildQueue(extraNew = 0) {
  const t = today();
  const pool = CARDS.filter(inFilter);
  const due = pool.filter((c) => S.cards[c.id] && S.cards[c.id].due <= t).sort((a, b) => S.cards[a.id].due - S.cards[b.id].due);
  const fresh = pool.filter((c) => !S.cards[c.id]).slice(0, newLeft() + extraNew);
  queue = due.map((c) => c.id).concat(fresh.map((c) => c.id));
}
function rate(id, r) {
  const t = today();
  const st = S.cards[id];
  const s = st || { ivl: 0, reps: 0, lapses: 0, due: t };
  if (!st) S.newCount++;
  if (r === "again") { s.ivl = 0; s.lapses++; s.due = t; queue.splice(Math.min(3, queue.length), 0, id); }
  else if (r === "hard") { s.ivl = s.ivl ? Math.max(1, Math.round(s.ivl * 1.2)) : 1; s.due = t + s.ivl; }
  else { s.ivl = s.ivl ? Math.min(180, Math.round(s.ivl * 2.5)) : 3; s.due = t + s.ivl; }
  s.reps++;
  S.cards[id] = s;
  save();
}

// ---- 読み上げ（端末の音声合成。英語の声を優先して選ぶ） ----
function speak(text) {
  if (!("speechSynthesis" in window)) { alert("この端末は読み上げに対応していません"); return; }
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text.replace(/\s*\/\s*/g, ". "));
  u.lang = "en-US";
  u.rate = 0.9;
  const vs = speechSynthesis.getVoices().filter((v) => /^en[-_]US/i.test(v.lang));
  if (vs.length) u.voice = vs.find((v) => /samantha|google us|aria|jenny/i.test(v.name)) || vs[0];
  speechSynthesis.speak(u);
}
if ("speechSynthesis" in window) speechSynthesis.getVoices(); // 声の一覧を先に読み込ませる

// ---- 表示部品 ----
function phraseHTML(a, i, isAlt) {
  const tag = isAlt ? '<span class="badge alt">場面が違うとき</span>' : `<span class="badge rank">${i + 1}</span>`;
  return `<div class="phrase${isAlt ? " isalt" : ""}">`
    + `<div class="en">${tag}<span class="entext">${esc(a.en)}</span><button class="say" type="button" data-say="${esc(a.en)}" aria-label="読み上げ">🔊</button></div>`
    + (a.when ? `<div class="when">${esc(a.when)}</div>` : "")
    + (a.note ? `<div class="note">${esc(a.note)}</div>` : "")
    + `</div>`;
}
function answerHTML(c) {
  return (c.answers || []).map((a, i) => phraseHTML(a, i, false)).join("")
    + (c.alt || []).map((a, i) => phraseHTML(a, i, true)).join("");
}
function bindSay(root) {
  root.querySelectorAll("[data-say]").forEach((b) => b.onclick = (e) => { e.preventDefault(); e.stopPropagation(); speak(b.dataset.say); });
}

// ---- 学習画面 ----
function renderCounts() {
  const pool = CARDS.filter(inFilter);
  const learned = pool.filter((c) => S.cards[c.id]).length;
  const dueN = queue.filter((id) => S.cards[id]).length;
  $("#counts").innerHTML = `残り <b>${queue.length}</b> 枚（復習 ${dueN}・新規 ${queue.length - dueN}）／ 学習済み ${learned} / ${pool.length} 枚`;
}
function renderStage() {
  renderCounts();
  const id = queue[0];
  if (!id) {
    const pool = CARDS.filter(inFilter);
    const unseen = pool.filter((c) => !S.cards[c.id]).length;
    const next = pool.map((c) => S.cards[c.id]).filter(Boolean).map((s) => s.due).sort((a, b) => a - b)[0];
    const nextTxt = next != null ? `次の復習は${next - today() <= 0 ? "今日" : (next - today()) + "日後"}。` : "";
    $("#stage").innerHTML = `<div class="card done"><p><b>今日の分は終わりました。</b></p><p>${nextTxt}${unseen ? `まだ出ていないカードが ${unseen} 枚あります。` : ""}</p>`
      + (unseen ? `<button id="more" type="button">新しいカードをあと5枚</button>` : "") + `</div>`;
    const more = $("#more");
    if (more) more.onclick = () => { buildQueue(5); flipped = false; renderStage(); };
    return;
  }
  const c = CARDS.find((x) => x.id === id);
  const st = S.cards[id];
  const tag = st ? (st.lapses ? `復習（忘れた ${st.lapses}回）` : "復習") : "新規";
  let h = `<div class="card"><div class="crumb">${esc(c.scene)} ・ ${tag}</div><div class="title">${esc(c.ja)}</div>`;
  if (!flipped) {
    h += `<div class="ask">英語で言うと？（声に出してから）</div></div>`
      + `<div class="btns"><button class="show" id="show" type="button">答えを見る</button></div>`;
  } else {
    h += answerHTML(c) + `</div>`
      + `<div class="btns"><button class="again" data-r="again">忘れた<small>すぐ再出題</small></button>`
      + `<button class="hard" data-r="hard">あやふや<small>明日</small></button>`
      + `<button class="good" data-r="good">覚えた<small>${st && st.ivl ? Math.min(180, Math.round(st.ivl * 2.5)) : 3}日後</small></button></div>`;
  }
  $("#stage").innerHTML = h;
  bindSay($("#stage"));
  // カード自体をタップしても裏返る
  if (!flipped) {
    const flip = () => { flipped = true; renderStage(); };
    $("#show").onclick = flip;
    $("#stage .card").onclick = flip;
  } else document.querySelectorAll(".btns [data-r]").forEach((b) => b.onclick = () => {
    rate(id, b.dataset.r);
    queue.shift();
    flipped = false;
    renderStage();
    window.scrollTo({ top: 0 });
  });
}
function renderFilters() {
  const cats = ["全部"].concat([...new Set(CARDS.map((c) => c.scene))]);
  $("#cats").innerHTML = cats.length > 2 ? cats.map((g) => `<button data-c="${esc(g)}" class="${S.cat === g ? "on" : ""}">${esc(g)}</button>`).join("") : "";
  if (cats.length <= 2) S.cat = "全部";
  document.querySelectorAll("#cats button").forEach((b) => b.onclick = () => { S.cat = b.dataset.c; save(); renderFilters(); buildQueue(); flipped = false; renderStage(); });
}

// ---- 一覧・検索 ----
function norm(s) {
  return String(s ?? "").normalize("NFKC").toLowerCase().replace(/[ぁ-ゖ]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) + 0x60)).replace(/[’']/g, "'");
}
function renderList() {
  const words = norm($("#q").value).trim().split(/\s+/).filter(Boolean);
  const hay = (c) => norm([c.ja, c.scene, (c.aliases || []).join(" "), ...(c.answers || []).concat(c.alt || []).map((a) => a.en + " " + a.when)].join(" "));
  const hit = CARDS.filter((c) => words.every((w) => hay(c).includes(w)));
  let h = "", last = "";
  hit.forEach((c) => {
    if (c.scene !== last) { h += `<div class="scenehead">${esc(c.scene)}</div>`; last = c.scene; }
    h += `<details class="row"><summary><span class="nm">${esc(c.ja)}</span><span class="du">${esc((c.answers || [])[0]?.en || "")}</span></summary><div class="body">${answerHTML(c)}</div></details>`;
  });
  $("#rows").innerHTML = h || `<p class="crumb">該当なし</p>`;
  bindSay($("#rows"));
}

function renderSettings() {
  $("#newPerDay").value = String(S.newPerDay);
  const learned = Object.keys(S.cards).length;
  const mastered = Object.values(S.cards).filter((s) => s.ivl >= 21).length;
  $("#progress").textContent = `学習済み ${learned} / ${CARDS.length} 枚（うち3週間以上の間隔まで覚えた ${mastered} 枚）`;
}
function showTab(t) {
  document.querySelectorAll("#tabs button").forEach((b) => b.classList.toggle("on", b.dataset.tab === t));
  ["study", "list", "settings"].forEach((s) => $("#" + s).hidden = s !== t);
  if (t === "list") renderList();
  if (t === "settings") renderSettings();
  if (t === "study") { buildQueue(); flipped = false; renderStage(); }
  window.scrollTo({ top: 0 });
}

async function init() {
  load();
  $("#ver").textContent = `版 ${VERSION}`;
  try { CARDS = await (await fetch("data/cards.json")).json(); }
  catch (e) { $("#stage").innerHTML = `<div class="card">データを読み込めませんでした。電波のある所で一度開いてください。</div>`; return; }
  document.querySelectorAll("#tabs button").forEach((b) => b.onclick = () => showTab(b.dataset.tab));
  $("#q").oninput = renderList;
  $("#newPerDay").onchange = (e) => { S.newPerDay = Number(e.target.value); save(); renderSettings(); };
  $("#resetAll").onclick = () => { if (confirm("学習記録をすべて消して最初からやり直しますか？（元に戻せません）")) { S.cards = {}; S.newCount = 0; save(); renderSettings(); } };
  renderFilters();
  buildQueue();
  if (location.search.includes("flip")) flipped = true; // 表示確認用（?flip で答え面から開く）
  renderStage();
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
}
init();
