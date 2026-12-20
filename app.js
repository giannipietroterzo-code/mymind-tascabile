// MyMind tascabile · l'app del telefono. Stessa logica della pagina del Mac (contesto, nota, fonti indicate, strumenti),
// ma ogni chiamata a /api/… passa dal tunnel cifrato (tunnel.js). Solo modelli cloud: quelli locali stanno sul Mac.
"use strict";
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const fmt = (n, d = 1) => Number(n).toLocaleString("it-IT", { maximumFractionDigits: d, minimumFractionDigits: d });
const sizeTxt = (b) => b > 1e6 ? fmt(b / 1e6) + " MB" : Math.max(1, Math.round(b / 1e3)) + " kB";
const pref = Object.assign({ tema: "auto", web: false, modelli: {}, recenti: [] }, JSON.parse(localStorage.getItem("mmt.pref") || "{}"));
const savePref = () => localStorage.setItem("mmt.pref", JSON.stringify(pref));
function ago(t) {
  if (!t) return "";
  const s = Date.now() / 1000 - t;
  if (s < 60) return "adesso";
  if (s < 3600) return `${Math.round(s / 60)} min fa`;
  if (s < 86400) return `${Math.round(s / 3600)} h fa`;
  if (s < 86400 * 30) return `${Math.round(s / 86400)} g fa`;
  return new Date(t * 1000).toLocaleDateString("it-IT", { day: "numeric", month: "short" });
}
function onColor(hex) {
  const n = parseInt(String(hex).replace("#", ""), 16), r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  return (0.299 * r + 0.587 * g + 0.114 * b) > 165 ? "#141210" : "#ffffff";
}
const oggi = () => new Date().toLocaleString("it-IT", { weekday: "long", day: "numeric", month: "long", year: "numeric" }) + ", ore " + new Date().toLocaleTimeString("it-IT", { hour: "2-digit", minute: "2-digit" });
// Le chat durano giorni: ogni messaggio porta l'ora in cui è nato e il modello la vede tra parentesi quadre,
// così un «oggi» scritto martedì resta martedì anche se la domanda arriva sabato
const quando = (t) => new Date(t).toLocaleString("it-IT", { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });
const timbro = (m) => m.role === "user" && m.t ? `[${quando(m.t)}] ` : "";
const DATA_REGOLA = " La conversazione può andare avanti per giorni: ogni messaggio dell'utente porta tra parentesi quadre quando è stato scritto. "
  + "«Oggi», «stamattina», «ieri» dentro un messaggio vanno letti rispetto alla sua data, non a quella di adesso; per sapere che giorno è ora vale solo la data qui sopra. "
  + "Non mettere date tra parentesi quadre all'inizio delle tue risposte.";
// pressione lunga su un messaggio: quando è stato scritto, Copia, Elimina (il menu è in comune.js)
function tieniPremuto(el) {
  msgPremuto(el, {
    chat: () => A.chat,
    occupato: (i) => A.busy && i >= A.chat.messages.length - 1,
    salva: (chat) => salvaChat(chat),
    ridisegna: () => { if (A.chat && A.tab === "chat") disegnaThread(); },
    copia: (t) => { navigator.clipboard?.writeText(t); toast("Copiato"); },
    avviso: (t, annulla) => annulla ? avvisoAnnulla(t, annulla) : toast(t),
    modifica: (m) => { A.pins = (m.pins || []).map((p) => ({ ...p })); A.foto = []; disegnaComposer(); },
  });
}
// le fonti citate con @ restano nella frase: nel messaggio «@nome» diventa un'etichetta al suo posto
const reEsc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
// toglie dal testo i «@nome» di una fonte che hai tolto dal messaggio
const togliCitazione = (testo, nome) => testo.replace(new RegExp("\\s?@" + reEsc(nome) + "(?=\\s|$|[.,;:!?)])", "g"), "");
// ---------------------------------------------------------------- chat lunghe: compressione come fa Claude
// Oltre ~60k token di testo, i messaggi vecchi vanno al modello come riassunto (fatto una volta da Haiku e salvato nella
// chat); gli ultimi 20 restano interi. Tu continui a vedere tutta la chat; una riga segna fin dove il modello legge il riassunto.
const COMPRIMI = { soglia: 240000, coda: 20 };      // caratteri della parte non riassunta · messaggi tenuti interi
const REGOLA_RIASSUNTO = "\n\n## Riassunto della parte precedente di questa chat\n"
  + "(I messaggi più vecchi non li vedi: al loro posto c'è questo riassunto. Gli ultimi messaggi seguono interi; se ti manca un dettaglio, chiedilo.)\n";
function applicaTema() {
  const scuro = pref.tema === "dark" || (pref.tema === "auto" && matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.dataset.theme = scuro ? "dark" : "light";
  if (pref.stile === "tech") document.documentElement.dataset.stile = "tech"; else delete document.documentElement.dataset.stile;
  if (typeof tinta === "function") tinta(ultimaTinta);
}
const STILI = { atelier: ["Atelier", "avorio caldo, morbido"], tech: ["Tech", "grigi caldi, giallo ambra, angoli netti"] };
let ultimaTinta = "#c15f3c";
if (!STILI[pref.stile]) { pref.stile = "atelier"; }      // una preferenza rimasta da uno stile che non c'è più (il Mecha) rompeva il menu
applicaTema(); matchMedia("(prefers-color-scheme: dark)").addEventListener("change", applicaTema);

// ================================================================ foglio dal basso (scelte, conferme, anteprime)
// Ogni foglio aperto mette un passo nella cronologia, così il tasto Indietro di Android lo chiude. Chiudendolo da un
// bottone si torna indietro di quel passo, ma il «torna indietro» arriva dopo: se intanto si è aperto un altro foglio
// (Rinomina → «Nuovo nome», Togli → conferma), quel ritorno lo chiudeva subito. Ora il ritorno atteso si riconosce.
let popAtteso = false;
function sheet(html, cls = "") {
  $("sheet").className = "open " + cls; $("sheet").innerHTML = `<div class="grip"></div>${html}`;
  $("sheet-bg").className = "open";
  $("sheet-bg").onclick = closeSheet;
  if (!popAtteso && !history.state?.sheet) history.pushState({ sheet: 1 }, "");
  Finestra.apri($("sheet"));
  return $("sheet");
}
function closeSheet(fromPop) {
  if (!$("sheet").classList.contains("open")) return;
  $("sheet").className = ""; $("sheet-bg").className = ""; Finestra.chiudi($("sheet"));
  setTimeout(() => { if (!$("sheet").classList.contains("open")) $("sheet").innerHTML = ""; }, 260);
  if (fromPop !== true && history.state?.sheet) { popAtteso = true; history.back(); }
}
function ask(testo, ok = "Conferma", danger = false) {
  return new Promise((res) => {
    const s = sheet(`<p class="ask">${esc(testo)}</p><div class="row2"><button class="btn" data-no>Annulla</button><button class="btn ${danger ? "danger" : "main"}" data-yes>${esc(ok)}</button></div>`);
    let fatto = false;
    const end = (v) => { if (fatto) return; fatto = true; closeSheet(); res(v); };
    s.querySelector("[data-no]").onclick = () => end(false);
    s.querySelector("[data-yes]").onclick = () => end(true);
    $("sheet-bg").onclick = () => end(false);
  });
}

function chiediTesto(titolo, valore = "", ok = "OK") {
  return new Promise((res) => {
    const s = sheet(`<h3 class="sh">${esc(titolo)}</h3><input class="field" id="ctx" value="${esc(valore)}" autocomplete="off" enterkeyhint="done"><div class="row2"><button class="btn" data-no>Annulla</button><button class="btn main" data-yes>${esc(ok)}</button></div>`);
    let fatto = false;
    const end = (v) => { if (fatto) return; fatto = true; closeSheet(); res(v); };
    const inp = s.querySelector("#ctx"); setTimeout(() => { inp.focus(); inp.select(); }, 250);
    s.querySelector("[data-no]").onclick = () => end(null);
    s.querySelector("[data-yes]").onclick = () => end(inp.value.trim() || null);
    inp.onkeydown = (e) => { if (e.key === "Enter") end(inp.value.trim() || null); };
    $("sheet-bg").onclick = () => end(null);
  });
}

// ================================================================ immagini che arrivano dal tunnel
const blobs = new Map();
const coda = [];
let inVolo = 0;
function caricaImmagini(root = document) {
  root.querySelectorAll("img[data-src]:not([src])").forEach((img) => {
    const p = img.dataset.src;
    if (blobs.has(p)) { img.src = blobs.get(p); return; }
    coda.push(img);
  });
  pompa();
}
function pompa() {
  while (inVolo < 3 && coda.length) {
    const img = coda.shift(), p = img.dataset.src;
    if (blobs.has(p)) { img.src = blobs.get(p); continue; }
    inVolo++;
    Tunnel.blob(p).then((b) => { const u = URL.createObjectURL(b); blobs.set(p, u); document.querySelectorAll(`img[data-src="${CSS.escape(p)}"]`).forEach((i) => i.src = u); })
      .catch(() => img.classList.add("rotta")).finally(() => { inVolo--; pompa(); });
  }
}

// ================================================================ testo formattato (lo stesso della pagina del Mac)
// Formule LaTeX ($\rightarrow$, $m^2$, $\frac{a}{b}$, \( … \), $$ … $$): diventano simboli e apici veri, senza librerie
const TEX = { rightarrow: "→", to: "→", longrightarrow: "⟶", leftarrow: "←", gets: "←", Rightarrow: "⇒", implies: "⇒", Leftarrow: "⇐",
  leftrightarrow: "↔", Leftrightarrow: "⇔", iff: "⇔", uparrow: "↑", downarrow: "↓", mapsto: "↦", times: "×", cdot: "·", div: "÷", pm: "±",
  mp: "∓", approx: "≈", simeq: "≃", sim: "∼", equiv: "≡", neq: "≠", ne: "≠", le: "≤", leq: "≤", ge: "≥", geq: "≥", ll: "≪", gg: "≫",
  propto: "∝", infty: "∞", degree: "°", circ: "∘", partial: "∂", nabla: "∇", sum: "∑", prod: "∏", int: "∫", in: "∈", notin: "∉",
  subset: "⊂", cup: "∪", cap: "∩", forall: "∀", exists: "∃", neg: "¬", land: "∧", lor: "∨", ldots: "…", dots: "…", cdots: "⋯",
  checkmark: "✓", euro: "€", alpha: "α", beta: "β", gamma: "γ", delta: "δ", epsilon: "ε", varepsilon: "ε", eta: "η", theta: "θ",
  lambda: "λ", mu: "μ", pi: "π", rho: "ρ", sigma: "σ", tau: "τ", phi: "φ", varphi: "φ", omega: "ω", Gamma: "Γ", Delta: "Δ",
  Theta: "Θ", Lambda: "Λ", Pi: "Π", Sigma: "Σ", Phi: "Φ", Omega: "Ω", left: "", right: "", big: "", Big: "", displaystyle: "",
  quad: " ", qquad: "  ", ",": " ", ";": " ", ":": " ", "!": "", " ": " ", "%": "%", $: "$", "&amp;": "&", "#": "#", _: "_", "{": "{", "}": "}" };
// una formula $$ … $$ o \[ … \] su più righe: la riporto su una riga sola prima di dividere il testo in righe
const unisciFormule = (t) => t.replace(/\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\]/g, (m, a, b) => `$$${(a ?? b).replace(/\s*\n\s*/g, " ")}$$`);
const KW = new Set("function return const let var if else for while do switch case break continue class def import from export default async await new try catch finally throw in of is not and or True False None true false null undefined self this lambda with as elif pass yield interface type public private static void int float string bool fn mut struct impl use pub enum match package func echo then fi done local".split(" "));


// ================================================================ stato
const SPECIALI = {
  _libera: { id: "_libera", nome: "Chat libera", colore: "#c2a878", icona: "chat", sotto: "Senza fonti, domande al volo" },
};
const COLORI_FORNITORE = { Anthropic: "#c15f3c", Google: "#188038", Mistral: "#d98e04", DeepSeek: "#4d6bfe" };
const TIPO_IC = { pdf: "pdf", foto: "image", documento: "doc", testo: "file", altro: "file" };
const LAVORA = ["in coda", "leggo", "descrivo la foto", "calcolo i vettori", "do un nome"];
const WEB_RE = /\b(cerca|cercami|guarda|controlla)\b.{0,30}\b(web|internet|online|in rete)\b|\bsul web\b|\bnotizie\b/i;
// ---------------------------------------------------------------- versione e aggiornamento automatico
// strumenti/pubblica-tascabile.sh alza VERSIONE qui, in versione.json e in sw.js. L'app confronta la sua con quella pubblicata:
// se è bloccata si ricarica subito; se è aperta non ti chiede il PIN a metà lavoro, aspetta il prossimo blocco (o un tocco).
const VERSIONE = "1.88";
let nuovaVersione = null;
async function controllaVersione() {
  if (location.protocol !== "https:" && !/^localhost$|^127\./.test(location.hostname)) return;
  try {
    const r = await fetch(`${NATIVO.app ? NATIVO.sito : ""}versione.json?t=${Date.now()}`, { cache: "no-store" });
    const v = r.ok && (await r.json()).v;
    if (!v || v === VERSIONE || NATIVO.app && !piuNuova(v, VERSIONE)) return;
    nuovaVersione = v;
    if (!NATIVO.app && !A.sec && !Salvataggi.voci.size && sessionStorage.getItem("mmt-agg") !== v) return aggiorna();
    document.querySelectorAll(".ver").forEach(mostraVersione);
  } catch { /* senza rete: riprovo la prossima volta */ }
}
// nell'app Android i file stanno nell'APK: la versione nuova è un APK da scaricare (Android chiede di installarlo sopra)
const piuNuova = (a, b) => { const x = String(a).split(".").map(Number), y = String(b).split(".").map(Number); return x[0] !== y[0] ? x[0] > y[0] : (x[1] || 0) > (y[1] || 0); };
function aggiorna() {
  if (NATIVO.app) { toast("Scarico la versione " + nuovaVersione + ": poi tocca «Installa»"); location.href = NATIVO.apk; return; }
  if (sessionStorage.getItem("mmt-agg") === nuovaVersione) return;   // già provato: niente giri infiniti se la cache è indietro
  sessionStorage.setItem("mmt-agg", nuovaVersione);
  location.reload();
}
function mostraVersione(el) {
  el.classList.toggle("nuova", !!nuovaVersione);
  el.innerHTML = nuovaVersione ? `↻ ${esc(nuovaVersione)}` : `v${VERSIONE}`;
  el.title = nuovaVersione ? `Versione ${nuovaVersione} pronta: tocca per aggiornare (hai la ${VERSIONE})` : "";
  el.onclick = nuovaVersione ? () => { if (Salvataggi.voci.size) return toast("Prima finisco di salvare la chat sul Mac", true); if (!A.busy || confirm("Sta ancora rispondendo: aggiorno lo stesso?")) aggiorna(); } : null;
}
const versioneHtml = () => `<button class="ver"></button>`;
setInterval(controllaVersione, 15 * 60e3);
new MutationObserver(() => document.querySelectorAll(".ver:empty").forEach(mostraVersione)).observe(document.documentElement, { childList: true, subtree: true });

const A = {
  sec: null, srv: {}, wss: [], modelli: [], wid: null, tab: "chat", chats: [], chat: null, fonti: [], nota: null,
  busy: false, ctrl: null, pins: [], foto: [], filtro: "tutte", cerca: "", macOk: null, nascosto: 0,
};
const ws = () => A.wss.find((w) => w.id === A.wid) || SPECIALI[A.wid] || SPECIALI._libera;
const isSpecial = () => !!SPECIALI[A.wid];
const minfo = (name) => A.modelli.find((m) => m.name === name);
const shortName = (name) => minfo(name)?.nome || String(name || "").split("/")[1] || "Modello";
const pc = (name) => { const c = COLORI_FORNITORE[minfo(name)?.fornitore]; return c ? ` style="--pc:${c}"` : ""; };
function modello() {
  const scelte = [pref.modelli[A.wid], ws().modello, A.srv.modello_predefinito, A.modelli[0]?.name];
  return scelte.find((m) => m && minfo(m)) || "";
}
const notaAutoOn = (model) => A.srv.nota_auto !== false && !!minfo(model) && !isSpecial();
const api = (metodo, percorso, corpo, opts) => Tunnel.json(metodo, percorso, corpo, opts);
function tinta(colore) {
  const r = document.documentElement.style;
  ultimaTinta = colore;
  // nello stile Tech l'accento è sempre il giallo del foglio di stile: il colore del workspace resta sulla sua tessera
  if (pref.stile === "tech") { r.removeProperty("--ws"); r.removeProperty("--on-ws"); return; }
  r.setProperty("--ws", colore); r.setProperty("--on-ws", onColor(colore));
}

// ================================================================ abbinamento e PIN
function leggiAbbinamento() {
  if (!location.hash.startsWith("#mm=")) return null;
  const q = new URLSearchParams(location.hash.slice(1));
  history.replaceState(null, "", location.pathname);           // la chiave non resta nella cronologia
  const [canale, chiave] = (q.get("mm") || "").split(".");
  if (!/^mm-[\w-]{10,}$/.test(canale || "") || !/^[\w-]{40,}$/.test(chiave || "")) return null;
  const broker = {}; for (const k of ["h", "u", "p"]) if (q.get(k)) broker[k] = q.get(k);
  return { canale, chiave, broker, nome: q.get("n") || "Telefono", abbinato: Date.now() };
}
function pinPad({ titolo, sotto, onPin, extra = "" }) {
  let pin = "";
  $("app").innerHTML = `<div class="lock">
    <div class="lock-top"><div class="logo-big">${LOGO}</div><h1>${titolo}${titolo === "MyMind" ? versioneHtml() : ""}</h1><p id="pinSub">${sotto}</p></div>
    <div class="dots" id="dots">${"<i></i>".repeat(6)}</div>
    <div class="pad">${[1, 2, 3, 4, 5, 6, 7, 8, 9, "", 0, "⌫"].map((k) => k === "" ? "<span></span>" : `<button data-k="${k}">${k === "⌫" ? svg("left") : k}</button>`).join("")}</div>
    ${extra}</div>`;
  const dots = () => $("dots").querySelectorAll("i").forEach((d, i) => d.classList.toggle("on", i < pin.length));
  // su un PC il PIN si scrive anche dalla tastiera (finché questa schermata è quella in vista)
  const pad = $("app").querySelector(".pad"), tasti = (e) => {
    if (!pad.isConnected) return document.removeEventListener("keydown", tasti);
    if (e.target.closest?.("input, textarea") || e.metaKey || e.ctrlKey || e.altKey) return;
    const k = /^\d$/.test(e.key) ? e.key : e.key === "Backspace" ? "⌫" : ""; if (!k) return;
    e.preventDefault(); pad.querySelector(`[data-k="${k}"]`)?.click();
  };
  document.addEventListener("keydown", tasti);
  $("app").querySelectorAll("[data-k]").forEach((b) => b.onclick = async () => {
    if (b.dataset.k === "⌫") pin = pin.slice(0, -1);
    else if (pin.length < 6) pin += b.dataset.k;
    dots(); navigator.vibrate?.(8);
    if (pin.length === 6) {
      $("dots").classList.add("busy");
      const p = pin; pin = "";
      try { await onPin(p); } catch (e) {
        $("dots").classList.remove("busy"); $("dots").classList.add("shake"); navigator.vibrate?.([30, 40, 30]);
        $("pinSub").textContent = e.message; $("pinSub").classList.add("bad");
        setTimeout(() => { $("dots")?.classList.remove("shake"); dots(); }, 450);
      }
    }
  });
}
function creaPin(segreto) {
  pinPad({ titolo: "Scegli un PIN", sotto: `Abbino «${esc(segreto.nome)}». Il PIN chiude la chiave su questo dispositivo: senza, MyMind non si apre.`,
    onPin: async (p1) => {
      pinPad({ titolo: "Ripetilo", sotto: "Lo stesso PIN, per sicurezza.", onPin: async (p2) => {
        if (p1 !== p2) { creaPin(segreto); toast("I due PIN non coincidono: rifallo", true); return; }
        await Cassa.chiudi(p1, segreto);
        await Busta.svuota(); await Busta.prepara(p1, segreto).catch(() => {});      // abbinamento nuovo: chiavi nuove
        await entra(segreto);
        toast(segreto.pc ? "PC collegato" : "Telefono abbinato");
      } });
    } });
}
function sblocca() {
  const c = Cassa.c();
  pinPad({ titolo: "MyMind", sotto: `${esc(c?.nome || "Telefono")} · inserisci il PIN`, onPin: async (p) => {
      const sec = await Cassa.apri(p);
      if (sec.scade && sec.scade * 1000 < Date.now()) { Cassa.cancella(); Busta.svuota(); nessunAbbinamento(); toast("L'accesso a tempo di questo dispositivo è scaduto: serve un codice nuovo", true); return; }
      await Busta.prepara(p, sec).catch(() => {}); entra(sec);
    },
    extra: `${Busta.pronta() ? `<button class="lock-an" id="lockAnnota">${svg("edit")}<span><b>Annota senza sbloccare</b><small class="in-attesa"></small></span>${svg("mic")}</button>` : ""}<button class="link" id="dimentica">Ho dimenticato il PIN</button>` });
  if ($("lockAnnota")) { $("lockAnnota").onclick = (e) => annotaSheet({ detta: !!e.target.closest("svg:last-child") }); dipingiAttesa(); }
  $("dimentica").onclick = async () => {
    if (await ask("Senza PIN la chiave non si recupera: cancello l'abbinamento e lo rifai dal Mac (Impostazioni → Telefono, ovunque)." + await inAttesaAvviso(), "Cancella", true)) { Cassa.cancella(); Busta.svuota(); avvio(); }
  };
}
// Il QR apre la pagina in Chrome. Su Android si può continuare qui oppure passare la chiave all'app MyMind: il link
// mymind://abbina resta sul telefono (Chrome lo consegna all'app); se l'app non c'è, Chrome apre la pagina per scaricarla.
function sceltaApp(segreto) {
  const q = new URLSearchParams({ mm: segreto.canale + "." + segreto.chiave, n: segreto.nome });
  for (const k of ["h", "u", "p"]) if (segreto.broker?.[k]) q.set(k, segreto.broker[k]);
  const rilascio = "https://github.com/giannipietroterzo-code/mymind-tascabile/releases/latest";
  const intento = `intent://abbina?${q}#Intent;scheme=mymind;package=${NATIVO.pacchetto};S.browser_fallback_url=${encodeURIComponent(rilascio)};end`;
  $("app").innerHTML = `<div class="lock intro">
    <div class="lock-top"><div class="logo-big">${LOGO}</div><h1>Abbino «${esc(segreto.nome)}»</h1><p>Dove vuoi usare MyMind su questo telefono?</p></div>
    <div class="scelta-app">
      <a class="btn main" id="vaiApp" href="${esc(intento)}">${svg("phone")}Apri nell'app MyMind</a>
      <small>L'app ascolta sul telefono, senza rete, e capisce meglio. Se non l'hai, si apre la pagina per scaricarla: installala e inquadra di nuovo il QR.</small>
      <button class="btn" id="restaQui">Continua qui nel browser</button>
    </div></div>`;
  $("restaQui").onclick = () => creaPin(segreto);
}
// Nell'app: un pulsante solo, che apre il lettore di QR. Il QR del Mac è il link della pagina con la chiave dopo #mm=:
// la metto nell'indirizzo e riparto, come se il link si fosse aperto qui.
function abbinaNellApp() {
  $("app").innerHTML = `<div class="lock intro">
    <div class="lock-top"><div class="logo-big">${LOGO}</div><h1>MyMind</h1><p>Il tuo secondo cervello, dal telefono, ovunque sei. Cifrato dal telefono al Mac.</p></div>
    <div class="scelta-app">
      <p class="passo">Sul Mac apri MyMind → <b>Impostazioni</b> → <b>Telefono, ovunque</b> → <b>Abbina un telefono</b>.</p>
      <button class="btn main" id="inquadra">${svg("camera")}Inquadra il QR</button>
      <small id="inqMsg">Poi scegli un PIN: chiude la chiave dentro l'app.</small>
    </div></div>`;
  $("inquadra").onclick = async () => {
    const msg = $("inqMsg");
    try {
      const t = await NATIVO.inquadra(), i = t.indexOf("#mm=");
      if (i < 0) { msg.textContent = "Questo QR non è quello di MyMind: sul Mac apri Abbina un telefono."; msg.className = "bad"; return; }
      history.replaceState(null, "", location.pathname + t.slice(i));
      avvio();
    } catch (e) {
      if (/annullato/.test(e?.message || e)) return;
      msg.textContent = "Il lettore di QR non parte (" + (e?.message || e) + "). Riprova tra un momento: la prima volta Android lo scarica.";
      msg.className = "bad";
    }
  };
}
function nessunAbbinamento() {
  if (NATIVO.app && NATIVO.Scanner) return abbinaNellApp();
  $("app").innerHTML = `<div class="lock intro">
    <div class="lock-top"><div class="logo-big">${LOGO}</div><h1>MyMind tascabile</h1><p>Il tuo secondo cervello, dal telefono, ovunque sei. Cifrato dal telefono al Mac: chi sta in mezzo vede solo byte a caso.</p></div>
    <ol class="how"><li><span>1</span><div><b>Sul Mac</b> apri MyMind → Impostazioni → <b>Telefono, ovunque</b> → Abbina un telefono.</div></li>
      <li><span>2</span><div><b>Inquadra il QR</b> con la fotocamera di questo telefono${NATIVO.app ? ": si apre il browser, tocca <b>Apri nell'app MyMind</b>" : ""}.</div></li>
      <li><span>3</span><div><b>Scegli un PIN</b>${NATIVO.app ? ": chiude la chiave dentro l'app." : " e installa l'app dal menu del browser («Aggiungi a schermata Home»)."}</div></li></ol>
    <form class="codice-box" id="codForm"${NATIVO.app ? " hidden" : ""}><b>${svg("laptop")}Sei su un PC? Entra con un codice</b>
      <small>Fallo dal telefono già abbinato (menu → <b>Collega un PC</b>) o dal Mac. Vale 10 minuti, una volta sola.</small>
      <div><input id="codIn" placeholder="XXXX-XXXX-XXXX" autocomplete="off" autocapitalize="characters" spellcheck="false" maxlength="14" inputmode="text"><button class="main" id="codVai">Entra</button></div>
      <p id="codMsg"></p></form></div>`;
  const inp = $("codIn"), msg = $("codMsg");
  inp.oninput = () => { const v = inp.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 12); inp.value = v.replace(/(.{4})(?=.)/g, "$1-"); msg.textContent = ""; msg.className = ""; };
  $("codForm").onsubmit = async (e) => {
    e.preventDefault();
    const codice = inp.value.replace(/-/g, "");
    if (codice.length !== 12) { msg.textContent = "Il codice ha 12 caratteri."; msg.className = "bad"; return; }
    $("codVai").disabled = true; msg.className = ""; msg.innerHTML = '<span class="spin"></span> Cerco il Mac…';
    try { creaPin(await riscattaCodice(codice)); }
    catch (err) { Tunnel.ferma(); if ($("codVai")) { $("codVai").disabled = false; msg.textContent = err.message; msg.className = "bad"; } }
  };
}
// Dal codice si ricavano un canale e una chiave provvisori (lo stesso conto lo fa il Mac): lì si chiede una cosa sola, la
// chiave vera di questo dispositivo, che arriva cifrata. Poi il canale provvisorio si butta.
async function riscattaCodice(codice) {
  const base = await crypto.subtle.importKey("raw", enc.encode(codice), "PBKDF2", false, ["deriveBits"]);
  const d = new Uint8Array(await crypto.subtle.deriveBits({ name: "PBKDF2", salt: enc.encode("mymind-invito-v1"), iterations: 600000, hash: "SHA-256" }, base, 384));
  const u = (x) => b64(x).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  await Tunnel.avvia({ canale: "mi-" + u(d.subarray(0, 16)), chiave: u(d.subarray(16)), broker: {} });
  const ua = navigator.userAgent, dove = /Windows/.test(ua) ? "Windows" : /Android/.test(ua) ? "Android" : /iPhone|iPad/.test(ua) ? "iPhone" : /Mac/.test(ua) ? "Mac" : /Linux/.test(ua) ? "Linux" : "";
  const con = /Edg\//.test(ua) ? "Edge" : /Firefox/.test(ua) ? "Firefox" : /Chrome/.test(ua) ? "Chrome" : /Safari/.test(ua) ? "Safari" : "";
  let r;
  try { r = await Tunnel.json("POST", "tascabile/riscatta", { nome: ["PC", dove, con && "· " + con].filter(Boolean).join(" ") }, { attesa: 12e3 }); }
  catch (e) { throw new Error(/non risponde|collegarmi/.test(e.message) ? "Nessuna risposta: il codice è sbagliato o scaduto, oppure il Mac è spento." : e.message); }
  finally { Tunnel.ferma(); }
  if (!r.canale || !r.chiave) throw new Error("risposta del Mac non valida");
  return { canale: r.canale, chiave: r.chiave, broker: r.broker || {}, nome: r.nome || "PC", pc: true, scade: r.scade || null, abbinato: Date.now() };
}
// Dal telefono già abbinato: un codice per far entrare un PC, senza essere davanti al Mac.
function collegaPc() {
  const s = sheet(`<div class="pc-sh"><h3>${svg("laptop")}Collega un PC</h3>
    <p>Sul PC apri <b>${esc(location.host + location.pathname)}</b> e scrivi il codice che ti do. Passa dallo stesso canale cifrato del telefono.</p>
    <div class="pc-scelta"><button data-ore="12"><b>Non è mio</b><small>L'accesso scade da solo dopo 12 ore</small></button><button data-ore="0"><b>È un mio PC</b><small>Resta collegato finché non lo revochi dal Mac</small></button></div></div>`);
  s.querySelectorAll("[data-ore]").forEach((b) => b.onclick = async () => {
    const ore = +b.dataset.ore; s.querySelector(".pc-scelta").innerHTML = '<p class="vuoto"><span class="spin"></span></p>';
    let r; try { r = await api("POST", "tascabile/invito", { ore }); } catch (e) { closeSheet(); toast(e.message, true); return; }
    const box = s.querySelector(".pc-sh");
    box.innerHTML = `<h3>${svg("laptop")}Scrivilo sul PC</h3><div class="pc-codice">${esc(r.codice)}</div>
      <p id="pcResta"></p><p class="pc-nota">${ore ? "L'accesso di quel PC scade dopo " + ore + " ore." : "Quel PC resta collegato: lo revochi dal Mac, in Impostazioni → Telefono, ovunque."} Sul PC verrà chiesto anche un PIN.</p>`;
    const tic = setInterval(() => {
      const el = s.querySelector("#pcResta"); if (!el || !el.isConnected) return clearInterval(tic);
      const resta = Math.round(r.scade - Date.now() / 1000);
      el.textContent = resta > 0 ? `Vale ancora ${Math.floor(resta / 60)}:${String(resta % 60).padStart(2, "0")}, una volta sola.` : "Scaduto: fanne un altro.";
      if (resta <= 0) { s.querySelector(".pc-codice")?.classList.add("scaduto"); clearInterval(tic); }
    }, 500);
  });
}
async function entra(segreto) {
  A.sec = segreto; ricordaSblocco();
  Tunnel.onStato = (s) => { A.statoTunnel = s; dipingiStato(); };
  await Tunnel.avvia(segreto);
  history.replaceState({ v: "home" }, "");
  A.wid = null; casa();
  carica();
}
async function carica(zitto) {
  try {
    const [wss, srv, modelli] = await Promise.all([api("GET", "workspace"), api("GET", "impostazioni").catch(() => ({})), api("GET", "openrouter/modelli").catch(() => [])]);
    A.wss = wss.sort((a, b) => (b.nota_agg || b.creato || 0) - (a.nota_agg || a.creato || 0)); A.srv = srv; A.modelli = modelli; A.macOk = Date.now();
    for (const id of Object.keys(SPECIALI)) api("GET", `workspace/${id}`).then((m) => { if (m.modello) SPECIALI[id].modello = m.modello; }).catch(() => {});
  } catch (e) { A.macOk = 0; A.macErr = e.message; }
  if (!A.wid && !(zitto && $("sheet").classList.contains("open"))) casa(); else dipingiStato();
  if (A.macOk && !zitto) { condivisoInArrivo().then((c) => { if (c) annotaSheet(c); caricaAvvisi(); }); caricaPosta(); svuotaCoda(); }
  dipingiAttesa();
}
function dipingiStato() {
  const el = $("stato"); if (!el) return;
  const s = A.statoTunnel;
  const [cls, txt] = s !== "collegato" ? ["off", s === "collego" ? "collego…" : "fuori linea"]
    : A.macOk ? ["on", "Mac in linea"] : A.macOk === 0 ? ["bad", "il Mac non risponde"] : ["off", "chiedo al Mac…"];
  el.className = "stato " + cls; el.innerHTML = `<i></i><span>${txt}</span>`; el.title = txt;
}
function blocca() {
  if (nuovaVersione && !Salvataggi.voci.size && !NATIVO.app) return aggiorna();   // è il momento giusto per la versione nuova, ma non con una chat da salvare
  Tunnel.ferma(); Ricordo.dimentica(); A.sec = null; A.chat = null; A.wid = null; minoVia(); Bozze.voci = {};      // le bozze restano chiuse, si riaprono col PIN
 
  $("sheet").className = ""; $("sheet-bg").className = ""; $("sheet").innerHTML = "";   // niente fogli aperti sopra la schermata di blocco
  blobs.forEach((u) => URL.revokeObjectURL(u)); blobs.clear();
  sblocca();
}
// Quanto resta sbloccata senza usarla prima di richiedere il PIN: lo scegli in menu → «Chiedi il PIN» (pref.pinMin, in
// minuti; 0 = solo quando la blocchi tu). Vale anche se chiudi l'app o il telefono la ferma (Ricordo, in tunnel.js).
// Un PC entrato con un codice a tempo non è tuo: lì resta mezz'ora e niente ricordo.
const PIN_SCELTE = [[5, "Dopo 5 minuti", "Come prima: il più prudente"], [60, "Dopo un'ora", ""], [1440, "Dopo un giorno", ""],
  [10080, "Dopo una settimana", "Basta il blocco schermo del telefono, quasi sempre"], [0, "Mai", "Solo quando premi «Blocca adesso»"]];
const pinMin = () => A.sec?.scade ? 30 : pref.pinMin ?? (A.sec?.pc ? 240 : 10080);
const pinNome = () => (PIN_SCELTE.find(([m]) => m === pinMin()) || [0, `Dopo ${pinMin()} minuti`])[1];
const riposoMax = () => pinMin() ? pinMin() * 60e3 : Infinity;
function ricordaSblocco() {
  if (!A.sec || A.sec.scade) return Ricordo.dimentica();
  Ricordo.ricorda(A.sec, pinMin() * 60e3).catch(() => {});
}
// dopo quel tempo in sottofondo l'app si richiude: chi prende il dispositivo sbloccato non trova MyMind aperto
document.addEventListener("visibilitychange", () => {
  if (document.hidden) { A.nascosto = Date.now(); if (A.sec) Ricordo.rinnova(); return; }
  if (A.sec && A.nascosto && Date.now() - A.nascosto > riposoMax() && !A.busy) blocca();
  controllaVersione();
  Salvataggi.riprova(); ricaricaChats();
});

// ================================================================ casa: i workspace
function tile(w) { return `<span class="tile" style="--c:${esc(w.colore)}">${svg(SPECIALI[w.id] ? w.icona : "ws_" + w.icona)}</span>`; }
function casa() {
  A.wid = null; A.chat = null; tinta("#c15f3c");
  const err = A.macOk === 0 ? `<div class="banner bad">${svg("power")}<div><b>Il Mac non risponde.</b> ${esc(A.macErr || "")} Deve essere acceso, sveglio e con MyMind avviato.<button class="btn sm" id="riprova">Riprova</button></div></div>` : "";
  $("app").innerHTML = `<div class="home">
    <header class="top"><div class="brand">${LOGO}<b>MyMind</b>${versioneHtml()}</div><span id="stato" class="stato"></span><button class="ib campana" id="avvisiBtn" aria-label="Da ricordare">${svg("bell")}<i id="avvisiN"></i></button><button class="ib" id="menu">${svg("dots")}</button></header>
    <section class="hero">
      <form class="askall" id="askall"><span class="mino-av">${LOGO}</span><input id="askq" placeholder="Di' o chiedi qualcosa a Mino…" enterkeyhint="send" autocomplete="off"><button class="ib main" aria-label="Chiedi">${svg("up")}</button></form>
      <button class="annota" id="annota"><span class="ic">${svg("edit")}</span><span class="tx"><b>Annota al volo</b><small>Un pensiero, una misura, una foto: lo metto io al posto giusto</small></span><span class="mic" id="annotaMic">${svg("mic")}</span></button>
      <button class="in-attesa" hidden></button>
      <div class="duo"><button id="sapereBtn">${svg("search")}Tutto su…</button><button id="diarioBtn">${svg("ws_calendario")}Diario</button></div></section>
    ${err}
    <div id="posta"></div>
    <div class="lab">I tuoi workspace</div>
    <div class="grid">${A.wss.length ? A.wss.map((w) => `<button class="card" data-ws="${esc(w.id)}" style="--c:${esc(w.colore)}">${tile(w)}<b>${esc(w.nome)}</b><small>${w.fonti || 0} fonti${w.nota_agg ? ` · nota ${ago(w.nota_agg)}` : ""}</small></button>`).join("")
      : A.macOk ? "" : '<div class="card sk"></div><div class="card sk"></div><div class="card sk"></div><div class="card sk"></div>'}${A.macOk ? `<button class="card nuovo" id="nuovoWs">${svg("plus")}<b>Nuovo workspace</b><small>Nome, icona e colore</small></button>` : ""}</div>
    <div class="specials">${Object.values(SPECIALI).map((w) => `<button class="row-ws" data-ws="${w.id}">${tile(w)}<span><b>${w.nome}</b><small>${w.sotto}</small></span>${svg("right")}</button>`).join("")}</div>
    <footer class="foot-home">${svg("key")}Cifrato dal telefono al Mac · ${esc(A.sec?.nome || "")}</footer></div>`;
  dipingiStato();
  $("app").querySelectorAll("[data-ws]").forEach((b) => b.onclick = () => apriWs(b.dataset.ws));
  $("askall").onsubmit = (e) => { e.preventDefault(); const q = $("askq").value.trim(); if (!q) return; $("askq").value = ""; $("askq").blur(); minoVoceApri(false, q); };
  minoBottone();
  $("menu").onclick = menu;
  $("annota").onclick = (e) => annotaSheet({ detta: !!e.target.closest("#annotaMic") });   // sul microfono: parte già in ascolto
  dipingiPosta(); dipingiAttesa();
  $("sapereBtn").onclick = () => sapereSheet(); $("diarioBtn").onclick = () => diarioSheet();
  $("avvisiBtn").onclick = () => mostraAvvisi(true);
  dipingiAvvisi();
  if ($("nuovoWs")) $("nuovoWs").onclick = nuovoWorkspace;
  if ($("riprova")) $("riprova").onclick = () => { A.macOk = null; casa(); carica(); };
}
// nuovo workspace dal telefono: come sul Mac, nome, icona e colore; poi si apre sulle fonti per aggiungere le prime
function nuovoWorkspace() {
  const st = { nome: "", icona: "foglia", colore: WS_COLORS[Math.floor(Math.random() * WS_COLORS.length)] };
  const s = sheet(`<div class="nws">
    <div class="nws-prev" style="--c:${st.colore}"><span class="tile" style="--c:${st.colore}">${svg("ws_" + st.icona)}</span><b>Nuovo workspace</b></div>
    <input class="field" id="nwsNome" placeholder="Nome, es. Raccolta olive" maxlength="60" autocomplete="off" enterkeyhint="done">
    <div class="lab">Icona</div><div class="nws-ic">${WS_ICONS.map((i) => `<button data-i="${i}" class="${i === st.icona ? "on" : ""}">${svg("ws_" + i)}</button>`).join("")}</div>
    <div class="lab">Colore</div><div class="nws-col">${WS_COLORS.map((c) => `<button data-c="${c}" class="${c === st.colore ? "on" : ""}" style="--c:${c}"></button>`).join("")}</div>
    <button class="btn main" id="nwsCrea">${svg("plus")}Crea workspace</button></div>`, "alto");
  const prev = () => {
    const p = s.querySelector(".nws-prev"); p.style.setProperty("--c", st.colore);
    p.querySelector(".tile").style.setProperty("--c", st.colore); p.querySelector(".tile").innerHTML = svg("ws_" + st.icona);
    p.querySelector("b").textContent = st.nome.trim() || "Nuovo workspace";
    s.querySelectorAll("[data-i]").forEach((b) => b.classList.toggle("on", b.dataset.i === st.icona));
    s.querySelectorAll("[data-c]").forEach((b) => b.classList.toggle("on", b.dataset.c === st.colore));
    s.style.setProperty("--ws", st.colore);
  };
  const nome = s.querySelector("#nwsNome");
  nome.oninput = () => { st.nome = nome.value; prev(); };
  s.querySelectorAll("[data-i]").forEach((b) => b.onclick = () => { st.icona = b.dataset.i; prev(); });
  s.querySelectorAll("[data-c]").forEach((b) => b.onclick = () => { st.colore = b.dataset.c; prev(); });
  prev(); setTimeout(() => nome.focus(), 280);
  s.querySelector("#nwsCrea").onclick = async () => {
    if (!st.nome.trim()) { toast("Dai un nome al workspace", true); nome.focus(); return; }
    const b = s.querySelector("#nwsCrea"); b.disabled = true; b.textContent = "Creo…";
    try {
      const m = await api("POST", "workspace", { nome: st.nome.trim(), icona: st.icona, colore: st.colore, modello: A.srv?.modello_predefinito || "" });
      closeSheet(); await carica();
      apriWs(m.id, "fonti"); toast(`«${m.nome}» creato: aggiungi le prime fonti`);
    } catch (e) { b.disabled = false; b.innerHTML = svg("plus") + "Crea workspace"; toast(e.message, true); }
  };
}
// ================================================================ la busta: annotare senza sbloccare
// Per annotare non serve il PIN. L'appunto viene chiuso con una chiave pubblica (RSA-OAEP + AES-GCM) che sta in chiaro sul
// telefono; la chiave privata, l'unica che lo riapre, sta nella cassaforte sotto il PIN. Chi prende il telefono vede solo
// byte a caso. Al primo sblocco gli appunti in attesa partono verso il Mac. La stessa coda regge anche i salvataggi a
// telefono sbloccato: «Salva» chiude subito, e se il Mac non risponde l'appunto aspetta qui invece di perdersi.
const Busta = {
  PUB: "mmt.busta.pub",
  pronta() { return !!localStorage.getItem(this.PUB) && "caches" in window && !!crypto.subtle; },
  async prepara(pin, segreto) {                       // a ogni sblocco: se manca la coppia di chiavi la crea e richiude la cassaforte
    if (segreto.busta && localStorage.getItem(this.PUB)) return;
    const k = await crypto.subtle.generateKey({ name: "RSA-OAEP", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" }, true, ["encrypt", "decrypt"]);
    segreto.busta = await crypto.subtle.exportKey("jwk", k.privateKey);
    localStorage.setItem(this.PUB, JSON.stringify(await crypto.subtle.exportKey("jwk", k.publicKey)));
    await Cassa.chiudi(pin, segreto);
  },
  async sigilla(obj) {                                // → byte che si riaprono solo col PIN
    const pub = await crypto.subtle.importKey("jwk", JSON.parse(localStorage.getItem(this.PUB)), { name: "RSA-OAEP", hash: "SHA-256" }, false, ["encrypt"]);
    const k = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, true, ["encrypt"]), iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, k, enc.encode(JSON.stringify(obj))));
    const kk = new Uint8Array(await crypto.subtle.encrypt({ name: "RSA-OAEP" }, pub, await crypto.subtle.exportKey("raw", k)));
    const u = new Uint8Array(2 + kk.length + 12 + ct.length);
    u.set([kk.length >> 8, kk.length & 255]); u.set(kk, 2); u.set(iv, 2 + kk.length); u.set(ct, 14 + kk.length);
    return u;
  },
  async dissigilla(dati, segreto) {
    const priv = await crypto.subtle.importKey("jwk", segreto.busta, { name: "RSA-OAEP", hash: "SHA-256" }, false, ["decrypt"]);
    const u = new Uint8Array(dati), n = u[0] << 8 | u[1];
    const raw = await crypto.subtle.decrypt({ name: "RSA-OAEP" }, priv, u.subarray(2, 2 + n));
    const k = await crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["decrypt"]);
    return JSON.parse(dec.decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: u.subarray(2 + n, 14 + n) }, k, u.subarray(14 + n))));
  },
  // l'id nasce qui e non cambia più: riscrivere una voce (quando un pezzo è arrivato) la lascia al suo posto, e al Mac fa da nome dell'invio
  async chiudi(obj, id = Date.now() + "-" + rid()) {
    await (await caches.open("mmt-busta")).put(id, new Response(new Blob([await this.sigilla(obj)])));
    return id;
  },
  async quante() { try { return (await (await caches.open("mmt-busta")).keys()).length; } catch { return 0; } },
  // → [{ id, obj }] in ordine di arrivo. Aprire non cancella mai niente: una voce che non si riesce a leggere adesso si salta
  // (la prossima volta ci si riprova); una chiusa con la chiave di un abbinamento rifatto torna come { id, chiusa: true }.
  async apri(segreto) {
    if (!segreto?.busta) return [];
    const c = await caches.open("mmt-busta"), out = [];
    for (const req of await c.keys()) {
      const id = decodeURIComponent(new URL(req.url).pathname.split("/").pop());
      let dati;
      try { dati = await (await c.match(req)).arrayBuffer(); } catch { continue; }
      try { out.push({ id, obj: await this.dissigilla(dati, segreto) }); } catch { out.push({ id, chiusa: true }); }
    }
    return out.sort((a, b) => a.id.localeCompare(b.id));
  },
  async togli(id) { await (await caches.open("mmt-busta")).delete(id); },
  async svuota() { localStorage.removeItem(this.PUB); for (const n of ["mmt-busta", "mmt-bozze"]) try { await caches.delete(n); } catch {} },
};
// Mette un appunto in coda (chiuso) e, se il telefono è sbloccato, lo fa partire subito in sottofondo
async function cattura(obj) {
  obj.t = Date.now();
  if (Busta.pronta()) {
    await Busta.chiudi(obj);
    if (A.sec) { if (!A.macOk) codaDice("Messo da parte: parte appena il Mac risponde"); else if (!codaInCorso) codaDice(obj.testo ? "Annoto…" : "Mando le foto…", { lavoro: true }); dipingiAttesa(); svuotaCoda(); }
    else { codaDice("Messo da parte: lo annoto appena sblocchi"); dipingiAttesa(); }
    return;
  }
  if (!A.sec) throw new Error("Sblocca una volta col PIN: da allora potrai annotare senza");
  codaDice("Annoto…", { lavoro: true });               // primo uso, la busta non c'è ancora: mando direttamente
  try { if (await codaAvanza({ id: Date.now() + "-" + rid(), obj }, false) === "smistare") throw new Error("Scegli tu il workspace: da solo non sono sicuro"); }
  catch (e) { codaDice(e.message, { male: true }); throw Object.assign(e, { detto: true }); }
  caricaPosta();
}
// —— la coda ——
// Una voce esce dalla coda in tre casi soltanto: il Mac ha confermato tutto, l'appunto è stato annullato apposta, o la scarti
// tu. In ogni altro caso resta, col suo perché: lo vedi (e scegli) toccando «in attesa».
let codaInCorso = false, codaAncora = false, codaTimer = 0;
// Quello che succede alla coda si dice con un avviso solo, che cambia man mano: mentre manda, com'è andata, se serve una tua scelta.
const codaDice = (testo, { male, ...o } = {}) => toast(testo, male, { cosa: "coda", ...o });
let codaFatte = [];                                   // [{ testo, dove }] arrivate in questa partenza: alla seconda si riassume
function codaDetto(testo, dove) {
  codaFatte.push({ testo, dove });
  const n = codaFatte.length, posti = [...new Set(codaFatte.map((x) => x.dove).filter(Boolean))];
  codaDice(n === 1 ? testo : `${n} arrivati sul Mac${posti.length ? ": " + posti.slice(0, 3).map((x) => `«${x}»`).join(", ") + (posti.length > 3 ? "…" : "") : ""}`);
}
const codaPerche = new Map();                         // id → "smistare" · "sconosciuto" · "chiave" · { errore }
async function svuotaCoda() {
  if (codaInCorso) { codaAncora = true; return; }     // arrivata mentre sta partendo: un giro in più, senza aspettare
  if (!A.sec || !A.macOk) return;
  codaInCorso = true; clearTimeout(codaTimer); codaFatte = [];
  const visti = new Set(); let ferma = false, restano = 0;      // ogni voce si prova una volta per partenza: niente giri a vuoto
  try {
    do {
      codaAncora = false;
      for (const v of await Busta.apri(A.sec)) {
        if (visti.has(v.id)) continue;
        visti.add(v.id);
        if (v.chiusa) { codaPerche.set(v.id, "chiave"); continue; }
        try {
          const come = await codaAvanza(v);
          if (come === "fatta") { await Busta.togli(v.id); codaPerche.delete(v.id); } else { codaPerche.set(v.id, come); restano++; }
        } catch (e) {
          codaPerche.set(v.id, { errore: e.message }); restano++;
          if (!e.st || e.st === 502 || e.st === 401) { ferma = true; break; }      // il Mac non c'è: riprovo dopo, in ordine. Se invece ha detto no a questa, le altre partono
        }
        if (!A.sec) { ferma = true; break; }
      }
    } while (codaAncora && !ferma);
    if (visti.size) { caricaPosta(); carica(true); }
    if (ferma && [...codaPerche.values()].some((x) => x.errore)) codaDice("Il Mac non risponde: è tutto al sicuro qui, riprovo da solo");      // «Annoto…» non resta lì a girare
    if (restano) codaTimer = setTimeout(svuotaCoda, ferma ? 25e3 : 120e3);
  } finally { codaInCorso = false; dipingiAttesa(); if (visti.size && document.querySelector("#sheet.open .coda") && !codaAMano) codaSheet(); }
}
// Porta avanti una voce: prima dove va, poi le foto una per una. Ogni passo confermato si segna nella voce, così se l'app si
// chiude a metà si riprende da lì; e ogni invio ha il suo nome (op), così se si perde solo la risposta il Mac lo riconosce.
// → "fatta" · "smistare" (aspetta che tu scelga dove) · "sconosciuto" (il Mac non sa più di quale appunto si parla)
async function codaAvanza({ id, obj: o }, resta = true) {
  const segna = () => resta ? Busta.chiudi(o, id) : null, foto = (o.foto || []).filter(Boolean).length;
  if (o.attesa) { o.appunto = o.attesa; delete o.attesa; }                          // voci messe in coda dalla 1.86 o prima
  if (!o.dest) {
    let r;
    if (o.appunto) {
      r = (await api("GET", `annota?anche=${encodeURIComponent(o.appunto)}`)).find((x) => x.id === o.appunto);
      if (!r) return "sconosciuto";
      if (r.stato !== "annotato" && r.stato !== "annullato") return "smistare";
    } else if (o.testo) {
      r = await api("POST", "annota", { testo: o.testo, ws: o.ws || undefined, origine: o.origine || "telefono", scritto: o.t || Date.now(), op: id }, { attesa: 150e3 });
    } else if (!foto) return "fatta";
    else if (o.ws) r = { stato: "annotato", ws: o.ws, nome: A.wss.find((w) => w.id === o.ws)?.nome || o.ws };
    else r = await api("POST", "annota/foto", { foto: await rimpicciolita(o.foto[0]), op: id }, { attesa: 150e3 });
    if (r.stato === "annullato") { codaDetto(foto ? "Appunto annullato: le sue foto non le mando" : "Appunto annullato"); return "fatta"; }
    if (r.stato === "da_smistare") {
      const scegli = () => foto ? codaSheet() : caricaPosta().then(() => { const p = (A.posta || []).find((x) => x.id === r.id); if (p) appuntoSheet(p); });
      codaDice(o.testo ? "Un appunto aspetta che tu scelga dove" : `Una foto (${r.descrizione}) aspetta che tu scelga dove`, { scelta: { nome: "Scegli", fai: scegli } }); navigator.vibrate?.([20, 50, 20]);
      if (!foto) return "fatta";                      // il testo è già sul Mac, tra quelli da smistare
      o.appunto = r.id; await segna(); return "smistare";
    }
    Object.assign(o, { dest: r.ws, nome: r.nome, descrizione: r.descrizione, chiedi: r.chiedi });
    if (foto) await segna();
  }
  for (let k = 0; k < (o.foto || []).length; k++) {
    if (!o.foto[k]) continue;
    const nome = "Foto " + new Date(o.t || Date.now()).toLocaleString("it-IT").replace(/[/:]/g, "-") + ".jpg";
    await api("POST", `workspace/${o.dest}/carica?nome=${encodeURIComponent(nome)}&op=${encodeURIComponent(`${id}-${k}`)}`, null, { corpo: unb64(o.foto[k]), ct: "image/jpeg", attesa: 180e3 });
    o.foto[k] = null;
    if (o.foto.some(Boolean)) await segna();
  }
  const quante = (o.foto || []).length;
  codaDetto(o.testo ? `Annotato in «${o.nome}»${quante ? ` · ${quante} foto tra le fonti` : ""}` : `${quante > 1 ? quante + " foto" : "Foto"} in «${o.nome}»${o.descrizione ? ": " + o.descrizione : ""}`, o.nome); navigator.vibrate?.([10, 60, 10]);
  // «già che ci sei»: solo se non stai facendo altro (niente foglio aperto, niente tastiera, nessuna risposta in arrivo)
  const libero = A.sec && !document.hidden && !A.busy && !$("sheet").classList.contains("open") && !["INPUT", "TEXTAREA"].includes(document.activeElement?.tagName);
  if (o.chiedi?.length && !o.risposta && libero) memMancaSheet(o.dest, o.chiedi);
  return "fatta";
}
// Dove va una voce ferma, deciso da te. Se il Mac conosce ancora l'appunto lo sistema lì, sennò riparte da capo in quel workspace.
async function codaScegli(id, wid) {
  const v = (await Busta.apri(A.sec)).find((x) => x.id === id); if (!v?.obj) return;
  const o = v.obj, pid = o.appunto || o.attesa;
  const p = pid && (await api("GET", `annota?anche=${encodeURIComponent(pid)}`)).find((x) => x.id === pid);
  if (p?.stato === "da_smistare") await api("POST", "annota", { testo: p.testo, ws: wid, id: pid }, { attesa: 150e3 });
  else if (p?.stato !== "annotato") { delete o.appunto; delete o.attesa; o.ws = wid; }
  await Busta.chiudi(o, id);
}
let codaAMano = false;                                // «Riprova» o una scelta dal foglio: lo ridisegna chi l'ha chiesto
async function codaSheet() {
  const voci = await Busta.apri(A.sec), cond = await Condivise.elenco(), nomeWs = (w) => A.wss.find((x) => x.id === w)?.nome || w;
  const dice = (v) => {
    const p = codaPerche.get(v.id);
    if (v.chiusa) return "Chiusa con la chiave di un abbinamento precedente: qui non si può più aprire. La puoi solo scartare.";
    if (p === "sconosciuto") return "Il Mac non ha più l'appunto a cui appartiene: scegli tu il workspace.";
    if (p === "smistare" || v.obj.appunto || v.obj.attesa) return "Non è chiaro dove va: scegli il workspace.";
    if (p?.errore) return (v.obj.dest ? `Va in «${nomeWs(v.obj.dest)}». ` : "") + "Ultimo tentativo: " + p.errore;
    return A.macOk ? "Sta per partire." : "Parte appena il Mac risponde.";
  };
  const url = [];
  const s = sheet(`<div class="an coda"><h3 class="sh">${svg("up")}In attesa</h3>
    ${!voci.length && !cond.length ? '<p class="vuoto">Niente in attesa: è tutto sul Mac.</p>' : ""}
    ${cond.map((c) => `<div class="co"><div class="co-t"><span><b>${esc((c.testo || "Condivisione").slice(0, 160))}</b><small>${c.foto ? c.foto + " foto · " : ""}Condivisa da un'altra app, da finire</small></span></div>
      <div class="co-b"><button class="btn sm" data-capri="${esc(c.sid)}">Apri</button><button class="btn sm danger-t" data-cvia="${esc(c.sid)}">Scarta</button></div></div>`).join("")}
    ${voci.map((v) => { const o = v.obj || {}, foto = (o.foto || []).filter(Boolean), sceglie = !v.chiusa && !o.dest;
      return `<div class="co" data-v="${esc(v.id)}"><div class="co-t">${foto.length ? `<span class="co-f">${foto.slice(0, 3).map((f) => { const u = URL.createObjectURL(new Blob([unb64(f)], { type: "image/jpeg" })); url.push(u); return `<img src="${u}" alt="">`; }).join("")}</span>` : ""}
        <span><b>${esc((o.testo || (v.chiusa ? "Non leggibile" : foto.length === 1 ? "Una foto" : foto.length + " foto")).slice(0, 160))}</b><small>${foto.length && o.testo ? foto.length + " foto · " : ""}${ago(+v.id.split("-")[0] / 1000)}</small></span></div>
        <p>${esc(dice(v))}</p>
        ${sceglie ? `<div class="chipsrow wrap">${A.wss.map((w) => `<button data-w="${esc(w.id)}" class="${o.ws === w.id ? "on" : ""}">${esc(w.nome)}</button>`).join("")}</div>` : ""}
        <div class="co-b">${v.chiusa ? "" : `<button class="btn sm" data-su>${svg("redo")}Riprova</button>`}<button class="btn sm danger-t" data-via>${svg("trash")}Scarta</button></div></div>`; }).join("")}</div>`, "tall");
  setTimeout(() => url.forEach((u) => URL.revokeObjectURL(u)), 60e3);
  const rifai = async () => { codaAMano = true; try { await svuotaCoda(); } finally { codaAMano = false; } if (s.querySelector(".coda")) codaSheet(); };
  s.querySelectorAll("[data-v]").forEach((el) => {
    const id = el.dataset.v;
    el.querySelectorAll("[data-w]").forEach((b) => b.onclick = async () => { el.classList.add("va"); try { await codaScegli(id, b.dataset.w); } catch (e) { toast(e.message, true); } rifai(); });
    if (el.querySelector("[data-su]")) el.querySelector("[data-su]").onclick = async () => { el.classList.add("va"); if (!A.macOk) await carica(true); rifai(); };
    el.querySelector("[data-via]").onclick = async () => { if (await ask("La scarto? Da questo telefono sparisce, e sul Mac non è mai arrivata per intero.", "Scarta", true)) { await Busta.togli(id); codaPerche.delete(id); toast("Scartata"); } dipingiAttesa(); codaSheet(); };
  });
  s.querySelectorAll("[data-capri]").forEach((b) => b.onclick = async () => annotaSheet(await Condivise.leggi(b.dataset.capri)));
  s.querySelectorAll("[data-cvia]").forEach((b) => b.onclick = async () => { if (await ask("Scarto questa condivisione? Nell'app da cui veniva resta.", "Scarta", true)) await Condivise.togli(b.dataset.cvia); dipingiAttesa(); codaSheet(); });
}
// prima di cancellare la chiave di questo telefono: quello che aspetta si perderebbe, e va detto
const inAttesaAvviso = async () => { const n = await Busta.quante(); return n ? ` Attenzione: ${n === 1 ? "un appunto non è ancora arrivato" : n + " appunti non sono ancora arrivati"} sul Mac, e ${n === 1 ? "andrebbe perso" : "andrebbero persi"}.` : ""; };
// una copia piccola (1024 px) della foto, solo per farla guardare al modello che sceglie il workspace
async function rimpicciolita(b64, lato = 1024) {
  const img = await createImageBitmap(new Blob([unb64(b64)], { type: "image/jpeg" }));
  const k = Math.min(1, lato / Math.max(img.width, img.height)), cv = document.createElement("canvas");
  cv.width = Math.round(img.width * k); cv.height = Math.round(img.height * k);
  cv.getContext("2d").drawImage(img, 0, 0, cv.width, cv.height);
  return cv.toDataURL("image/jpeg", 0.8).split(",")[1];
}
function memMancaSheet(wid, lista) {
  const s = sheet(memMancaHtml(lista));
  const dopo = () => { if (A.wid === wid) { A.nota = null; A.mem = null; if (A.tab === "nota") disegnaNota(); } caricaAvvisi?.(); caricaPosta?.(); };
  memMancaLega(s, lista, {
    rispondi: async (v, t) => { await api("POST", "annota", { testo: memRisposta(v, t), ws: wid, origine: "telefono", scritto: Date.now() }, { attesa: 150e3 }); dopo(); },
    zitto: async (v) => { await api("POST", `workspace/${wid}/fatti/${encodeURIComponent(v.id)}`, { fai: "zitto" }); dopo(); },
    fine: () => closeSheet(),
  });
}
async function dipingiAttesa() {
  const n = await Busta.quante(), c = A.sec ? (await Condivise.elenco()).length : 0, p = [...codaPerche.values()];
  const scegli = p.some((x) => x === "smistare" || x === "sconosciuto"), no = p.some((x) => x === "chiave" || (x.errore && A.macOk));
  const perche = !A.sec ? " dello sblocco" : scegli ? ": scegli dove" : no ? ": guarda perché" : !n ? "" : A.macOk ? (n === 1 ? ": lo sto mandando" : ": li sto mandando") : n === 1 ? ": parte appena il Mac risponde" : ": partono appena il Mac risponde";
  const testo = [n ? `${n} ${n === 1 ? "appunto" : "appunti"} in attesa${perche}` : "", c ? `${c} ${c === 1 ? "condivisione" : "condivisioni"} da finire` : ""].filter(Boolean).join(" · ");
  for (const el of document.querySelectorAll(".in-attesa")) {
    el.textContent = testo;
    if (el.tagName === "BUTTON") { el.hidden = !testo; el.onclick = () => codaSheet(); }
  }
}

// ================================================================ secondo cervello: annota al volo, condividi, avvisi
// ---------------------------------------------------------------- annota al volo
// Scrivi (o detti, o fotografi) senza scegliere dove: il Mac decide il workspace e il custode della nota lo sistema.
// Se non è sicuro te lo chiede. Le foto vanno tra le fonti del workspace scelto.
// Mette insieme i pezzi della dettatura. Chrome su Android, in ascolto continuo, non allunga l'ultimo pezzo: ne aggiunge
// uno nuovo che ripete tutta la frase fin lì («ho», «ho inserito», «ho inserito lo»…), a volte correggendo una parola.
// Quindi un pezzo che riparte come il precedente lo sostituisce, invece di accodarsi.
function dettato(pezzi) {
  const fuori = [], par = (t) => t.toLowerCase().split(/\s+/);
  for (const p of pezzi) {
    const t = (p || "").trim(); if (!t) continue;
    const u = fuori[fuori.length - 1];
    if (u) {
      const a = par(u), b = par(t), corto = Math.min(a.length, b.length);
      let n = 0; while (n < corto && a[n] === b[n]) n++;                 // parole uguali all'inizio
      let pari = 0; for (let k = 0; k < corto; k++) if (a[k] === b[k]) pari++;   // parole uguali allo stesso posto
      if (n === corto || (n >= 1 && corto >= 3 && pari >= corto * .6)) { if (b.length >= a.length || n < corto) fuori[fuori.length - 1] = t; continue; }
    }
    fuori.push(t);
  }
  return fuori.join(" ");
}
function annotaSheet(pre = {}) {
  const chiuso = !A.sec;                               // dalla schermata di blocco: niente elenco dei workspace
  const st = { ws: pre.ws || "", foto: pre.foto || [], ascolto: null };
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const s = sheet(`<div class="an">
    <h3 class="sh">${svg("edit")}Annota al volo${chiuso ? `<small>senza sbloccare</small>` : ""}</h3>
    <textarea id="anTesto" rows="4" placeholder="Scrivi e basta, o scatta una foto: lo metto io al posto giusto">${esc(pre.testo || "")}</textarea>
    <div class="an-foto" id="anFoto"></div>
    <div class="an-btns">${SR ? `<button class="btn" id="anMic">${svg("mic")}Detta</button>` : ""}<button class="btn" id="anCam">${svg("camera")}Scatta</button><button class="btn" id="anGal">${svg("image")}Galleria</button></div>
    ${chiuso ? "" : `<div class="chipsrow" id="anWs"></div>`}
    <p class="an-msg" id="anMsg">${(pre.avvisi || []).map(esc).join(" ")}</p>
    <button class="btn main" id="anSalva">${svg("ok")}Salva</button>
    ${chiuso ? `<p class="an-nota">${svg("key")}Resta chiuso sul telefono: si legge solo col tuo PIN, e parte verso il Mac al prossimo sblocco.</p>` : ""}
    <input type="file" id="anCamIn" accept="image/*" capture="environment" hidden><input type="file" id="anGalIn" accept="image/*" multiple hidden></div>`, "tall");
  const q = (x) => s.querySelector(x), testo = q("#anTesto");
  const chips = () => {
    if (chiuso) return;
    q("#anWs").innerHTML = `<button data-w="" class="${st.ws ? "" : "on"}">${svg("spark")}Decidi tu</button>` + A.wss.map((w) => `<button data-w="${esc(w.id)}" class="${st.ws === w.id ? "on" : ""}">${esc(w.nome)}</button>`).join("");
    q("#anWs").querySelectorAll("[data-w]").forEach((b) => b.onclick = () => { st.ws = b.dataset.w; chips(); });
  };
  const foto = () => {
    q("#anFoto").innerHTML = st.foto.map((f, k) => `<span class="ph"><img src="${f.url}" alt=""><button data-x="${k}">${svg("x")}</button></span>`).join("");
    q("#anFoto").querySelectorAll("[data-x]").forEach((b) => b.onclick = () => { st.foto.splice(+b.dataset.x, 1); foto(); });
  };
  chips(); foto();
  q("#anCam").onclick = () => q("#anCamIn").click();
  q("#anGal").onclick = () => q("#anGalIn").click();
  for (const id of ["#anCamIn", "#anGalIn"]) q(id).onchange = async () => { for (const f of q(id).files) st.foto.push(await toJpeg(f, 2400)); foto(); };
  const detta = () => {
    if (st.ascolto) { st.ascolto.stop(); return; }
    const r = new SR(), base = testo.value ? testo.value.replace(/\s*$/, " ") : "";
    r.lang = "it-IT"; r.interimResults = true; r.continuous = true;
    r.onresult = (e) => { testo.value = base + dettato([...e.results].map((x) => x[0].transcript)); };
    r.onend = () => { st.ascolto = null; if (q("#anMic")) { q("#anMic").classList.remove("on"); q("#anMic").innerHTML = svg("mic") + "Detta"; } };
    r.onerror = (e) => { if (e.error !== "aborted" && e.error !== "no-speech") toast("Dettatura non riuscita: " + e.error, true); };
    try { r.start(); st.ascolto = r; q("#anMic").classList.add("on"); q("#anMic").innerHTML = svg("mic") + "Ti ascolto… tocca per finire"; } catch { toast("Il microfono non parte", true); }
  };
  if (SR) q("#anMic").onclick = detta;
  if (pre.detta && SR) setTimeout(detta, 300); else setTimeout(() => { if (!pre.testo) testo.focus(); }, 280);
  q("#anSalva").onclick = async () => {
    st.ascolto?.stop();
    const t = testo.value.trim();
    if (!t && !st.foto.length) { toast("Scrivi qualcosa o aggiungi una foto", true); return; }
    closeSheet();                                      // subito: il resto succede in sottofondo
    try { await cattura({ testo: t, ws: st.ws || "", foto: st.foto.map((f) => f.b64) }); }
    catch (e) { toast(/quota/i.test(e.name + e.message) ? "Sul telefono non c'è più spazio: libera qualcosa e riprova" : e.message, true, e.detto && { cosa: "coda" }); annotaSheet({ ...pre, detta: false, testo: t, ws: st.ws, foto: st.foto }); return; }
    if (pre.condivisa) { await Condivise.togli(pre.condivisa); dipingiAttesa(); setTimeout(apriCondivisa, 400); }      // al sicuro nella coda: adesso si può togliere. Ce n'è un'altra?
  };
}
// ---------------------------------------------------------------- ultimi appunti: dove sono finiti, sposta, annulla
async function caricaPosta() {
  try { A.posta = await api("GET", "annota?breve=1"); } catch { return; }
  dipingiPosta();
}
function dipingiPosta() {
  const el = $("posta"); if (!el) return;
  const p = (A.posta || []).filter((v) => v.stato !== "annullato");
  const daSmistare = p.filter((v) => v.stato === "da_smistare"), fatti = p.filter((v) => v.stato === "annotato").slice(0, 3);
  const riga = (v) => `<button class="pa${v.stato === "da_smistare" ? " dubbio" : ""}" data-p="${v.id}"><span class="in"><b>${esc(v.testo)}</b><small>${v.stato === "da_smistare" ? "Scegli dove metterlo" : `in «${esc(v.nome)}» · ${ago(v.t)}`}</small></span>${svg(v.stato === "da_smistare" ? "right" : "ok")}</button>`;
  el.innerHTML = daSmistare.length || fatti.length ? `<div class="lab">Ultimi appunti</div>${daSmistare.map(riga).join("")}${fatti.map(riga).join("")}` : "";
  el.querySelectorAll("[data-p]").forEach((b) => b.onclick = () => appuntoSheet(A.posta.find((v) => v.id === b.dataset.p)));
}
function appuntoSheet(v) {
  const s = sheet(`<div class="an"><h3 class="sh">${svg("edit")}Appunto</h3>
    <p class="pa-testo">${esc(v.testo)}</p>
    ${v.tipo === "foto" && v.stato === "annotato" ? `<p class="an-nota">${svg("image")}È tra le fonti di «${esc(v.nome)}»: da lì la puoi aprire, rinominare o togliere.</p>` : `
    <div class="lab">${v.stato === "da_smistare" ? (v.tipo === "foto" ? "Dove la metto?" : "Dove lo metto?") : `Ora è in «${esc(v.nome)}». Spostalo in…`}</div>
    <div class="chipsrow wrap">${A.wss.map((w) => `<button data-w="${esc(w.id)}" class="${v.ws === w.id ? "on" : ""}${v.proposto === w.id ? " prop" : ""}">${esc(w.nome)}</button>`).join("")}</div>`}
    <button class="btn danger-t" id="paVia">${svg("trash")}${v.stato === "da_smistare" ? (v.tipo === "foto" ? "Buttala" : "Buttalo") : v.tipo === "foto" ? "Toglila da questo elenco" : "Annulla l'appunto (lo tolgo dalla nota)"}</button></div>`);
  const fai = async (cosa, msg) => { const k = { cosa: "appunto" + v.id }; closeSheet(); toast(msg, false, { ...k, lavoro: true }); try { toast(await cosa(), false, k); } catch (e) { toast(e.message, true, k); } caricaPosta(); svuotaCoda(); carica(true); };
  s.querySelectorAll("[data-w]").forEach((b) => b.onclick = () => {
    if (b.dataset.w === v.ws) return closeSheet();
    const nome = A.wss.find((w) => w.id === b.dataset.w)?.nome;
    fai(async () => { await api("POST", "annota", { testo: v.testo, ws: b.dataset.w, id: v.id }, { attesa: 150e3 }); return `${v.stato === "da_smistare" ? "Annotato" : "Spostato"} in «${nome}»`; }, v.stato === "da_smistare" ? "Annoto…" : "Lo sposto…");
  });
  s.querySelector("#paVia").onclick = () => fai(async () => { await api("POST", `annota/${v.id}/annulla`, {}); return "Appunto tolto"; }, "Lo tolgo…");
}
// «Condividi → MyMind» da un'altra app: il service worker (o il plugin Android) mette da parte ogni condivisione per conto
// suo, sotto «condivisa-<id>/»: le foto e, per ultima, la scheda «meta» col testo. Se la scheda c'è, la condivisione è intera.
// Esce da lì solo quando l'hai salvata (o scartata): se chiudi a metà la ritrovi in «In attesa».
const Condivise = {
  viste: new Set(),                                   // già aperte da quando l'app è su: non si ripresentano da sole
  async elenco() {
    try {
      if (!(await caches.has("mmt-condiviso"))) return [];
      const c = await caches.open("mmt-condiviso"), per = new Map();
      for (const req of await c.keys()) {
        const p = new URL(req.url).pathname.split("/"), nome = p.pop(), sid = /^condivisa-/.test(p[p.length - 1]) ? p.pop().slice(10) : "prima";
        if (!per.has(sid)) per.set(sid, { sid, foto: 0, chiavi: [] });
        const v = per.get(sid); v.chiavi.push(req);
        if (nome === "meta") Object.assign(v, { intera: true, ...(({ testo, avvisi }) => ({ testo, avvisi }))(await (await c.match(req)).json()) });
        else if (nome === "testo") Object.assign(v, { intera: true, testo: await (await c.match(req)).text() });      // messa da una versione fino alla 1.86
        else v.foto++;
      }
      // senza scheda: la sta ancora scrivendo, oppure si è interrotta (dopo due minuti si mostra quello che c'è). Nell'app Android
      // no: l'intera ce l'ha ancora il plugin, e la rimette lui
      return [...per.values()].filter((v) => v.intera || v.sid === "prima" || !NATIVO.app && Date.now() - parseInt(v.sid) > 120e3).sort((a, b) => a.sid === "prima" ? -1 : b.sid === "prima" ? 1 : a.sid.localeCompare(b.sid));
    } catch { return []; }
  },
  async leggi(sid) {
    const v = (await this.elenco()).find((x) => x.sid === sid); if (!v) return null;
    const c = await caches.open("mmt-condiviso"), foto = [], avvisi = [...(v.avvisi || [])];
    if (!v.intera) avvisi.push("La condivisione si è interrotta: forse manca qualcosa.");
    let rotte = 0;
    const ordine = (r) => +(/foto-(\d+)$/.exec(r.url)?.[1] ?? -1);
    for (const req of v.chiavi.filter((r) => ordine(r) >= 0).sort((a, b) => ordine(a) - ordine(b))) try { foto.push(await toJpeg(await (await c.match(req)).blob(), 2400)); } catch { rotte++; }
    if (rotte) avvisi.push(rotte === 1 ? "Una foto non si riesce a leggere." : `${rotte} foto non si riescono a leggere.`);
    this.viste.add(sid);
    return { condivisa: sid, testo: v.testo || "", foto, avvisi };
  },
  async togli(sid) {
    const v = (await this.elenco()).find((x) => x.sid === sid), c = await caches.open("mmt-condiviso");
    for (const req of v?.chiavi || []) await c.delete(req);
  },
};
async function condivisoInArrivo() {                  // la prossima da finire, la più vecchia per prima
  const v = (await Condivise.elenco()).find((x) => !Condivise.viste.has(x.sid));
  return v ? Condivise.leggi(v.sid) : null;
}
const apriCondivisa = () => condivisoInArrivo().then((c) => { if (c) annotaSheet(c); });

// ---------------------------------------------------------------- avvisi: il grosso è in comune.js (Avvisi), qui solo la cornice
Avvisi.casa = {
  chiama: (m, p, corpo) => api(m, p, corpo),
  leggi: (k) => { try { const v = localStorage.getItem("mmt-avvisi-" + k); return k === "nascosti" ? JSON.parse(v || "{}") : v; } catch { return null; } },
  scrivi: (k, v) => localStorage.setItem("mmt-avvisi-" + k, k === "nascosti" ? JSON.stringify(v) : v),
  qui: () => A.wid && !isSpecial() ? ws() : null,
  schede: ".card[data-ws]",
  numerino: () => $("avvisiN"),
  soloQui: () => !!$("avvisiBtn")?.closest(".ws"),
  dataLunga: false,
  libero: () => !A.wid && !$("sheet").classList.contains("open"),
  mostra: (tutti) => mostraAvvisi(tutti),
  chiudi: () => closeSheet(),
  apri: (id) => apriWs(id, "nota"),
  fatto: (v) => cattura({ testo: "Fatto: " + v.testo, ws: v.ws }).catch((e) => toast(e.message, true)),
};
function dipingiAvvisi() { Avvisi.dipingi(); }
function caricaAvvisi() { return Avvisi.carica(true); }
function mostraAvvisi(tutti) {
  const corpo = Avvisi.corpo(tutti), aperte = Avvisi.scelti().aperte.length;
  const s = sheet(`<div class="avvisi"><h3 class="sh">${svg("bell")}Da ricordare</h3>
    ${corpo ? `<p class="av-come"><span>${svg("left")}non mi serve</span><span>fatto${svg("right")}</span></p>` : ""}
    ${corpo || '<p class="vuoto">Niente in scadenza.</p>'}
    ${!tutti && aperte ? `<button class="btn" id="avTutti">Vedi anche le ${aperte} cose aperte senza data</button>` : ""}</div>`, "tall");
  if (s.querySelector("#avTutti")) s.querySelector("#avTutti").onclick = () => mostraAvvisi(true);
  Avvisi.lega(s);
}
// ---------------------------------------------------------------- «Tutto su…»: quello che MyMind sa di una cosa, con le fonti
const PROVA_IC = { nota: "note", fonte: "files", chat: "chat", appunto: "edit" };
async function sapereSheet(x) {
  const s = sheet(`<div class="sapere"><h3 class="sh">${svg("search")}Tutto su…</h3>
    <form class="sa-cerca" id="saForm"><input class="field" id="saX" placeholder="Una cosa, un fornitore, una decisione…" value="${esc(x || "")}" autocomplete="off" enterkeyhint="search"><button class="ib main" aria-label="Cerca">${svg("search")}</button></form>
    <div id="saCorpo"><p class="vuoto"><span class="spin"></span>${x ? ` Raccolgo quello che so su «${esc(x)}»…` : ""}</p></div></div>`, "tall");
  const corpo = () => s.querySelector("#saCorpo"), vivo = () => !!corpo() && (s.querySelector("#saX").dataset.per || "") === (x || "");
  s.querySelector("#saX").dataset.per = x || "";
  s.querySelector("#saForm").onsubmit = (e) => { e.preventDefault(); const v = s.querySelector("#saX").value.trim(); if (v) sapereSheet(v); };
  const chips = () => s.querySelectorAll("[data-sx]").forEach((b) => b.onclick = () => sapereSheet(b.dataset.sx));
  if (!x) {
    setTimeout(() => s.querySelector("#saX")?.focus(), 280);
    const d = await api("GET", "sapere").catch(() => ({ schede: [], suggerite: [] }));
    if (!vivo()) return;
    const fissate = d.schede.filter((v) => v.fissata), recenti = d.schede.filter((v) => !v.fissata).slice(0, 6);
    const perWs = {}; d.suggerite.forEach((c) => (perWs[c.nome] ||= { colore: c.colore, cose: [] }).cose.push(c.x));
    corpo().innerHTML = `${fissate.length ? `<div class="lab">Schede fissate</div><div class="chipsrow wrap">${fissate.map((v) => `<button data-sx="${esc(v.x)}" class="on">${esc(v.x)}</button>`).join("")}</div>` : ""}
      ${recenti.length ? `<div class="lab">Cercate di recente</div><div class="chipsrow wrap">${recenti.map((v) => `<button data-sx="${esc(v.x)}">${esc(v.x)}</button>`).join("")}</div>` : ""}
      ${Object.entries(perWs).map(([nome, g]) => `<div class="lab sa-ws" style="--c:${esc(g.colore || "#999")}"><i></i>${esc(nome)}</div><div class="chipsrow wrap">${g.cose.map((c) => `<button data-sx="${esc(c)}">${esc(c)}</button>`).join("")}</div>`).join("")}
      ${!d.schede.length && !d.suggerite.length ? '<p class="vuoto">Scrivi una cosa qui sopra: raccolgo quello che ne dicono note, fonti, chat e appunti di tutti i workspace.</p>' : ""}`;
    return chips();
  }
  const mostra = async (rifai) => {
    let v;
    try { v = await api("POST", "sapere", { x, rifai }, { attesa: 180e3 }); } catch (e) { if (vivo()) corpo().innerHTML = `<p class="vuoto">${esc(e.message)}</p>`; return; }
    if (!vivo()) return;
    if (v.vuota) { corpo().innerHTML = `<p class="vuoto">Su «${esc(x)}» non trovo niente, in nessun workspace.</p>`; return; }
    const quando = (t) => new Date(t * 1000).toLocaleDateString("it-IT", { day: "numeric", month: "short" });
    corpo().innerHTML = `<div class="sa-testa"><h4>${esc(v.x)}</h4><button class="btn sm" id="saRifai">${svg("redo")}</button><button class="btn sm${v.fissata ? " main" : ""}" id="saFissa">${svg("ok")}${v.fissata ? "Fissata" : "Fissa"}</button></div>
      <div class="md sa-testo">${renderMd(v.testo.replace(/\]\[/g, "] ["))}</div>
      <div class="lab">Da dove viene · ${v.prove.length} fonti</div>
      ${v.prove.map((p) => `<button class="sa-p" id="saP${p.n}" data-ws="${esc(p.ws)}"><b>${p.n}</b><i style="--c:${esc(p.colore || "#999")}">${svg(PROVA_IC[p.tipo] || "note")}</i><span class="tx"><small>${{ nota: "nota", fonte: "fonte", chat: "chat", appunto: "appunto" }[p.tipo]} · ${esc(p.nome)}${p.titolo ? " · " + esc(p.titolo) : ""}${p.quando ? " · " + quando(p.quando) : ""}</small>${esc(p.testo)}</span></button>`).join("")}`;
    s.querySelector("#saRifai").onclick = () => { corpo().innerHTML = '<p class="vuoto"><span class="spin"></span> La riscrivo…</p>'; mostra(true); };
    s.querySelector("#saFissa").onclick = async () => { const r = await api("POST", "sapere/fissa", { x: v.x, fissata: !v.fissata }).catch(() => null); if (r) { v.fissata = r.fissata; const b = s.querySelector("#saFissa"); b.classList.toggle("main", v.fissata); b.innerHTML = svg("ok") + (v.fissata ? "Fissata" : "Fissa"); toast(v.fissata ? "Scheda fissata: la ritrovi in «Tutto su…»" : "Tolta dalle fissate"); } };
    corpo().querySelectorAll("sup.cite").forEach((c) => c.onclick = () => { const el = s.querySelector("#saP" + c.dataset.n); if (!el) return; el.scrollIntoView({ block: "center", behavior: "smooth" }); el.classList.add("lampo"); setTimeout(() => el.classList.remove("lampo"), 1600); });
    corpo().querySelectorAll(".sa-p").forEach((el) => el.onclick = () => { closeSheet(); apriWs(el.dataset.ws, el.querySelector("small").textContent.startsWith("nota") ? "nota" : el.querySelector("small").textContent.startsWith("fonte") ? "fonti" : "chat"); });
  };
  mostra(false);
}
// ---------------------------------------------------------------- diario: cosa è successo, giorno per giorno
const DIARIO_IC = { domanda: "chat", appunto: "edit", fonte: "files", nota: "note", scadenza: "bell" };
async function diarioSheet(giorno) {
  const s = sheet(`<div class="diario"><h3 class="sh">${svg("ws_calendario")}Diario</h3><p class="vuoto"><span class="spin"></span></p></div>`, "tall");
  let d;
  try {
    d = await api("GET", "diario" + (giorno ? `?giorno=${giorno}` : ""));
    if (!giorno && d.giorni.length) { giorno = d.giorni[0].giorno; d = await api("GET", `diario?giorno=${giorno}`); }
  } catch (e) { s.querySelector(".vuoto").textContent = e.message; return; }
  if (!s.querySelector(".diario")) return;                       // nel frattempo hai chiuso
  if (!giorno) { s.querySelector(".vuoto").textContent = "Il diario è ancora vuoto: si riempie da solo mentre usi MyMind."; return; }
  const corto = (g) => g === d.oggi ? "Oggi" : new Date(g + "T12:00").toLocaleDateString("it-IT", { weekday: "short", day: "numeric", month: "short" });
  const lungo = (g) => new Date(g + "T12:00").toLocaleDateString("it-IT", { weekday: "long", day: "numeric", month: "long" });
  const ora = (t) => new Date(t * 1000).toLocaleTimeString("it-IT", { hour: "2-digit", minute: "2-digit" });
  const scad = d.voci.filter((v) => v.tipo === "scadenza"), resto = d.voci.filter((v) => v.tipo !== "scadenza");
  const riga = (v, conOra) => `<button class="di-v" data-ws="${esc(v.ws)}">${conOra ? `<span class="h">${ora(v.t)}</span>` : ""}<i style="--c:${esc(v.colore || "#999")}">${svg(DIARIO_IC[v.tipo] || "chat")}</i><span class="tx"><b>${esc(v.testo)}</b><small>${esc(v.nome || "")}${v.tipo === "fonte" ? " · fonte aggiunta" : v.tipo === "appunto" ? " · appunto al volo" : ""}</small></span></button>`;
  s.querySelector(".diario").innerHTML = `<h3 class="sh">${svg("ws_calendario")}Diario</h3>
    <form class="sa-cerca" id="diForm"><input class="field" id="diQ" placeholder="Cerca nel diario" autocomplete="off" enterkeyhint="search"><button class="ib main" aria-label="Cerca">${svg("search")}</button></form>
    <div id="diTrovati"></div>
    <div class="chipsrow di-giorni">${d.giorni.map((g) => `<button data-g="${g.giorno}" class="${g.giorno === giorno ? "on" : ""}">${corto(g.giorno)}<small>${g.n}</small></button>`).join("")}</div>
    <h4 class="di-tit">${lungo(giorno)}</h4>
    ${d.riassunto ? `<div class="di-riass md">${renderMd(d.riassunto)}</div>` : d.in_corso ? `<p class="di-attesa"><span class="spin"></span>Scrivo il riassunto della giornata…</p>` : ""}
    ${scad.length ? `<div class="lab">In scadenza quel giorno</div>${scad.map((v) => riga(v, false)).join("")}` : ""}
    ${resto.length ? `<div class="lab">Passo per passo</div>${resto.map((v) => riga(v, true)).join("")}` : '<p class="vuoto">Quel giorno non c\'è niente con un orario.</p>'}`;
  s.querySelectorAll("[data-g]").forEach((b) => b.onclick = () => diarioSheet(b.dataset.g));
  s.querySelectorAll(".di-v").forEach((b) => b.onclick = () => { closeSheet(); apriWs(b.dataset.ws); });
  s.querySelector("#diForm").onsubmit = async (e) => {
    e.preventDefault(); const q = s.querySelector("#diQ").value.trim(), box = s.querySelector("#diTrovati"); if (!q) { box.innerHTML = ""; return; }
    box.innerHTML = '<p class="vuoto"><span class="spin"></span></p>';
    const r = await api("GET", "diario?cerca=" + encodeURIComponent(q)).catch(() => null);
    if (!r || !s.querySelector("#diTrovati")) return;
    box.innerHTML = r.trovati.length ? `<div class="lab">«${esc(q)}» compare in ${r.trovati.length} ${r.trovati.length === 1 ? "giorno" : "giorni"}</div>` + r.trovati.map((g) => `<button class="pa" data-tg="${g.giorno}"><span class="in"><b>${lungo(g.giorno)}</b><small>${g.voci.length ? esc(g.voci[0].testo.slice(0, 90)) : "nel riassunto della giornata"}</small></span>${svg("right")}</button>`).join("") : `<p class="vuoto">Nessun giorno parla di «${esc(q)}».</p>`;
    box.querySelectorAll("[data-tg]").forEach((b) => b.onclick = () => diarioSheet(b.dataset.tg));
  };
  s.querySelector(".di-giorni .on")?.scrollIntoView({ inline: "center", block: "nearest" });
  if (d.in_corso && !d.riassunto) setTimeout(() => { if (s.querySelector(".di-attesa")) diarioSheet(giorno); }, 7000);
}
function pinOgniSheet() {
  const s = sheet(`<div class="pin-ogni"><h3 class="sh">${svg("lock")}Chiedi il PIN</h3>
    <p class="pin-ogni-sotto">Quanto resta aperta MyMind senza usarla. Il tempo riparte ogni volta che la usi, e vale anche se chiudi l'app.</p>
    ${PIN_SCELTE.map(([m, t, sotto]) => `<button class="pin-o${m === pinMin() ? " on" : ""}" data-min="${m}"><i></i><span><b>${t}</b>${sotto ? `<small>${sotto}</small>` : ""}</span></button>`).join("")}
    <p class="pin-ogni-nota">${svg("key")}Il PIN chiude comunque la chiave: se il telefono finisce in mani altrui da spento o bloccato, senza il suo sblocco non entra nessuno.</p></div>`);
  s.querySelectorAll("[data-min]").forEach((b) => b.onclick = () => {
    pref.pinMin = +b.dataset.min; savePref(); ricordaSblocco(); closeSheet();
    toast(pref.pinMin ? `PIN ${pinNome().toLowerCase()} senza usarla` : "PIN solo quando blocchi tu");
  });
}
function menu() {
  const s = sheet(`<div class="menu">
    <button data-m="diario">${svg("ws_calendario")}<span><b>Diario</b><small>Cosa hai fatto e deciso, giorno per giorno</small></span></button>
    <button data-m="stile">${svg("spark")}<span><b>Stile</b><small>${STILI[pref.stile || "atelier"][0]} · ${STILI[pref.stile || "atelier"][1]}</small></span></button>
    <button data-m="tema">${svg(document.documentElement.dataset.theme === "dark" ? "sun" : "moon")}<span><b>Tema</b><small>${{ auto: "Come il telefono", light: "Chiaro", dark: "Scuro" }[pref.tema]}</small></span></button>
    ${A.sec?.scade ? "" : `<button data-m="pc">${svg("laptop")}<span><b>Collega un PC</b><small>Un codice a tempo per entrare da un computer, ovunque</small></span></button>`}
    ${A.sec?.scade ? "" : `<button data-m="ogni">${svg("lock")}<span><b>Chiedi il PIN</b><small>${pinNome()} senza usarla</small></span></button>`}
    <button data-m="blocca">${svg("key")}<span><b>Blocca adesso</b><small>Da qui in poi serve il PIN</small></span></button>
    <button data-m="pin">${svg("edit")}<span><b>Cambia PIN</b><small>La chiave resta la stessa</small></span></button>
    <button data-m="via" class="danger">${svg("trash")}<span><b>Dimentica questo telefono</b><small>Cancella la chiave da qui. Sul Mac revocalo in Impostazioni.</small></span></button></div>`);
  s.querySelector('[data-m="tema"]').onclick = () => { pref.tema = { auto: "light", light: "dark", dark: "auto" }[pref.tema]; savePref(); applicaTema(); closeSheet(); };
  s.querySelector('[data-m="blocca"]').onclick = () => { closeSheet(); blocca(); };
  if (s.querySelector('[data-m="ogni"]')) s.querySelector('[data-m="ogni"]').onclick = () => pinOgniSheet();
  if (s.querySelector('[data-m="pc"]')) s.querySelector('[data-m="pc"]').onclick = () => collegaPc();
  s.querySelector('[data-m="diario"]').onclick = () => diarioSheet();
  s.querySelector('[data-m="stile"]').onclick = () => { pref.stile = pref.stile === "tech" ? "atelier" : "tech"; savePref(); applicaTema(); closeSheet(); toast("Stile " + STILI[pref.stile][0]); };
  s.querySelector('[data-m="pin"]').onclick = () => { closeSheet(); const sec = A.sec; pinPad({ titolo: "Nuovo PIN", sotto: "Sei cifre.", onPin: async (p) => { await Cassa.chiudi(p, sec); toast("PIN cambiato"); casa(); } }); };
  s.querySelector('[data-m="via"]').onclick = async () => { closeSheet(); if (await ask("Cancello la chiave da questo telefono? Per tornare a usarlo serve un nuovo abbinamento dal Mac." + await inAttesaAvviso(), "Dimentica", true)) { Cassa.cancella(); Busta.svuota(); Tunnel.ferma(); A.sec = null; nessunAbbinamento(); } };
}

// ================================================================ un workspace
async function apriWs(id, tab = "chat") {
  A.wid = id; A.tab = isSpecial() && tab !== "chat" ? "chat" : tab; A.chat = null; A.pins = []; A.foto = []; A.nota = null; A.fonti = []; A.cestino = [];
  history.pushState({ v: "ws" }, "");
  tinta(ws().colore);
  schermoWs();
  const wid = id;
  const [chats, cest] = await Promise.all([api("GET", `workspace/${id}/chats`).catch(() => []), api("GET", `workspace/${id}/chats/cestino`).catch(() => null)]);
  if (A.wid !== wid) return;
  A.cestino = cest?.voci || [];
  A.chats = Salvataggi.unisci(wid, chats || []).sort((a, b) => (b.updated || 0) - (a.updated || 0));
  if (A.tab === "chat" && !A.chat) disegnaTab();
  if (!isSpecial()) caricaFonti();
}
function schermoWs() {
  const w = ws();
  $("app").innerHTML = `<div class="wsv">
    <div class="testa"><header class="top ws"><button class="ib" id="indietro" aria-label="Alla home">${svg("left")}</button>${tile(w)}<div class="tt"><b>${esc(w.nome)}</b><small id="sottoWs">${isSpecial() ? w.sotto : `${w.fonti || 0} fonti`}</small></div><button class="ib campana" id="avvisiBtn" aria-label="Da ricordare" title="Da ricordare">${svg("bell")}<i id="avvisiN"></i></button><button class="mchip" id="mchip"></button></header>
    ${isSpecial() ? "" : `<nav class="tabs" id="tabs">${[["chat", "Chat"], ["nota", "Nota"], ["fonti", "Fonti"]].map(([k, l]) => `<button data-t="${k}" class="${A.tab === k ? "on" : ""}">${svg(k === "chat" ? "chat" : k === "nota" ? "note" : "files")}${l}</button>`).join("")}</nav>`}</div>
    <button class="salva-stato" id="salvaStato" hidden></button>
    <main id="corpo"></main>
    <div id="composer"></div></div>`;
  dipingiSalvataggi();
  // la freccia in alto porta sempre alla home in un tocco: se c'è una chat aperta salta anche il suo passo nella cronologia
  // (il tasto Indietro di Android invece fa un passo alla volta: dalla chat all'elenco, poi alla home)
  $("indietro").onclick = () => {
    if (A.busy && A.chat) return toast("Sta rispondendo: aspetta o premi ■");
    history.go(history.state?.v === "chat" ? -2 : -1);
  };
  $("app").querySelectorAll("[data-t]").forEach((b) => b.onclick = () => {
    if (b.dataset.t === "chat" && A.tab === "chat" && A.chat && !A.busy && history.state?.v === "chat") return history.back();   // «Chat» toccato dentro una chat: torna all'elenco
    A.tab = b.dataset.t; $("tabs").querySelectorAll("button").forEach((x) => x.classList.toggle("on", x === b)); disegnaTab(); });
  $("mchip").onclick = sceltaModello;
  $("avvisiBtn").onclick = () => mostraAvvisi(true);    // la campanella c'è anche dentro un workspace, con lo stesso numerino della home
  dipingiAvvisi();
  disegnaChip();
  disegnaTab();
}
function disegnaChip() {
  const m = modello(), el = $("mchip"); if (!el) return;
  el.innerHTML = m ? `<i${pc(m)}></i><span>${esc(shortName(m).replace(/^Claude /, ""))}</span>${svg("chev")}` : "nessun modello";
}
function sceltaModello() {
  const cur = modello();
  const s = sheet(`<h3 class="sh">Chi risponde</h3><div class="models">${A.modelli.map((m) => `<button data-m="${esc(m.name)}" class="${m.name === cur ? "on" : ""}"><i style="--pc:${COLORI_FORNITORE[m.fornitore] || "var(--ws)"}"></i><span><b>${esc(m.nome)}</b><small>${esc(m.uso || m.fornitore)}</small></span>${m.name === cur ? svg("ok") : ""}</button>`).join("") || "<p class='vuoto'>Nessun modello cloud: controlla OpenRouter sul Mac.</p>"}</div>
    <p class="note">Vale per «${esc(ws().nome)}» su questo telefono. I modelli sul Mac (Ollama) da qui non si usano.</p>`);
  s.querySelectorAll("[data-m]").forEach((b) => b.onclick = () => { pref.modelli[A.wid] = b.dataset.m; savePref(); disegnaChip(); closeSheet(); });
}
function disegnaTab() {
  const c = $("corpo"); if (!c) return;
  c.className = "tab-" + A.tab;
  if (A.tab === "chat") { A.chat ? disegnaThread() : disegnaChats(); disegnaComposer(); }
  else { $("composer").innerHTML = ""; A.tab === "nota" ? disegnaNota() : disegnaFonti(); }
}


// ================================================================ chat: rinomina, cancella, cestino
// Cancellare non butta via: la chat va nel cestino del Mac e ci resta 30 giorni. Prima, un modello guarda se nella chat c'è
// qualcosa che nella nota non c'è, e te lo fa salvare.
function chatAzioni(ch) {
  if (!ch) return;
  const s = sheet(`<h3 class="sh ch-t">${esc((ch.title || "Chat").split("\n")[0])}</h3>
    <div class="menu">
      <button data-m="rin">${svg("edit")}<span><b>Rinomina</b><small>Dalle un nome che ritrovi</small></span></button>
      <button data-m="via" class="danger">${svg("trash")}<span><b>Cancella</b><small>Va nel cestino: la riprendi entro 30 giorni</small></span></button></div>`);
  s.querySelector('[data-m="rin"]').onclick = async () => {
    closeSheet();
    const nuovo = await chiediTesto("Nome della chat", (ch.title || "").split("\n")[0], "Rinomina");
    if (!nuovo || nuovo === ch.title) return;
    ch.title = nuovo.slice(0, 120); salvaChat(ch); if (!A.chat) disegnaChats(); toast("Rinominata");
  };
  s.querySelector('[data-m="via"]').onclick = () => cancellaChat(ch);
}
let verificaN = 0;
async function cancellaChat(ch) {
  const wid = A.wid, mia = ++verificaN;
  const parla = (ch.messages || []).some((m) => m.role === "user");
  const via = async (dopo) => {
    verificaN++;
    try { await Salvataggi.completa(wid, ch.id); await api("DELETE", `workspace/${wid}/chats/${encodeURIComponent(ch.id)}`); } catch (e) { return toast(e.message, true); }
    if (A.wid !== wid) return;
    A.chats = A.chats.filter((c) => c.id !== ch.id);
    if (parla) A.cestino = [{ id: ch.id }, ...(A.cestino || []).filter((c) => c.id !== ch.id)];
    if ($("sheet").classList.contains("open")) closeSheet();
    if (!A.chat) disegnaChats();
    toast(dopo || (parla ? "Chat nel cestino" : "Chat cancellata"));
  };
  if (!parla || isSpecial()) return via();
  const s = sheet(`<h3 class="sh ch-t">${esc((ch.title || "Chat").split("\n")[0])}</h3>
    <div class="ch-att"><i class="spin"></i><span><b>Guardo se si perde qualcosa</b><small>Confronto la chat con la nota e i registri.</small></span></div>
    <div class="row2"><button class="btn" data-no>Annulla</button><button class="btn danger-t" data-su>Cancella senza controllare</button></div>`);
  s.querySelector("[data-no]").onclick = () => { verificaN++; closeSheet(); };
  s.querySelector("[data-su]").onclick = () => via();
  let r;
  try { r = await api("POST", `workspace/${wid}/chats/${encodeURIComponent(ch.id)}/verifica`); } catch (e) { r = { mancanti: [], saltata: e.message }; }
  if (mia !== verificaN || !$("sheet").classList.contains("open")) return;      // nel frattempo hai annullato o già cancellato
  const manca = r.mancanti || [];
  if (!manca.length) return via(r.saltata ? "Chat nel cestino (controllo saltato)" : "Nel cestino · nella nota c'era già tutto");
  const s2 = sheet(`<h3 class="sh ch-t"><span class="num">${manca.length}</span>${manca.length === 1 ? "cosa che non trovo nella nota" : "cose che non trovo nella nota"}</h3>
    <p class="ch-sp">Stanno solo in questa chat. Lascia la spunta a quelle da tenere.</p>
    <div class="ch-manca">${manca.map((m, i) => `<label><input type="checkbox" data-i="${i}" checked><i>${svg("ok")}</i><span>${esc(m)}</span></label>`).join("")}</div>
    <div class="ch-btn"><button class="btn main" data-salva>${svg("note")}Salva nella nota e cancella</button>
      <div class="row2"><button class="btn" data-no>Annulla</button><button class="btn danger-t" data-su>Solo cancella</button></div></div>`, "tall");
  const scelte = () => [...s2.querySelectorAll("input:checked")].map((x) => manca[+x.dataset.i]);
  const agg = () => { const n = scelte().length; s2.querySelector("[data-salva]").disabled = !n; };
  s2.querySelectorAll("input").forEach((x) => x.onchange = agg);
  s2.querySelector("[data-no]").onclick = () => closeSheet();
  s2.querySelector("[data-su]").onclick = () => via();
  s2.querySelector("[data-salva]").onclick = async (e) => {
    const righe = scelte(), b = e.currentTarget;
    b.disabled = true; b.innerHTML = `<i class="spin"></i>Scrivo nella nota…`;
    try {
      await api("POST", `workspace/${wid}/chats/salva-mancanti`, { righe });
      A.nota = null;
      via(righe.length === 1 ? "Salvata nella nota · chat nel cestino" : `${righe.length} cose salvate nella nota · chat nel cestino`);
    } catch (err) { b.disabled = false; b.innerHTML = `${svg("note")}Salva nella nota e cancella`; toast(err.message, true); }
  };
}
async function cestinoSheet() {
  const wid = A.wid;
  const s = sheet(`<h3 class="sh">${svg("trash")}Cestino</h3><div id="cestB"><div class="ch-att"><i class="spin"></i><span><b>Apro il cestino…</b></span></div></div>`, "tall");
  const disegna = (r) => {
    A.cestino = r.voci || [];
    const box = s.querySelector("#cestB"); if (!box) return;
    box.innerHTML = A.cestino.length ? `<p class="ch-sp">Le chat cancellate restano qui ${r.giorni || 30} giorni, poi spariscono da sole.</p>
      <div class="list">${A.cestino.map((c) => `<div class="cest-v"><span class="in"><b>${esc(c.title || "Chat")}</b><small>${c.messaggi} messaggi · cancellata ${ago(c.cancellata)} · ${c.giorni > 1 ? `ancora ${c.giorni} giorni` : c.giorni === 1 ? "ancora 1 giorno" : "ultimo giorno"}</small></span>
        <button class="btn" data-su="${esc(c.id)}">${svg("redo")}Riprendi</button><button class="ib danger-t" data-giu="${esc(c.id)}" aria-label="Elimina per sempre">${svg("x")}</button></div>`).join("")}</div>
      <button class="btn danger-t ch-svuota" id="cestVia">${svg("trash")}Svuota il cestino</button>` : `<p class="ch-vuoto">${svg("trash")}Il cestino è vuoto.</p>`;
    box.querySelectorAll("[data-su]").forEach((b) => b.onclick = async () => {
      try { disegna(await api("POST", `workspace/${wid}/chats/cestino/${encodeURIComponent(b.dataset.su)}`)); } catch (e) { return toast(e.message, true); }
      const chats = await api("GET", `workspace/${wid}/chats`).catch(() => null);
      if (chats && A.wid === wid) { A.chats = Salvataggi.unisci(wid, chats, A.chats).sort((a, c) => (c.updated || 0) - (a.updated || 0)); if (!A.chat && A.tab === "chat") disegnaChats(); }
      toast("Chat ripresa");
    });
    box.querySelectorAll("[data-giu]").forEach((b) => b.onclick = async () => {
      if (!await ask("La elimino per sempre? Da qui non si torna indietro.", "Elimina", true)) return cestinoSheet();
      try { await api("DELETE", `workspace/${wid}/chats/cestino/${encodeURIComponent(b.dataset.giu)}`); } catch (e) { toast(e.message, true); }
      cestinoSheet();
    });
    if (box.querySelector("#cestVia")) box.querySelector("#cestVia").onclick = async () => {
      if (!await ask(`Elimino per sempre ${A.cestino.length === 1 ? "la chat" : "le " + A.cestino.length + " chat"} nel cestino?`, "Svuota", true)) return cestinoSheet();
      try { await api("DELETE", `workspace/${wid}/chats/cestino`); A.cestino = []; toast("Cestino svuotato"); } catch (e) { toast(e.message, true); }
      if (!A.chat && A.tab === "chat") disegnaChats();
    };
    if (!A.chat && A.tab === "chat" && A.wid === wid) { const y = $("corpo").scrollTop; disegnaChats(); $("corpo").scrollTop = y; }
  };
  try { disegna(await api("GET", `workspace/${wid}/chats/cestino`)); } catch (e) { toast(e.message, true); }
}

// ================================================================ chat: elenco
function disegnaChats() {
  const sugg = isSpecial() ? ["Spiegami una cosa in due righe", "Aiutami a scrivere un messaggio", "Traduci in inglese"]
    : ["Riassumi la nota", "Cosa c'è da fare adesso?", "Annota: ", "Cerca nelle fonti…"];
  $("corpo").innerHTML = `<div class="chats">
    <div class="welcome">${tile(ws())}<h2>${isSpecial() ? esc(ws().nome) : `Mino, al lavoro su «${esc(ws().nome)}»`}</h2>${isSpecial() ? "" : `<p class="al-lavoro">Qui vado a fondo: leggo le fonti, ragiono a lungo e metto mano ai fatti.</p>`}
      <div class="sugg">${sugg.map((s) => `<button data-s="${esc(s)}">${esc(s)}</button>`).join("")}</div></div>
    ${A.chats.length ? `<div class="lab">Chat precedenti</div><div class="list">${A.chats.slice(0, 40).map((ch) => `<div class="li-r"><button class="li" data-c="${esc(ch.id)}"><span class="ic">${svg("chat")}</span><span class="in"><b>${esc((ch.title || "Chat").split("\n")[0])}</b><small>${ch.messages?.length || 0} messaggi · ${ago((ch.updated || ch.created) / 1000)}${ch.telefono ? " · dal telefono" : ""}</small></span></button><button class="li-m" data-cm="${esc(ch.id)}" aria-label="Rinomina o cancella">${svg("dots")}</button></div>`).join("")}</div>` : ""}
    ${A.cestino?.length ? `<button class="cestino" id="cestino">${svg("trash")}<span>Cestino · ${A.cestino.length} ${A.cestino.length === 1 ? "chat" : "chat"}</span><small>si riprendono entro 30 giorni</small>${svg("chev")}</button>` : ""}</div>`;
  $("corpo").querySelectorAll("[data-cm]").forEach((b) => b.onclick = () => chatAzioni(A.chats.find((c) => c.id === b.dataset.cm)));
  if ($("cestino")) $("cestino").onclick = cestinoSheet;
  $("corpo").querySelectorAll("[data-c]").forEach((b) => b.onclick = () => { A.chat = A.chats.find((c) => c.id === b.dataset.c); history.pushState({ v: "chat" }, ""); disegnaThread(); disegnaComposer(); scorri(); });
  $("corpo").querySelectorAll("[data-s]").forEach((b) => b.onclick = () => {
    const s = b.dataset.s, inp = $("input");
    if (s.endsWith(": ") || s.endsWith("…")) { inp.value = s.replace("…", " "); inp.focus(); autosize(); return; }
    inp.value = s; invia();
  });
}
function scorri() { const c = $("corpo"); if (c) c.scrollTop = c.scrollHeight; }

// ================================================================ chat: una conversazione
function disegnaThread() {
  const ch = A.chat;
  $("corpo").innerHTML = `<div class="thread" id="thread">${ch.messages.map((m, i) => rigaRiassunto(ch, i) + separatore(ch.messages, i) + msgHtml(m, i)).join("")}</div>`;
  tieniPremuto($("thread"));
  legaThread();
  caricaImmagini($("corpo"));
}
function msgHtml(m, i) {
  const base = `workspace/${A.wid}/`;
  if (m.role === "user") {
    const imgs = (m.imgs || []).map((p) => `<img data-src="${esc(base + p)}" alt="">`).join("");
    const { html: testoH, fuori } = conFonti(m, (p) => `<span class="pin-in">${svg(TIPO_IC[p.tipo] || "file")}${esc(p.nome)}</span>`);
    const pins = fuori.map((p) => `<span class="pin">${svg(TIPO_IC[p.tipo] || "file")}${esc(p.nome)}</span>`).join("");
    return `<div class="msg u" data-i="${i}">${pins ? `<div class="pins">${pins}</div>` : ""}${m.content ? `<div class="bubble">${testoH}</div>` : ""}${imgs ? `<div class="uimgs">${imgs}</div>` : ""}</div>`;
  }
  const live = A.busy && i === A.chat.messages.length - 1;
  let body;
  if (m.error) body = `<p class="err">${esc(m.error)}</p>`;
  else if (live && !m.content && !m.thinking) body = `<div class="wait"><span class="dots3"><i></i><i></i><i></i></span>${esc(m.phase || "sto pensando…")}</div>`;
  else body = renderMd(m.content);
  if (m.thinking) body = `<details class="think"${live && !m.content ? " open" : ""}><summary>${svg("right")}${live && !m.content ? "Sta ragionando…" : `Ha ragionato${m.thinkSecs ? ` per ${fmt(m.thinkSecs)} s` : ""}`}</summary><div>${esc(m.thinking)}</div></details>` + body;
  if (m.azioni?.length) body = `<div class="acts">${m.azioni.map((a) => `<span>${svg(a.fonte ? "file" : "search")}${esc(a.testo)}</span>`).join("")}</div>` + body;
  if (m.proposte?.length) body += `<div class="props">${m.proposte.map((p, k) => propHtml(p, i, k)).join("")}</div>`;
  const LINK = (w) => { let h = w.url; try { h = new URL(w.url).hostname.replace(/^www\./, ""); } catch {} return `<a class="wsrc" href="${esc(w.url)}" target="_blank" rel="noopener">${svg("globe")}${esc(w.titolo || h)}</a>`; };
  const { usati, altri } = live ? { usati: m.web || [], altri: [] } : webUsati(m);
  const web = usati.map(LINK).join("") + (altri.length ? `<details class="web-altri"><summary>${svg("globe")}${altri.length} ${altri.length === 1 ? "risultato" : "risultati"} del web non usati</summary><div class="lista">${altri.map(LINK).join("")}</div></details>` : "");
  const st = m.stats, costo = st?.costo ? ` · ${st.costo < 0.01 ? "<1 cent" : fmt(st.costo * 100, 1) + " cent"}` : "";
  const tags = [m.fonti?.length || m.nota ? `${m.fonti?.length || 0} fonti${m.nota ? " + nota" : ""}` : "", m.usaWeb ? "web" : ""].filter(Boolean).join(" · ");
  return `<div class="msg b${live ? " live" : ""}" data-i="${i}">
    <div class="who"><span class="av mino">${LOGO}</span><b title="${esc(shortName(m.model))}">Mino</b>${tags ? `<small>${tags}</small>` : ""}</div>
    <div class="md">${body}</div>${web ? `<div class="wsrcs">${web}</div>` : ""}${notaAutoHtml(m, i)}${m.rimandi?.length && !live ? `<div class="rimandi">${m.rimandi.map((r) => `<button data-sapere="${esc(r.x)}" style="--c:${esc(r.colore || "#999")}"><i></i><span><b>C'entra con «${esc(r.nome)}»</b>${esc(r.perche)}</span>${svg("right")}</button>`).join("")}</div>` : ""}
    ${live ? "" : `<div class="mfoot"><button data-copy="${i}">${svg("copy")}</button>${i === A.chat.messages.length - 1 ? `<button data-redo>${svg("redo")}Rigenera</button>` : ""}<span>${st?.eval_count ? `${st.prompt_eval_count ? pesoHtml(st) + " · " : ""}${kTok(st.eval_count)} scritti${costo}` : ""}${m.model ? `${st?.eval_count ? " · " : ""}${esc(shortName(m.model))}` : ""}</span></div>`}</div>`;
}
// quanto ha letto il modello per rispondere: tutta la chat, la nota, gli estratti, le fonti citate. Oltre 100k token la chat
// è «pesante»: ogni domanda costa e aspetta di più, e conviene aprirne una nuova
const kTok = (n) => n >= 1000 ? fmt(n / 1000, n >= 100000 ? 0 : 1) + "k" : String(n);
const PROP_IC = { crea_documento: "plus", modifica_documento: "edit", rinomina_fonte: "right", rimuovi_fonte: "trash" };
function propHtml(p, i, k) {
  let prev = "";
  if (p.tipo === "crea_documento") prev = `<div class="pbox">${esc(p.dopo.slice(0, 1500))}${p.dopo.length > 1500 ? "\n…" : ""}</div>`;
  if (p.tipo === "modifica_documento") prev = `<div class="pbox diff">${lineDiff(p.prima, p.dopo)}</div>`;
  if (p.tipo === "rinomina_fonte") prev = `<div class="pline">${esc(p.nome)} → <b>${esc(p.nuovo)}</b></div>`;
  const stato = { "in attesa": `<div class="row2"><button class="btn sm" data-prop="scarta" data-mi="${i}" data-pk="${k}">Scarta</button><button class="btn sm main" data-prop="applica" data-mi="${i}" data-pk="${k}">${svg("ok")}Applica</button></div>`,
    applicata: `<span class="chip ok">${svg("ok")}applicata</span>`, scartata: '<span class="chip">scartata</span>', errore: `<span class="chip bad">non riuscita</span>` }[p.stato] || "";
  return `<div class="prop${p.tipo === "rimuovi_fonte" ? " del" : ""}"><div class="phd">${svg(PROP_IC[p.tipo] || "file")}<b>${esc(p.titolo)}</b></div>${prev}${stato}</div>`;
}
function notaAutoHtml(m, i) {
  const n = m.notaAuto;
  if (!n) return "";
  if (n.stato === "controllo") return `<div class="nauto wait"><span class="spin"></span>Guardo se c'è da aggiornare la nota…</div>`;
  if (n.stato === "errore") return `<div class="nauto bad">${svg("note")}Nota non aggiornata: ${esc((n.errore || "errore").slice(0, 80))}</div>`;
  const off = n.stato === "annullato";
  const righe = n.modifiche.map((x) => x.op === "aggiungi" ? x.righe.map((r) => `<div class="na-add">${esc(r)}</div>`).join("")
    : x.op === "sostituisci" ? `<div class="na-del">${esc(x.vecchia)}</div><div class="na-add">${esc(x.nuova)}</div>` : `<div class="na-del">${esc(x.vecchia)}</div>`).join("");
  return `<details class="nauto${off ? " off" : ""}"><summary>${svg(off ? "redo" : "note")}<b>${off ? "Modifica annullata" : n.parziale ? "Nota aggiornata solo in parte" : "Nota aggiornata"}</b>${svg("chev")}</summary><div class="na-body">${righe}${n.parziale && !off ? `<p class="na-parz">${esc(n.parziale)}. Il resto è qui nella chat: puoi salvarlo tu nella nota.</p>` : ""}${off ? "" : `<button class="btn sm" data-nundo="${i}">${svg("redo")}Annulla</button>`}</div></details>`;
}
function legaThread() {
  const t = $("thread"); if (!t) return;
  t.onclick = async (e) => {
    const b = e.target.closest("button, sup.cite, img[data-src], .code [data-copy]");
    if (!b) return;
    const m = (sel) => A.chat.messages[+b.dataset[sel]];
    if (b.dataset.sapere) return sapereSheet(b.dataset.sapere);
    if (b.matches("sup.cite")) return citazione(b.closest(".msg"), +b.dataset.n);
    if (b.matches("img")) return zoom(b.src);
    if (b.dataset.copy !== undefined && b.closest(".code")) { navigator.clipboard?.writeText(b.closest(".code").querySelector("code").innerText); return toast("Copiato"); }
    if (b.dataset.copy !== undefined) { navigator.clipboard?.writeText(m("copy").content); return toast("Copiato"); }
    if (b.dataset.redo !== undefined) { A.chat.messages.pop(); return genera(A.chat); }
    if (b.dataset.nundo !== undefined) return annullaNota(m("nundo"));
    if (b.dataset.prop) {
      const msg = m("mi"), p = msg.proposte[+b.dataset.pk], chat = A.chat, wid = A.wid;
      if (b.dataset.prop === "scarta") p.stato = "scartata";
      else {
        if (p.tipo === "rimuovi_fonte" && !await ask(`Togliere «${p.nome}»? Finisce nella cartella _rimosse sul Mac.`, "Togli", true)) return;
        try { await api("POST", `workspace/${wid}/applica`, p); p.stato = "applicata"; toast("Fatto"); if (A.wid === wid) caricaFonti(); }
        catch (err) { p.stato = "errore"; p.errore = err.message; toast(err.message, true); }
      }
      salvaChat(chat, wid); if (A.chat === chat) disegnaThread();
    }
  };
}
function citazione(row, n) {
  const m = A.chat.messages[+row.dataset.i], f = m?.fonti?.[n - 1];
  if (!f) return;
  const s = sheet(`<h3 class="sh"><span class="num">${n}</span>${esc(f.nome)}${f.pagina ? ` <small>pag. ${f.pagina}</small>` : ""}</h3>${f.ws_nome ? `<p class="note">dal workspace «${esc(f.ws_nome)}»</p>` : ""}
    <blockquote class="estratto">${esc(f.testo)}</blockquote><button class="btn main wide" id="apriF">${svg("open")}Apri la fonte</button>`);
  s.querySelector("#apriF").onclick = () => { closeSheet(); const w = f.ws || A.wid; apriFonte({ id: f.fonte, nome: f.nome, tipo: f.tipo }, w); };
}
function zoom(src) { sheet(`<img class="zoom" src="${esc(src)}" alt="">`, "full"); }

// ================================================================ il riquadro per scrivere
function disegnaComposer() {
  const c = $("composer"); if (!c) return;
  // si ridisegna a fine risposta (anche con Stop): quello che stavi scrivendo intanto resta, col cursore dov'era
  const prima = $("input"), scritto = prima?.value || "", cur = prima ? [prima.selectionStart, prima.selectionEnd] : null, aFuoco = prima && document.activeElement === prima;
  c.innerHTML = `<div class="comp">
    ${A.pins.length || A.foto.length ? `<div class="att">${A.pins.map((p, k) => `<span class="pin">${svg(TIPO_IC[p.tipo] || "file")}${esc(p.nome)}<button data-xp="${k}">${svg("x")}</button></span>`).join("")}${A.foto.map((f, k) => `<span class="ph"><img src="${f.url}" alt=""><button data-xf="${k}">${svg("x")}</button></span>`).join("")}</div>` : ""}
    <div class="menz" id="menz" role="listbox" hidden></div>
    <div class="box"><button class="ib" id="cam" aria-label="Scatta una foto">${svg("camera")}</button><button class="ib" id="clip" aria-label="Foto dalla galleria">${svg("image")}</button>${isSpecial() ? "" : `<button class="ib" id="atBtn" aria-label="Indica una fonte" title="Indica una foto o un documento (o scrivi @)">${svg("at")}</button>`}
      <textarea id="input" rows="1" placeholder="${A.chat ? "Rispondi…" : "Scrivi…"}" enterkeyhint="enter"></textarea>
      <button class="ib main" id="send" aria-label="Invia">${svg(A.busy ? "stop" : "up")}</button></div>
    <input type="file" id="pick" accept="image/*" multiple hidden><input type="file" id="scatto" accept="image/*" capture="environment" hidden></div>`;
  const inp = $("input");
  if (scritto) { inp.value = scritto; if (cur) inp.setSelectionRange(...cur); }
  inp.oninput = autosize;
  campoConFonti(inp, () => A.pins, (p) => {             // l'etichetta è sparita dal testo: la fonte si stacca
    A.pins = A.pins.filter((x) => x !== p);
    const v = inp.value, c = inp.selectionStart; disegnaComposer();
    const n = $("input"); n.value = v; n.setSelectionRange(c, c); autosize(); n.focus();
  });
  menzioneAggancia(inp);
  $("send").onclick = () => A.busy ? A.ctrl?.abort() : invia();
  $("clip").onclick = () => $("pick").click();
  $("cam").onclick = () => $("scatto").click();       // apre direttamente la fotocamera posteriore
  for (const id of ["pick", "scatto"]) $(id).onchange = async () => { for (const f of $(id).files) A.foto.push(await toJpeg(f)); disegnaComposer(); $("input").focus(); };
  c.querySelectorAll("[data-xp]").forEach((b) => b.onclick = () => { const testo = togliCitazione($("input").value, A.pins[+b.dataset.xp].nome); A.pins.splice(+b.dataset.xp, 1); disegnaComposer(); $("input").value = testo; autosize(); });
  c.querySelectorAll("[data-xf]").forEach((b) => b.onclick = () => { A.foto.splice(+b.dataset.xf, 1); disegnaComposer(); });
  msgModFascetta();
  if (scritto) { autosize(); inp._specchio?.agg(); if (aFuoco) inp.focus(); }
}
// ---------------------------------------------------------------- @: indica una foto o un documento del workspace
// Come sul Mac: scrivi «@» (o tocca il pulsante) e si apre l'elenco delle fonti con le miniature; scrivendo si filtra,
// frecce e Invio sulla tastiera del PC, un tocco sul telefono. La scelta lascia «@nome» nella frase e attacca la fonte.
const MZ = { aperto: false, q: "", sel: 0, voci: [], viaAt: false };
function menzioneAggancia(inp) {
  inp.addEventListener("input", () => {
    const m = inp.value.slice(0, inp.selectionStart).match(/(?:^|\s)@([^\s@]*)$/);
    if (m && !isSpecial()) { MZ.aperto && MZ.viaAt ? (MZ.q = m[1], menzioneDisegna()) : menzioneApri(m[1], true); }
    else if (MZ.aperto && MZ.viaAt) menzioneChiudi();
  });
  inp.addEventListener("keydown", (e) => {
    if (!MZ.aperto) return;
    const n = MZ.voci.length;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") { MZ.sel = n ? (MZ.sel + (e.key === "ArrowDown" ? 1 : n - 1)) % n : 0; menzioneEvidenzia(); }
    else if ((e.key === "Enter" || e.key === "Tab") && !e.isComposing) { if (!n) return; menzioneScegli(MZ.voci[MZ.sel]); }
    else if (e.key === "Escape") menzioneChiudi();
    else return;
    e.preventDefault(); e.stopPropagation();
  }, true);
  const b = $("atBtn");
  if (b) { b.onpointerdown = (e) => e.preventDefault(); b.onclick = () => { MZ.aperto ? menzioneChiudi() : menzioneApri("", false); inp.focus(); }; }
  if (!MZ.fuori) { MZ.fuori = true; document.addEventListener("pointerdown", (e) => { if (MZ.aperto && !e.target.closest("#menz, #atBtn, #input")) menzioneChiudi(); }); }
  const box = $("menz");
  box.addEventListener("pointerdown", (e) => e.preventDefault());          // il campo resta a fuoco (e la tastiera aperta)
  box.addEventListener("click", (e) => { const v = e.target.closest("[data-mf]"); if (v) menzioneScegli(A.fonti.find((f) => f.id === v.dataset.mf)); });
  box.addEventListener("mousemove", (e) => { const v = e.target.closest("[data-k]"); if (v && +v.dataset.k !== MZ.sel) { MZ.sel = +v.dataset.k; menzioneEvidenzia(false); } });
}
async function menzioneApri(q = "", viaAt = false) {
  if (isSpecial()) return;
  Object.assign(MZ, { aperto: true, q, viaAt, sel: 0 });
  menzioneDisegna();
  if (!A.fonti.length) { await caricaFonti(); if (MZ.aperto) menzioneDisegna(); }
}
function menzioneChiudi() { MZ.aperto = false; const b = $("menz"); if (b) { b.hidden = true; b.innerHTML = ""; } $("atBtn")?.classList.remove("on"); }
function menzioneDisegna() {
  const box = $("menz"); if (!box) return;
  const q = MZ.q.toLowerCase(), nelNome = (f) => f.nome.toLowerCase().includes(q);
  MZ.voci = A.fonti.filter((f) => !q || nelNome(f) || (f.extra?.descrizione || "").toLowerCase().includes(q)).sort((a, b) => (q ? nelNome(b) - nelNome(a) : 0)).slice(0, 60);
  MZ.sel = Math.min(MZ.sel, Math.max(0, MZ.voci.length - 1));
  const th = (f) => f.miniatura ? `<img data-src="workspace/${esc(A.wid)}/${esc(f.miniatura)}" alt="">` : svg(TIPO_IC[f.tipo] || "file");
  const righe = MZ.voci.map((f, k) => `<button class="mzv" data-mf="${esc(f.id)}" data-k="${k}" role="option"><span class="th${f.tipo === "foto" ? " foto" : ""}">${th(f)}</span>
    <span class="in"><b>${esc(f.nome)}</b><small>${esc(f.tipo)}${f.size ? ` · ${sizeTxt(f.size)}` : ""}${f.extra?.descrizione ? ` · ${esc(f.extra.descrizione.split("\n")[0].slice(0, 90))}` : ""}</small></span>
    ${A.pins.some((p) => p.fonte === f.id) ? `<span class="ok">${svg("ok")}</span>` : ""}</button>`).join("");
  const tot = A.fonti.length;
  box.innerHTML = `<div class="mzh">${svg("at")}<b>Indica una fonte</b>${q ? `<em>«${esc(MZ.q)}»</em>` : ""}<span class="cnt">${q ? `${MZ.voci.length} di ${tot}` : `${tot} ${tot === 1 ? "fonte" : "fonti"}`}</span></div>`
    + (righe ? `<div class="mzl">${righe}</div>` : `<p class="vuoto">${tot ? "Nessuna fonte con questo nome" : "Carico le fonti…"}</p>`)
    + `<div class="mzp"><span><kbd>↑</kbd><kbd>↓</kbd> scegli</span><span><kbd>Invio</kbd> cita</span><span><kbd>Esc</kbd> chiudi</span></div>`;
  box.hidden = false; $("atBtn")?.classList.add("on");
  caricaImmagini(box);
  menzioneEvidenzia();
}
function menzioneEvidenzia(scorri = true) {
  const box = $("menz"); if (!box) return;
  box.querySelectorAll(".mzv").forEach((v, k) => v.classList.toggle("on", k === MZ.sel));
  if (scorri) box.querySelector(".mzv.on")?.scrollIntoView({ block: "nearest" });
}
function menzioneScegli(f) {
  if (!f) return;
  const t = $("input"), pos = t.selectionStart;
  let prima = t.value.slice(0, pos);
  if (MZ.viaAt) prima = prima.replace(/@[^\s@]*$/, "");
  else if (prima && !/\s$/.test(prima)) prima += " ";
  const dopo = t.value.slice(pos).replace(/^[^\s]*/, MZ.viaAt ? "" : "$&");
  const ins = "@" + f.nome + (/^\s/.test(dopo) ? "" : " ");
  const testo = prima + ins + dopo, cur = (prima + ins).length;
  menzioneChiudi();
  if (!A.pins.some((p) => p.fonte === f.id)) A.pins.push({ fonte: f.id, nome: f.nome, tipo: f.tipo });
  disegnaComposer();                                       // la pillola sopra il campo
  const n = $("input"); n.value = testo; n.setSelectionRange(cur, cur); autosize(); n.focus();
}
function autosize() { const t = $("input"); if (!t) return; t.style.height = "auto"; t.style.height = Math.min(t.scrollHeight, 160) + "px"; t._specchio?.agg(); }
async function toJpeg(file, lato = 1600) {
  const img = await createImageBitmap(file);
  const k = Math.min(1, lato / Math.max(img.width, img.height)), cv = document.createElement("canvas");
  cv.width = Math.round(img.width * k); cv.height = Math.round(img.height * k);
  cv.getContext("2d").drawImage(img, 0, 0, cv.width, cv.height);
  const blob = await new Promise((r) => cv.toBlob(r, "image/jpeg", 0.85));
  const b64s = await new Promise((r) => { const fr = new FileReader(); fr.onload = () => r(fr.result.split(",")[1]); fr.readAsDataURL(blob); });
  return { blob, b64: b64s, url: URL.createObjectURL(blob) };
}
async function invia() {
  if (A.busy) return;
  const text = $("input").value.trim();
  if (!text && !A.foto.length && !A.pins.length) return;
  const model = modello();
  if (!model) return toast("Nessun modello cloud disponibile", true);
  if (!A.chat) {
    A.chat = { id: Math.random().toString(36).slice(2, 10), title: (text || "Foto").slice(0, 60), created: Date.now(), updated: Date.now(), messages: [], telefono: true };
    A.chats.unshift(A.chat); history.pushState({ v: "chat" }, "");
  }
  const foto = A.foto, pins = A.pins, chat = A.chat, wid = A.wid;      // da qui ci sono attese: tutto resta su questa chat
  A.foto = []; A.pins = [];
  const vecchia = msgModApplica(A.chat);                // «Modifica e rimanda»: la domanda vecchia e la sua risposta escono
  const msg = { role: "user", content: text || (pins.length ? "Leggi la fonte indicata e dimmi in breve cosa contiene." : "Cosa vedi in questa immagine?"), imgs: [], t: Date.now() };
  if (pins.length) msg.pins = pins;
  if (vecchia?.imgs?.length) msg.imgs.push(...vecchia.imgs);
  chat.messages.push(msg);
  A.busy = true; salvaChat(chat, wid);                  // la domanda è al sicuro prima di tutto il resto
  $("input").value = ""; autosize();
  disegnaThread(); disegnaComposer(); scorri();
  for (const f of foto) {
    try { const r = await api("POST", `workspace/${wid}/carica?dove=allegati&nome=foto.jpg`, null, { corpo: new Uint8Array(await f.blob.arrayBuffer()), ct: "image/jpeg" }); msg.imgs.push(r.file); blobs.set(`workspace/${wid}/${r.file}`, f.url); }
    catch (e) { toast("Foto non inviata: " + e.message, true); }
  }
  genera(chat, foto.map((f) => f.b64), wid);
}

// ================================================================ la risposta (come generate() della pagina del Mac, solo cloud)
async function genera(chat, freshImages, wid = A.wid) {
  const model = modello(), info = minfo(model), w = A.wss.find((x) => x.id === wid) || ws(), speciale = !A.wss.some((x) => x.id === wid);
  const lastUser = [...chat.messages].reverse().find((m) => m.role === "user");
  const reply = { role: "assistant", content: "", model, phase: "", t: Date.now() };
  const wantWeb = A.srv?.web_motore !== "spento";        // il web è uno strumento: il modello cerca solo quando serve
  chat.messages.push(reply); chat.updated = Date.now();
  A.busy = true; A.ctrl = new AbortController();
  const ridisegna = () => { if (A.chat !== chat || A.tab !== "chat") return; const row = $("thread")?.querySelector(`.msg[data-i="${chat.messages.length - 1}"]`); if (row) { row.outerHTML = msgHtml(reply, chat.messages.length - 1); } const t = $("corpo"); if (t && t.scrollHeight - t.scrollTop - t.clientHeight < 220) scorri(); };
  disegnaThread(); disegnaComposer(); scorri();
  const t0 = performance.now(); let first = 0, lastPaint = 0;
  try {
    let system = "Rispondi in italiano, in modo chiaro e concreto. L'utente ti scrive dal telefono: vai al punto, niente preamboli." + `\n\nOggi è ${oggi()}.` + DATA_REGOLA;
    const rules = "\n\nRegole: usa note ed estratti quando sono pertinenti; quando usi un estratto citalo col suo numero tra parentesi quadre, per esempio [2]. "
      + "Se le fonti non bastano dillo chiaramente, poi rispondi con quello che sai distinguendo ciò che viene dalle fonti da ciò che è conoscenza generale. "
      + "Non inventare numeri, date o nomi." + (wantWeb ? " Se ti servono informazioni dal web hai lo strumento cerca_web: usalo solo quando serve davvero (prezzi, schede tecniche, manuali, notizie), scrivi tu una ricerca breve e precisa, e cita con un link Markdown le pagine che usi." : "");
    const users = chat.messages.filter((m) => m.role === "user").slice(-2).map((m) => m.content);
    const tools = !speciale && info?.strumenti !== false;
    if (tools) system += `\n\nPuoi usare gli strumenti sui file del workspace «${w.nome}»: elenca_fonti, leggi_fonte (testo intero), cerca_fonti; `
      + "e puoi PROPORRE crea_documento, modifica_documento (solo testi .md .txt .csv), rinomina_fonte, rimuovi_fonte. "
      + "Le proposte compaiono all'utente con un'anteprima e si eseguono solo se lui preme «Applica»: non dire mai che una modifica è fatta. "
      + "Usa gli strumenti quando l'utente chiede di creare, cambiare, riordinare o togliere file, o quando gli estratti non bastano. "
      + "La nota del workspace non si cambia con questi strumenti: si aggiorna da sola dopo ogni risposta.";
    if (!speciale) {
      reply.phase = "cerco nelle fonti…"; ridisegna();
      const ctx = await api("POST", `workspace/${wid}/contesto`, { domanda: users.join("\n"), k: 6, nota_max: 80000 });
      reply.fonti = ctx.estratti.map((e) => ({ fonte: e.fonte, nome: e.nome, pagina: e.pagina, tipo: e.tipo, testo: e.testo.slice(0, 600) }));
      reply.nota = !!ctx.nota.trim();
      system += `\n\nSei MyMind, l'assistente personale del workspace «${w.nome}».`;
      if (ctx.nota.trim()) system += `\n\n## Nota del workspace (memoria di lungo periodo, COMPLETA: la vedi tutta, non a estratti)\n${ctx.nota.trim()}`;
      if (ctx.estratti.length) system += "\n\n## Estratti dalle fonti del workspace\n" + ctx.estratti.map((e, k) => `[${k + 1}] ${e.nome}${e.pagina ? `, pag. ${e.pagina}` : ""}${tools ? ` (id ${e.fonte})` : ""}\n${e.testo}`).join("\n\n");
      system += rules + (notaAutoOn(model)
        ? " La nota si aggiorna da sola dopo ogni tua risposta: un archivista rilegge lo scambio e ci mette quello che conta (fatti, numeri, "
          + "decisioni, correzioni). Se l'utente ti dà informazioni nuove o ti chiede di annotare, correggere o togliere qualcosa, rispondi "
          + "normalmente e conferma in breve: non dirgli che deve aggiornarla lui e non dire che non puoi."
          + " Se in questa chat, prima, hai scritto che la nota si aggiorna solo con un pulsante o che non puoi cambiarla, valeva allora: adesso non vale più, non ripeterlo."
        : " Non modifichi tu la nota: dal Mac l'utente può aggiornarla con «Aggiorna la nota».");
    }
    // fonti indicate: il testo intero va dentro il messaggio che le indica, come un documento allegato
    const pinned = [], owner = new Map(), docs = new Map();
    for (const m of [...chat.messages].reverse()) for (const p of m.pins || []) if (!owner.has(p.fonte)) { owner.set(p.fonte, m); pinned.push(p); }
    // si riallegano (testo e immagini) solo le fonti citate nelle ultime 3 domande: quelle di giorni fa costavano
    // decine di migliaia di token a ogni messaggio. Le vecchie restano una riga col nome, e si possono rileggere.
    const recenti = new Set(chat.messages.filter((m) => m.role === "user").slice(-3).flatMap((m) => (m.pins || []).map((p) => p.fonte)));
    if (pinned.length && !speciale) {
      reply.phase = "leggo le fonti indicate…"; ridisegna();
      let budget = 150000;
      for (const p of pinned) {
        if (!recenti.has(p.fonte)) continue;
        if (budget < 500) break;
        const r = await api("GET", `workspace/${wid}/fonti/${p.fonte}/intero?max=${budget}`).catch(() => null);
        if (!r) continue;
        if (info?.vede && ["pdf", "foto"].includes(p.tipo)) r.immagini = (await api("GET", `workspace/${wid}/fonti/${p.fonte}/immagini?max=8`).catch(() => ({}))).immagini || [];
        docs.set(p.fonte, r); budget -= r.testo.length;
      }
      system += "\n\nNel messaggio dell'utente «@nome» segna il punto della frase in cui cita quella fonte (per esempio «quando l'interruttore @interruttore1.jpg è spento»): "
        + "è il documento allegato con lo stesso nome, e la frase va letta riferendo ogni @ al suo documento."
        + "\n\nQuando l'utente indica una fonte, il suo testo completo è allegato al suo messaggio tra <documento> e </documento>: "
        + "è di quel documento che parla («questa scheda», «questi pannelli»…), leggilo e usalo; ha la precedenza sugli estratti. "
        + "Se ci sono anche le immagini delle pagine o la foto, per tabelle, numeri e targhette fidati delle immagini: il testo estratto può mescolare le colonne.";
      reply.indicate = pinned.filter((p) => recenti.has(p.fonte)).map((p) => ({ fonte: p.fonte, nome: p.nome }));
    }
    const attached = (m) => (m.pins || []).filter((p) => owner.get(p.fonte) === m).map((p) => {
      const d = docs.get(p.fonte);
      return d ? `\n\n<documento nome="${d.nome}"${tools ? ` id="${p.fonte}"` : ""}>\n${d.testo}\n</documento>` : (recenti.has(p.fonte) ? `\n\n[l'utente ha indicato «${p.nome}», ma il testo non è disponibile]` : `\n\n[qui l'utente citava la fonte «${p.nome}»${tools ? ` (id ${p.fonte})` : ""}: non è più allegata per intero; ` + (tools ? "se ti serve, rileggila con leggi_fonte]" : "se ti serve, chiedi all'utente di citarla di nuovo]"));
    }).join("");
    const riass = await comprimi(chat,
      (b) => api("POST", `workspace/${wid}/riassunto`, b, { attesa: 240e3 }),
      () => { reply.phase = "riassumo la parte vecchia della chat…"; ridisegna(); });
    if (riass) { system += REGOLA_RIASSUNTO + riass.testo; salvaChat(chat, wid); }
    const msgs = chat.messages.slice(riass ? riass.fino : 0, -1).filter((m) => !m.error);
    const history = msgs.map((m) => ({ role: m.role, content: timbro(m) + m.content + (m.role === "user" ? attached(m) : "") + (m.imgs?.length && m !== lastUser ? `\n[${m.imgs.length} immagine/i allegate in precedenza]` : "") }));
    msgs.forEach((m, k) => { const imgs = (m.pins || []).filter((p) => owner.get(p.fonte) === m).flatMap((p) => docs.get(p.fonte)?.immagini || []); if (imgs.length) history[k].images = imgs; });
    if (freshImages?.length) history[history.length - 1].images = [...(history[history.length - 1].images || []), ...freshImages];
    else if (lastUser?.imgs?.length) {                     // rigenerazione: ricarico le foto dell'ultima domanda
      const again = await Promise.all(lastUser.imgs.map(async (p) => {
        const b = await Tunnel.blob(`workspace/${wid}/${p}`);
        return await new Promise((r) => { const fr = new FileReader(); fr.onload = () => r(fr.result.split(",")[1]); fr.readAsDataURL(b); });
      }));
      history[history.length - 1].images = [...(history[history.length - 1].images || []), ...again];
    }
    history.unshift({ role: "system", content: system });
    reply.phase = "chiedo a " + shortName(model) + "…"; ridisegna();
    const body = { model, messages: history, stream: true, think: false, web: wantWeb, strumenti: tools ? wid : undefined, mino: speciale ? undefined : wid, options: { temperature: 0.6, num_predict: 32000 } };
    let buf = "";
    const w2 = await Tunnel.chiama("POST", "openrouter/chat", { corpo: body, segnale: A.ctrl.signal, attesa: 180e3, onPezzo: (testo) => {
      buf += testo;
      let nl;
      while ((nl = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, nl).trim(); buf = buf.slice(nl + 1);
        if (!line) continue;
        let j; try { j = JSON.parse(line); } catch { continue; }
        if (j.error) { reply.error = "Errore: " + j.error; continue; }
        const m = j.message || {};
        if (m.thinking) { first = first || performance.now(); reply.thinking = (reply.thinking || "") + m.thinking; }
        if (m.content) { first = first || performance.now(); if (reply.thinking && !reply.content) reply.thinkSecs = (performance.now() - first) / 1000; reply.content += m.content; }
        if (m.citazioni) reply.web = [...(reply.web || []), ...m.citazioni];
        if (m.azione) { (reply.azioni ||= []).push(m.azione); reply.phase = m.azione.testo.toLowerCase() + "…"; if (m.azione.memoria) { A.nota = null; A.mem = null; setTimeout(() => caricaAvvisi(), 400); } }
        if (m.proposta) (reply.proposte ||= []).push(m.proposta);
        if (j.done) { reply.stats = j; if (j.ricerche_web) reply.usaWeb = true; }
      }
      const now = performance.now();
      if (now - lastPaint > 90) { lastPaint = now; ridisegna(); }
    } });
    if (w2.st >= 400) { let j = {}; try { j = JSON.parse(w2.parti.join("")); } catch {} throw new Error(j.errore || w2.errore || `errore ${w2.st}`); }
  } catch (e) {
    if (e.name === "AbortError") reply.content += reply.content ? "\n\n*(interrotta)*" : "*(interrotta)*";
    else reply.error = "Errore: " + e.message;
  }
  delete reply.phase;
  A.busy = false; A.ctrl = null; chat.updated = Date.now();
  if (!speciale && notaAutoOn(model) && !reply.error && reply.content.trim() && !reply.content.endsWith("*(interrotta)*")) autoNota(chat, reply, wid);
  if (!reply.error && reply.content.trim() && !reply.content.endsWith("*(interrotta)*")) cercaRimandi(chat, reply, wid);
  salvaChat(chat, wid);
  if (A.chat === chat) { disegnaThread(); disegnaComposer(); }
  navigator.vibrate?.(12);
}
// Dopo la risposta: questa cosa c'entra con un altro workspace? Se sì compare un rimando sotto, che apre «Tutto su…»
async function cercaRimandi(chat, reply, wid) {
  const domanda = chat.messages.slice(0, chat.messages.indexOf(reply)).reverse().find((m) => m.role === "user")?.content || "";
  const r = await api("POST", "rimandi", { ws: wid, domanda, risposta: reply.content.slice(0, 800) }).catch(() => null);
  if (!r?.rimandi?.length) return;
  reply.rimandi = r.rimandi; salvaChat(chat, wid); aggiornaMsg(chat, reply);
}
async function autoNota(chat, reply, wid) {
  const prima = chat.messages.slice(0, chat.messages.indexOf(reply)).reverse().find((m) => m.role === "user");
  const i = chat.messages.indexOf(prima), lui = chat.messages[i - 2], mio = chat.messages[i - 1];
  const contesto = lui?.role === "user" && mio?.role === "assistant" ? `UTENTE: ${lui.content.slice(0, 1200)}\n\nASSISTENTE: ${mio.content.slice(0, 1800)}` : "";
  reply.notaAuto = { stato: "controllo" }; aggiornaMsg(chat, reply);
  try {
    const r = await api("POST", `workspace/${wid}/nota/auto`, { domanda: prima?.content || "", risposta: reply.content, contesto, chat: chat.id, pos: chat.messages.indexOf(reply) });
    if (r.modifiche.length || r.parziale) { reply.notaAuto = { stato: "fatto", modifiche: r.modifiche, parziale: r.parziale }; A.nota = null; navigator.vibrate?.([10, 60, 10]); }
    else delete reply.notaAuto;
  } catch (e) { reply.notaAuto = { stato: "errore", errore: e.message }; }
  salvaChat(chat, wid); aggiornaMsg(chat, reply);
}
function aggiornaMsg(chat, m) {
  if (A.chat !== chat || A.tab !== "chat") return;
  const i = chat.messages.indexOf(m), row = $("thread")?.querySelector(`.msg[data-i="${i}"]`);
  if (row) row.outerHTML = msgHtml(m, i);
}
async function annullaNota(m) {
  const inv = [], chat = A.chat, wid = A.wid;         // mentre il Mac risponde puoi aver aperto altro: vale dov'eri
  for (const x of [...m.notaAuto.modifiche].reverse()) {
    if (x.op === "aggiungi") inv.push(...x.righe.map((r) => ({ op: "elimina", vecchia: r })));
    else if (x.op === "sostituisci") inv.push({ op: "sostituisci", vecchia: x.nuova, nuova: x.vecchia });
    else inv.push({ op: "aggiungi", sezione: x.sezione, righe: [x.vecchia] });
  }
  try { await api("POST", `workspace/${wid}/nota/modifiche`, { modifiche: inv }); m.notaAuto.stato = "annullato"; if (A.wid === wid) A.nota = null; salvaChat(chat, wid); aggiornaMsg(chat, m); toast("Modifica alla nota annullata"); }
  catch (e) { toast(e.message, true); }
}
// I salvataggi (uno per volta per chat, ripetuti finché il Mac non conferma) sono in comune.js, uguali al Mac.
const salvaChat = (chat, wid = A.wid) => Salvataggi.salva(chat, wid);
Salvataggi.casa = {
  invia: (wid, id, corpo) => api("POST", `workspace/${wid}/chats/${encodeURIComponent(id)}/cambia`, corpo),
  arrivata: (chat, wid, r, guarita) => {
    if (guarita) toast("Chat salvata sul Mac");
    if (A.wid !== wid) return;
    if (r.cancellata) { A.chats = A.chats.filter((c) => c !== chat); if (A.chat !== chat && A.tab === "chat" && !A.chat) disegnaChats(); return; }
    if (r.chat && A.chat === chat && !A.busy) disegnaThread();        // il Mac aveva scritto nella stessa chat: è arrivata anche la sua parte
  },
  fallita: () => toast("Chat non ancora salvata sul Mac: riprovo da solo", true),
  stato: () => dipingiSalvataggi(),
};
// in alto, sotto il nome del workspace: si vede solo quando il salvataggio tarda o non riesce
function dipingiSalvataggi() {
  const el = $("salvaStato"); if (!el) return;
  const s = Salvataggi.stato(), n = Salvataggi.voci.size;
  el.className = "salva-stato " + s; el.hidden = s !== "errore";
  if (s === "errore") { el.innerHTML = `${svg("redo")}<span>${n === 1 ? "Una chat non è ancora sul Mac" : `${n} chat non sono ancora sul Mac`}</span><b>Riprova</b>`; el.onclick = () => Salvataggi.riprova(); }
}
// torni sull'app dopo aver scritto dal Mac: ricarico le chat del workspace aperto
async function ricaricaChats() {
  const wid = A.wid;
  if (!wid || A.busy || !A.sec) return;
  const srv = await api("GET", `workspace/${wid}/chats`).catch(() => null);
  if (!srv || A.wid !== wid || A.busy) return;
  A.chats = Salvataggi.unisci(wid, srv, A.chats).sort((a, b) => (b.updated || 0) - (a.updated || 0));
  if (A.chat && !A.chats.includes(A.chat)) A.chat = A.chats.find((c) => c.id === A.chat.id) || A.chat;
  if (A.tab === "chat") { if (A.chat) { disegnaThread(); } else disegnaTab(); }
}

// ================================================================ nota
// Quello che scrivi sta in Bozze (comune.js), per workspace. Sul telefono la bozza si conserva chiusa come gli appunti
// della coda: si rilegge solo a telefono sbloccato, in chiaro non ci va mai.
Bozze.casa = {
  coda: Promise.resolve(),
  salva: (wid, corpo) => api("PUT", `workspace/${wid}/nota`, corpo),
  rileggi: (wid) => api("GET", `workspace/${wid}/nota`),
  tieni(wid, b) {
    this.coda = this.coda.then(async () => {                // in fila: una bozza chiusa non deve tornare per una scrittura in ritardo
      const c = await caches.open("mmt-bozze"), k = "bozza/" + encodeURIComponent(wid);
      if (!b) await c.delete(k); else if (Busta.pronta()) await c.put(k, new Response(new Blob([await Busta.sigilla(b)])));
    }).catch(() => {});
  },
  async prendi(wid) {
    try { const r = await (await caches.open("mmt-bozze")).match("bozza/" + encodeURIComponent(wid)); return r ? await Busta.dissigilla(await r.arrayBuffer(), A.sec) : null; } catch { return null; }
  },
};
async function disegnaNota() {
  const c = $("corpo"), wid = A.wid, qui = () => A.wid === wid && A.tab === "nota";
  if (!A.nota) {
    if (!Bozze.aperta(wid)) c.innerHTML = `<div class="nota"><div class="sk-lines"><i></i><i></i><i></i><i></i></div></div>`;
    try { const [n] = await Promise.all([api("GET", `workspace/${wid}/nota`), Bozze.riprendi(wid)]); if (A.wid === wid) A.nota = n; }
    catch (e) { if (qui() && !Bozze.aperta(wid)) c.innerHTML = `<p class="vuoto">${esc(e.message)}</p>`; return; }
    if (!qui()) return;
  }
  const b = Bozze.di(wid);
  if (Bozze.aperta(wid)) {
    if ($("notaTxt")?.dataset.ws === wid) return notaStatoScrittura();          // la stai già scrivendo: il testo non si ridisegna sotto le dita
    c.innerHTML = `<div class="nota edit"><textarea id="notaTxt" data-ws="${esc(wid)}" spellcheck="true" aria-label="Testo della nota">${esc(b.testo)}</textarea>
      <p class="salva-stato" id="noteStato" role="status"></p>
      <div class="row2 sticky"><button class="btn" id="nAnn">Annulla</button><button class="btn main" id="nSalva">${svg("ok")}Salva</button></div></div>`;
    $("notaTxt").oninput = (e) => { Bozze.scrivi(wid, e.target.value); notaStatoScrittura(); };
    $("nAnn").onclick = async () => {
      if (Bozze.sporca(wid) && !await ask("Butto quello che hai scritto? La nota resta com'era.", "Butta", true)) return;
      Bozze.chiudi(wid); if (qui()) { c.innerHTML = ""; disegnaNota(); }
    };
    $("nSalva").onclick = () => salvaNota(wid);
    notaStatoScrittura();
    return;
  }
  c.innerHTML = `<div class="nota"><div class="nhead"><span>${svg("note")}aggiornata ${ago(A.nota.aggiornata)}</span><span class="nhead-b"><button class="btn sm" id="nReg">${svg("layers")}Registri</button><button class="btn sm" id="nEdit">${svg("edit")}Modifica</button></span></div>
    ${A.nota.ricerca_errore ? `<div class="bozza-avviso">${svg("note")}<span><b>La nota è salvata, ma la ricerca non l'ha ancora letta</b></span><button class="btn sm" id="nRicerca">Riprova</button></div>` : ""}${b ? bozzaAvviso(b) : ""}<article class="md carta" id="memCorpo">${A.nota.testo.trim() ? (A.mem?.agg === A.nota.aggiornata ? "" : renderMd(A.nota.testo)) : '<p class="vuoto">La nota è vuota. Scrivi in chat cosa ricordare («annota che…») e si riempie da sola.</p>'}</article></div>`;
  $("nEdit").onclick = () => { Bozze.apri(wid, A.nota); disegnaNota(); };
  if ($("nRicerca")) $("nRicerca").onclick = async () => { await api("POST", `workspace/${wid}/fonti/nota/rifai`, {}).catch((e) => toast(e.message, true)); setTimeout(() => { if (qui()) memRicarica(); }, 2500); };
  if (b) {
    c.querySelector("[data-bz=su]").onclick = () => { b.aperta = true; disegnaNota(); };
    c.querySelector("[data-bz=via]").onclick = async () => { if (await ask("Scarto la bozza? La nota resta com'è.", "Scarta", true)) { Bozze.chiudi(wid); if (qui()) disegnaNota(); } };
  }
  $("nReg").onclick = () => registroSheet();
  if (A.nota.testo.trim()) memDisegna();
}
// le tre lenti sulla memoria (il codice che le disegna è più sotto, uguale a quello del Mac)
async function memDisegna() {
  const wid = A.wid, agg = A.nota.aggiornata;
  if (A.mem?.agg !== agg || A.mem.wid !== wid) {
    const d = await api("GET", `workspace/${wid}/memoria`).catch(() => null);
    if (!d || A.wid !== wid) return;
    A.mem = { agg, wid, d };
  }
  const dis = () => {
    const c = $("memCorpo"); if (!c || A.wid !== wid || A.tab !== "nota" || Bozze.aperta(wid) || !A.mem.d.argomenti.length) return;
    c.classList.add("mem-carta");
    c.innerHTML = memHtml(A.mem.d, A.lente || "argomenti");
    memLega(c, { lente: (l) => { A.lente = l; dis(); $("corpo").scrollTop = 0; }, fatto: memFatto, cosa: memCosa });
  };
  dis();
}
const memChiama = (wid) => (m, pezzo, body) => api(m, `workspace/${wid}/${pezzo}`, body);
const memApriDi = (wid) => wid === A.wid ? memApri : { ...memApri, cosa: (id) => memCosa(id, wid), fatto: (id) => memFatto(id, wid),
  registro: () => toast("Apri «" + (A.wss.find((x) => x.id === wid)?.nome || wid) + "» per vedere il suo registro"),
  chat: () => toast("Quella chat è in «" + (A.wss.find((x) => x.id === wid)?.nome || wid) + "»") };
const memApri = {
  cosa: (id) => memCosa(id), fatto: (id) => memFatto(id), registro: () => registroSheet(),
  chiedi: (titolo, valore) => chiediTesto(titolo, valore),
  chat: (id) => {
    const c = A.chats.find((x) => x.id === id); if (!c) return toast("Quella chat non c'è più", true);
    closeSheet(); A.tab = "chat"; A.chat = c; history.pushState({ v: "chat" }, ""); schermoWs();
  },
  altrove: async (ws, id) => { closeSheet(); history.back(); setTimeout(async () => { await apriWs(ws, "nota"); memCosa(id); }, 350); },
};
function notaStatoScrittura() {
  const el = $("noteStato"), b = Bozze.di(A.wid); if (!el || !b) return;
  const altra = b.rev && A.nota?.rev && A.nota.rev !== b.rev;
  el.className = "salva-stato" + (b.errore ? " errore" : "");
  el.textContent = b.inCorso ? "Salvataggio…" : b.errore ? "Non salvata: il testo è qui, riprova" : altra ? "Intanto la nota è cambiata: salvando vedi le differenze" : Bozze.sporca(A.wid) ? "Da salvare" : "";
  $("nSalva").disabled = !!b.inCorso; $("notaTxt").readOnly = !!b.inCorso;
}
async function salvaNota(wid) {
  const b = Bozze.di(wid); if (!b || b.inCorso) return;
  const arrivata = (n) => { if (A.wid !== wid) return; A.nota = n; A.mem = null; if (A.tab === "nota") { if (!Bozze.aperta(wid)) $("corpo").innerHTML = ""; disegnaNota(); } };
  b.errore = "";
  const p = Bozze.salva(wid); if (A.wid === wid) notaStatoScrittura();
  let r;
  try { r = await p; } catch (e) { b.errore = e.message; toast("Nota non salvata: " + e.message, true); return notaStatoScrittura(); }
  if (!r) return;
  if (r.ok) { toast("Nota salvata"); return arrivata(r.ok); }
  if (A.wid !== wid) return toast("La nota dell'altro workspace è cambiata mentre la salvavi: la bozza è ancora lì", true);
  arrivata(r.conflitto);
  notaConflitto(b, r.conflitto, {
    mostra: (html) => sheet(`<div class="cf">${html}</div>`, "tall"),
    chiudi: () => closeSheet(),
    salva: (testo) => { Bozze.metti(wid, testo, r.conflitto); if (A.wid === wid && A.tab === "nota") { $("corpo").innerHTML = ""; disegnaNota(); } salvaNota(wid); },
    scarta: () => { Bozze.chiudi(wid); arrivata(r.conflitto); toast("Tenuta quella del Mac"); },
  });
}
async function memRicarica() { A.nota = null; A.mem = null; if (A.tab === "nota") await disegnaNota(); caricaAvvisi?.(); }
async function memFatto(id, w) {                        // w: un altro workspace (quando lo apre Mino)
  const wid = w || A.wid, memApri = memApriDi(wid), s = sheet(`<div id="memFoglio"><div class="sk-lines"><i></i><i></i><i></i></div></div>`, "tall");
  let f; try { f = await api("GET", `workspace/${wid}/fatti/${encodeURIComponent(id)}`); } catch (e) { toast(e.message, true); return closeSheet(); }
  const box = s.querySelector("#memFoglio"); if (!box) return;
  box.innerHTML = memFattoHtml(f);
  memFattoLega(box, f, memChiama(wid), async (nuovo) => { await memRicarica(); nuovo ? memFatto(nuovo, wid) : closeSheet(); }, memApri);
}
async function memCosa(id, w) {
  const wid = w || A.wid, memApri = memApriDi(wid), s = sheet(`<div id="memFoglio"><div class="sk-lines"><i></i><i></i><i></i></div></div>`, "tall");
  let c; try { c = await api("GET", `workspace/${wid}/cose/${encodeURIComponent(id)}`); } catch (e) { toast(e.message, true); return closeSheet(); }
  const box = s.querySelector("#memFoglio"); if (!box) return;
  box.innerHTML = memCosaHtml(c, new Date().toLocaleDateString("sv"));
  memCosaLega(box, c, memChiama(wid), async () => { await memRicarica(); memCosa(c.id, wid); }, memApri);
}


// ---------------------------------------------------------------- registri: le cose che si ripetono, coi conti fatti dal Mac
// La nota racconta, i registri contano: una serie per ogni cosa che si ripete (un sacco aperto, una pulizia, una lettura).
// Le righe arrivano da sole da appunti e chat; qui si guardano, si correggono e se ne aggiungono a mano.
const REG_TIPO = { scorta: "scorta", evento: "si ripete", misura: "misura" };
const REG_EVENTI = { scorta: ["aperto", "finito", "comprato"], evento: ["fatto"], misura: ["lettura"] };
const regData = (g) => new Date(g + "T12:00").toLocaleDateString("it-IT", { weekday: "short", day: "numeric", month: "short" });
const regNum = (x, d = 2) => x == null ? "" : Number(x).toLocaleString("it-IT", { maximumFractionDigits: d });
// ================================================================ memoria: tre lenti sugli stessi fatti
// La memoria di un workspace sono fatti collegati (li tiene il Mac). Qui si guardano in tre modi: per argomento (com'è la
// nota), per cosa (tutto quello che riguarda l'incubatrice, il mangime…), per tempo (cosa è successo e cosa deve succedere).
// Toccando un fatto si vede da dove viene e cosa c'era prima. Questo pezzo è uguale sul Mac e sul telefono.
const MEM_PRIMO = "main";      // la classe del pulsante principale in questa app
const MEM_TIPI = { dato: ["Dato", "file"], decisione: ["Decisione", "bulb"], evento: ["È successo", "history"], previsto: ["Previsto", "bell"],
  da_fare: ["Da fare", "ok"], manca: ["Manca un dato", "search"], misura: ["Misura", "layers"], testo: ["Testo", "note"] };
const MEM_DA = { chat: "chat", appunto: "edit", fonte: "file", mano: "edit", nota: "note", registro: "layers" };
const MEM_GENERI = { oggetto: "oggetto", scorta: "scorta", luogo: "luogo", persona: "persona", fornitore: "fornitore", attivita: "attività", animale: "animali", documento: "documento" };
const memInl = (t) => renderMd(t).trim().replace(/^<p>/, "").replace(/<\/p>$/, "");
const memGiorno = (g, corto) => new Date(g + "T12:00").toLocaleDateString("it-IT", corto ? { day: "numeric", month: "short" }
  : { weekday: "long", day: "numeric", month: "long", ...(g.slice(0, 4) !== String(new Date().getFullYear()) ? { year: "numeric" } : {}) });
const memQuando = (t) => t ? new Date(t * 1000).toLocaleString("it-IT", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "";
const memAperto = (f) => f.stato === "vale" && !f.zitto && ["da_fare", "previsto", "manca"].includes(f.tipo);
const memRisposta = (v, t) => `Risposta a un dato che mancava («${v.testo}»): ${t}`;

// Mino sul telefono: un pulsante sempre presente. Un tocco lo apre; tenuto premuto ti ascolta, e quando lo lasci la frase parte.
const MINO_CASA = {
  tocco: true,
  api: (m, pezzo, body) => api(m, pezzo, m === "GET" || m === "DELETE" ? undefined : body),
  flusso: async (corpo, suRiga) => {
    const riga = ((corpo, suRiga) => { let buf = ""; return (t) => { buf += t; let nl; while ((nl = buf.indexOf("\n")) >= 0) { const l = buf.slice(0, nl).trim(); buf = buf.slice(nl + 1); if (l) { try { suRiga(JSON.parse(l)); } catch {} } } }; })(corpo, suRiga);
    await Tunnel.chiama("POST", "mino", { corpo, attesa: 180e3, onPezzo: riga });
    riga("\n");
  },
  dove: () => A.wid && !isSpecial() ? { ws: A.wid, nome: ws().nome } : {},
  fatto: (id, w) => memFatto(id, w), cosa: (id, w) => memCosa(id, w),
  dopo: () => { A.nota = null; A.mem = null; if (A.wid && A.tab === "nota") disegnaNota(); caricaAvvisi(); caricaPosta(); },
  apri: () => minoApri(),
  aperto: () => { if (!history.state?.mino) history.pushState({ mino: 1 }, ""); },      // così il tasto Indietro lo chiude
  chiudi: () => { if (history.state?.mino) history.back(); else minoChiudi(); },
  voceAperta: () => { if (!history.state?.voce) history.pushState({ mino: 1, voce: 1 }, ""); },      // un passo anche per la voce: Indietro la chiude
  voceChiudi: () => { if (history.state?.voce) history.back(); else minoVoceChiudi(); },
  aConversazione: () => { minoVoceChiudi(); if (history.state?.voce) history.replaceState({ mino: 1 }, ""); minoApri(); },   // dal nucleo alla conversazione scritta, senza un passo in più
  audio: async (testo, velocita) => {                   // l'audio della frase arriva dal Mac attraverso il ponte, a pezzi
    const w = await Tunnel.chiama("POST", "mino/voce", { corpo: { testo, velocita, voce: MV.voce, formato: MV_FORMATO }, attesa: 90e3 });
    return w.st >= 400 || w.errore || /json|text/.test(w.ct || "") ? null : new Blob(w.parti.map((x) => unb64(x)), { type: w.ct || "audio/ogg" });
  },
  ascolta: async (audio, q) => Tunnel.json("POST", "mino/ascolta?" + new URLSearchParams(q), new Uint8Array(await audio.arrayBuffer()), { ct: "application/octet-stream", attesa: 60e3 }),      // l'audio di una frase, cifrato, fino al Mac → le parole
};
function minoBottone() {                                  // compare dopo lo sblocco, sparisce al blocco
  if ($("minoBtn") || !A.sec) return;
  const b = document.createElement("button"); b.id = "minoBtn"; b.setAttribute("aria-label", "Mino"); b.innerHTML = LOGO + "<b>Mino</b>";
  document.body.appendChild(b); minoPulsante(b);
}
function minoVia() { if (mvAperto()) minoVoceChiudi(); $("minoParla")?.remove(); $("minoBtn")?.remove(); $("mino")?.remove(); document.body.classList.remove("mino-aperto"); Object.assign(Mino, { msgs: [], vivo: null, caricato: false }); }
// ================================================================ Mino: l'assistente a cui si parla
// Una conversazione sola, uguale su Mac e telefono. Non ci sono modi da scegliere: gli dici una cosa e la annota, gli chiedi
// una cosa e la cerca, gli chiedi di fare e fa, ci ragioni e non scrive niente. Sotto i suoi messaggi compaiono le carte di
// ciò che ha fatto (con «Annulla»), i fatti che cita si toccano, e le risposte già pronte si mandano con un tocco.
// Questo pezzo è uguale nelle due app; ognuna gli dà MINO_CASA: come parlare col Mac e cosa aprire.
const Mino = { msgs: [], vivo: null, caricato: false, oggi: "", ascolto: null };
const minoAperto = () => !!document.getElementById("mino")?.classList.contains("open");
const MINO_OP = { nuovo: ["plus", "Annotato"], cambiato: ["edit", "Cambiato"], chiuso: ["ok", "Chiuso"], lasciato: ["x", "Lasciato perdere"], zittito: ["bell", "Non te lo ricordo più"], tolto: ["trash", "Tolto"] };

async function registroSheet() {
  const wid = A.wid, chiama = (m, pezzo, body) => api(m, `workspace/${wid}/registro` + (pezzo ? "/" + pezzo : ""), body);
  const s = sheet(`<div class="registri"><h3 class="sh">${svg("layers")}Registri<small>i conti li fa il Mac</small></h3><div id="regCorpo"><div class="sk-lines"><i></i><i></i><i></i><i></i></div></div></div>`, "tall");
  const dis = (d) => {
    const c = s.querySelector("#regCorpo"); if (!c) return;
    c.innerHTML = regHtml(d);
    regLega(c, d, chiama, dis);
  };
  try { dis(await chiama("GET")); } catch (e) { const c = s.querySelector("#regCorpo"); if (c) c.innerHTML = `<p class="vuoto">${esc(e.message)}</p>`; }
}

// ================================================================ fonti
async function caricaFonti() {
  const wid = A.wid;
  try { const f = await api("GET", `workspace/${wid}/fonti`); if (A.wid !== wid) return; A.fonti = f; } catch { return; }
  if ($("sottoWs")) $("sottoWs").textContent = `${A.fonti.length} fonti`;
  if (A.tab === "fonti") disegnaListaFonti();
  if (A.fonti.some((f) => LAVORA.includes(f.stato))) setTimeout(() => A.wid === wid && A.tab === "fonti" && caricaFonti(), 4000);
}
function disegnaFonti() {
  $("corpo").innerHTML = `<div class="fonti">
    <div class="fbar"><label class="search">${svg("search")}<input id="fq" placeholder="Cerca per nome" value="${esc(A.cerca)}" autocomplete="off"></label></div>
    <div class="chipsrow">${[["tutte", "Tutte"], ["foto", "Foto"], ["pdf", "PDF"], ["documento", "Documenti"], ["testo", "Testi"]].map(([k, l]) => `<button data-f="${k}" class="${A.filtro === k ? "on" : ""}">${l}</button>`).join("")}</div>
    <div class="list" id="flist"></div>
    <div class="addbar"><button class="btn main" id="scatta">${svg("image")}Scatta</button><button class="btn" id="aggiungi">${svg("upload")}Foto o PDF</button></div>
    <input type="file" id="fcam" accept="image/*" capture="environment" hidden><input type="file" id="ffile" accept="image/*,application/pdf" multiple hidden></div>`;
  $("fq").oninput = () => { A.cerca = $("fq").value; disegnaListaFonti(); };
  $("corpo").querySelectorAll("[data-f]").forEach((b) => b.onclick = () => { A.filtro = b.dataset.f; $("corpo").querySelectorAll("[data-f]").forEach((x) => x.classList.toggle("on", x === b)); disegnaListaFonti(); });
  $("scatta").onclick = () => $("fcam").click();
  $("aggiungi").onclick = () => $("ffile").click();
  $("fcam").onchange = () => manda($("fcam").files);
  $("ffile").onchange = () => manda($("ffile").files);
  disegnaListaFonti();
}
function disegnaListaFonti() {
  const el = $("flist"); if (!el) return;
  const q = A.cerca.trim().toLowerCase();
  const fs = A.fonti.filter((f) => (A.filtro === "tutte" || f.tipo === A.filtro) && (!q || f.nome.toLowerCase().includes(q)));
  el.innerHTML = fs.length ? fs.map((f) => `<button class="li f" data-fid="${esc(f.id)}"><span class="th">${f.miniatura ? `<img data-src="workspace/${esc(A.wid)}/${esc(f.miniatura)}" alt="">` : svg(TIPO_IC[f.tipo] || "file")}</span>
      <span class="in"><b>${esc(f.nome)}</b><small>${LAVORA.includes(f.stato) ? `<em class="lav">${esc(f.stato)}…</em>` : f.stato === "errore" ? '<em class="bad">non letta</em>' : esc(f.tipo)}${f.size ? ` · ${sizeTxt(f.size)}` : ""} · ${ago(f.aggiunta)}</small></span></button>`).join("")
    : `<p class="vuoto">${A.fonti.length ? "Nessuna fonte con questo filtro." : "Ancora nessuna fonte. Scatta una foto o manda un PDF: arriva sul Mac e viene letta e catalogata."}</p>`;
  el.querySelectorAll("[data-fid]").forEach((b) => b.onclick = () => apriFonte(A.fonti.find((f) => f.id === b.dataset.fid), A.wid));
  caricaImmagini(el);
}
async function manda(files) {
  const lista = [...files], male = [], wid = A.wid; if (!lista.length) return;   // il workspace è quello di quando le hai scelte
  for (const f of lista) {
    const k = { cosa: "carico" }, di = lista.length > 1 ? ` (${lista.indexOf(f) + 1} di ${lista.length})` : ""; toast(`Mando «${f.name}»${di}…`, false, { ...k, lavoro: true });
    try {
      const foto = f.type.startsWith("image/");
      const dati = foto ? await toJpeg(f, 2400) : null;
      const corpo = new Uint8Array(await (foto ? dati.blob : f).arrayBuffer());
      const nome = foto ? f.name.replace(/\.(heic|heif|png|webp)$/i, ".jpg") : f.name;
      await api("POST", `workspace/${wid}/carica?nome=${encodeURIComponent(nome)}`, null, { corpo, ct: f.type || "application/octet-stream", attesa: 180e3 });
      toast(lista.length > 1 ? `${lista.indexOf(f) + 1 - male.length} di ${lista.length} arrivate: le leggo e le catalogo` : "Arrivata: la leggo e la catalogo", false, k);
    } catch (e) { male.push(f.name); toast(`«${f.name}» non inviata: ${e.message}`, true, { cosa: "carico-" + f.name }); }
  }
  if (A.wid === wid) caricaFonti();
}
async function apriFonte(f, wid) {
  if (!f) return;
  const base = `workspace/${wid}/fonti/${f.id}`;
  const s = sheet(`<div class="fsheet"><div class="fprev" id="fprev"><span class="spin"></span></div>
    <h3 class="sh">${svg(TIPO_IC[f.tipo] || "file")}<span id="fnome">${esc(f.nome)}</span></h3>
    ${f.stato && f.stato !== "pronta" ? `<p class="note">stato: ${esc(f.stato)}</p>` : ""}
    <div class="fbtns"><button class="btn main" id="fChiedi">${svg("chat")}Chiedi in chat</button><button class="btn" id="fApri">${svg("open")}Apri</button>
      <button class="btn" id="fRin">${svg("edit")}Rinomina</button><button class="btn danger-t" id="fVia">${svg("trash")}Togli</button></div></div>`, "tall");
  const prev = s.querySelector("#fprev");
  if (f.tipo === "foto") {
    Tunnel.blob(`${base}/file`).then((b) => { prev.innerHTML = `<img src="${URL.createObjectURL(b)}" alt="">`; prev.querySelector("img").onclick = (e) => zoom(e.target.src); }).catch((e) => prev.textContent = e.message);
  } else {
    api("GET", `${base}/testo`).then((pezzi) => {
      const t = pezzi.map((p) => p.testo).join("\n\n");
      prev.innerHTML = `<div class="ftxt">${t ? esc(t.slice(0, 6000)) + (t.length > 6000 ? "\n…" : "") : '<span class="vuoto">Nessun testo letto.</span>'}</div>`;
    }).catch((e) => prev.textContent = e.message);
  }
  s.querySelector("#fChiedi").onclick = () => {
    closeSheet();
    const go = () => {
      A.pins.push({ fonte: f.id, nome: f.nome, tipo: f.tipo }); A.tab = "chat"; A.chat = null; schermoWs();
      const inp = $("input"); if (inp) { inp.value = `@${f.nome} `; autosize(); inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length); }   // il segnaposto, e scrivi intorno
    };
    if (wid !== A.wid) apriWs(wid).then(go); else go();
  };
  s.querySelector("#fApri").onclick = async (e) => {
    const b = e.currentTarget; b.disabled = true; b.innerHTML = `<span class="spin"></span>Scarico…`;
    try {
      const blob = await Tunnel.blob(`${base}/file`), a = document.createElement("a");
      a.href = URL.createObjectURL(blob); a.download = f.file || f.nome; document.body.appendChild(a); a.click(); a.remove();
    } catch (err) { toast(err.message, true); }
    b.disabled = false; b.innerHTML = `${svg("open")}Apri`;
  };
  s.querySelector("#fRin").onclick = async () => {
    closeSheet();
    const nuovo = await chiediTesto("Nuovo nome", f.nome.replace(/\.[^.]+$/, ""), "Rinomina");
    if (!nuovo) return;
    try { await api("PATCH", base, { nome: nuovo.trim() }); toast("Rinominata"); closeSheet(); caricaFonti(); } catch (err) { toast(err.message, true); }
  };
  s.querySelector("#fVia").onclick = async () => {
    closeSheet();
    if (!await ask(`Togliere «${f.nome}» dal workspace? Il file finisce in _rimosse sul Mac, da dove si recupera.`, "Togli", true)) return;
    try { await api("DELETE", base); toast("Tolta"); caricaFonti(); } catch (err) { toast(err.message, true); }
  };
}

// ================================================================ indietro di Android, avvio
addEventListener("popstate", (e) => {
  if (popAtteso) {                                     // è il ritorno chiesto da closeSheet, non il tasto Indietro
    popAtteso = false;
    if ($("sheet").classList.contains("open")) history.pushState({ sheet: 1 }, "");   // nel frattempo se n'è aperto un altro
    else if (minoAperto() && !history.state?.mino) history.pushState({ mino: 1 }, "");   // o si è aperto Mino: il suo passo va rimesso
    return;
  }
  if ($("sheet").classList.contains("open")) return closeSheet(true);
  if (mvAperto()) return minoVoceChiudi();              // il tasto Indietro chiude prima la voce…
  if (minoAperto()) return minoChiudi();                // …poi Mino, e si resta dove si era
  if (!A.sec) return;
  if (A.busy && A.chat) { history.pushState({ v: "chat" }, ""); return toast("Sta rispondendo: aspetta o premi ■"); }
  const v = e.state?.v;
  if (A.chat && v !== "chat") {
    A.chat = null;
    if (v === "ws") {                                       // un passo solo, dalla chat al workspace
      if (A.tab === "chat") { disegnaTab(); return; }       // sulla scheda Chat: torna all'elenco
      history.back(); return;                               // su Nota o Fonti la chat non si vede: prosegue fino alla home
    }
  }
  if (A.wid && v !== "ws" && v !== "chat") { casa(); carica(); }
});
function avvio() {
  const nuovo = leggiAbbinamento();
  if (nuovo) return /Android/.test(navigator.userAgent) && !NATIVO.app ? sceltaApp(nuovo) : creaPin(nuovo);
  // scorciatoia «Annota» dall'icona dell'app: si apre già sul foglio, senza PIN
  const vuoleAnnotare = new URLSearchParams(location.search).has("annota");
  if (vuoleAnnotare) history.replaceState(null, "", location.pathname);
  if (Cassa.c()) {
    // sbloccata da poco: si riapre senza PIN (il tempo lo decidi tu, menu → «Chiedi il PIN»)
    Ricordo.riapri().then((sec) => {
      if (sec && !(sec.scade && sec.scade * 1000 < Date.now())) entra(sec); else sblocca();
      if (vuoleAnnotare && Busta.pronta()) annotaSheet();
    });
    return;
  }
  nessunAbbinamento();
}
if ("serviceWorker" in navigator && location.protocol === "https:" && !NATIVO.app) navigator.serviceWorker.register("sw.js").catch(() => {});
avvio();
controllaVersione();
addEventListener("mmt-condiviso", () => { if (A.sec && A.macOk && !$("sheet").classList.contains("open")) apriCondivisa(); else dipingiAttesa(); });
const condivisionePersa = () => toast("Non sono riuscito a prendere quello che hai condiviso: forse il telefono è senza spazio. Riprova dall'altra app", true);
addEventListener("mmt-condiviso-persa", condivisionePersa);
addEventListener("mmt-condiviso-indietro", () => toast("Quello che hai condiviso è al sicuro sul telefono, ma non riesco ancora ad aprirlo: ci riprovo da solo"));
if (/[?&]condivisione=persa/.test(location.search)) { history.replaceState(null, "", location.pathname + location.hash); setTimeout(condivisionePersa, 600); }
