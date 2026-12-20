// MyMind · il codice in comune fra la pagina del Mac (web/) e l'app del telefono (tascabile/): Mino, la memoria a
// fatti, i registri, il testo delle risposte. UN file solo: il Mac lo prende da qui (server.py lo serve come /comune.js),
// il telefono lo pubblica con sé. Solo dichiarazioni di funzioni: lo stato e le costanti stanno in app.js, che lo
// carica dopo. Quello che cambia fra Mac e telefono (minoVoceApri, mvAscolta…) resta nei due app.js.
"use strict";

// separatore quando cambia giorno, come su WhatsApp: solo tra messaggi che hanno l'orario (quelli vecchi non ce l'hanno)
function giornoDi(t) {
  const d = new Date(t), oggiD = new Date(), ieri = new Date(Date.now() - 864e5);
  if (d.toDateString() === oggiD.toDateString()) return "Oggi";
  if (d.toDateString() === ieri.toDateString()) return "Ieri";
  return d.toLocaleDateString("it-IT", { weekday: "long", day: "numeric", month: "long", ...(d.getFullYear() !== oggiD.getFullYear() ? { year: "numeric" } : {}) });
}

function conFonti(m, chip) {
  let html = esc(m.content || ""); const fuori = [];
  for (const p of [...(m.pins || [])].sort((a, b) => b.nome.length - a.nome.length)) {   // i nomi lunghi prima: «foto (2)» non diventa «foto»
    const re = new RegExp("@" + reEsc(esc(p.nome)), "g");
    if (re.test(html)) html = html.replace(re, () => chip(p)); else fuori.push(p);
  }
  return { html, fuori };
}

// Etichette dal vivo nel campo di scrittura. Una textarea non può contenere etichette vere: sotto il testo c'è uno
// «specchio» con gli stessi caratteri e a capo, che disegna una pillola dietro a ogni @fonte. In più l'@fonte si comporta
// da etichetta: Backspace/Canc la tolgono intera, non ci si scrive dentro, e se sparisce dal testo la fonte si stacca.
function campoConFonti(t, pinsDi, stacca) {
  if (t._specchio) return t._specchio;
  const sp = document.createElement("div"); sp.className = "specchio"; sp.setAttribute("aria-hidden", "true");
  t.parentNode.insertBefore(sp, t);
  if (getComputedStyle(t.parentNode).position === "static") t.parentNode.style.position = "relative";
  t.style.position = "relative"; t.style.zIndex = 1;
  const COPIA = ["fontFamily", "fontSize", "fontWeight", "fontStyle", "letterSpacing", "wordSpacing", "lineHeight", "textIndent", "tabSize",
    "paddingTop", "paddingRight", "paddingBottom", "paddingLeft", "borderTopWidth", "borderRightWidth", "borderBottomWidth", "borderLeftWidth", "textTransform"];
  const gettoni = () => {                                   // dove stanno le @fonte nel testo: [{da, a, p}]
    const v = t.value, out = [];
    for (const p of [...pinsDi()].sort((x, y) => y.nome.length - x.nome.length)) {
      const k = "@" + p.nome;
      for (let i = v.indexOf(k); i >= 0; i = v.indexOf(k, i + 1)) if (!out.some((g) => i < g.a && i + k.length > g.da)) out.push({ da: i, a: i + k.length, p });
    }
    return out.sort((x, y) => x.da - y.da);
  };
  const agg = () => {
    const cs = getComputedStyle(t);
    for (const k of COPIA) sp.style[k] = cs[k];
    Object.assign(sp.style, { top: t.offsetTop + "px", left: t.offsetLeft + "px", width: t.offsetWidth + "px", height: t.offsetHeight + "px" });
    let html = "", da = 0; const v = t.value;
    for (const g of gettoni()) { html += esc(v.slice(da, g.da)) + "<mark>" + esc(v.slice(g.da, g.a)) + "</mark>"; da = g.a; }
    sp.innerHTML = html + esc(v.slice(da)) + "​";
    sp.scrollTop = t.scrollTop;
  };
  const dentro = (pos) => gettoni().find((g) => pos > g.da && pos < g.a);
  const cancella = (e, indietro) => {                      // via l'etichetta intera, e lo spazio che la seguiva
    if (t.selectionStart !== t.selectionEnd) return false;
    const pos = t.selectionStart;
    const g = gettoni().find((x) => indietro ? pos > x.da && pos <= x.a : pos >= x.da && pos < x.a);
    if (!g) return false;
    e.preventDefault();
    const fine = t.value[g.a] === " " && (g.da === 0 || t.value[g.da - 1] === " ") ? g.a + 1 : g.a;
    t.setRangeText("", g.da, fine, "start"); t.dispatchEvent(new Event("input", { bubbles: true }));
    return true;
  };
  // sulle tastiere Android il keydown dice spesso solo «Unidentified»: beforeinput invece dice sempre che si cancella
  t.addEventListener("beforeinput", (e) => {
    if (e.inputType === "deleteContentBackward") cancella(e, true);
    else if (e.inputType === "deleteContentForward") cancella(e, false);
  });
  t.addEventListener("keydown", (e) => {
    if (e.isComposing || t.selectionStart !== t.selectionEnd) return;
    const pos = t.selectionStart;
    if ((e.key === "Backspace" && cancella(e, true)) || (e.key === "Delete" && cancella(e, false))) return;
    if (e.key.length === 1 && !e.ctrlKey && !e.metaKey) {  // si scrive accanto all'etichetta, mai dentro
      const d = dentro(pos); if (d) t.setSelectionRange(d.a, d.a);
    }
  });
  t.addEventListener("input", () => {
    const vive = new Set(gettoni().map((g) => g.p));
    for (const p of [...pinsDi()]) if (!vive.has(p) && p._nelTesto) stacca(p);
    for (const p of vive) p._nelTesto = true;           // da qui in poi questa fonte vive nel testo: se sparisce, si stacca
    agg();
  });
  t.addEventListener("scroll", () => { sp.scrollTop = t.scrollTop; });
  // il campo può spostarsi senza cambiare testo (sopra compare l'anteprima della fonte scelta): riallineo anche allora
  const ro = new ResizeObserver(() => agg());
  ro.observe(t); ro.observe(t.parentNode); if (t.parentNode.parentNode) ro.observe(t.parentNode.parentNode);
  const poi = () => { agg(); requestAnimationFrame(agg); };    // e un giro dopo il disegno, per sicurezza
  t._specchio = { agg: poi };
  agg();
  return t._specchio;
}

async function comprimi(chat, chiedi, fase) {
  const ms = chat.messages, ultimo = ms.length - 1;  // l'ultimo è la risposta che sta per arrivare
  let r = chat.riassunto && chat.riassunto.fino <= ultimo ? chat.riassunto : null;
  const da = r ? r.fino : 0;
  const peso = ms.slice(da, ultimo).reduce((a, m) => a + (m.error ? 0 : (m.content || "").length), 0);
  if (peso < COMPRIMI.soglia) return r;
  let fino = ultimo - COMPRIMI.coda;
  while (fino > da && ms[fino].role !== "user") fino--;             // la parte intera comincia con una tua domanda
  if (fino <= da) return r;
  fase();
  const blocco = ms.slice(da, fino).filter((m) => !m.error).map((m) => ({ role: m.role, content: m.content, t: m.t }));
  const out = await chiedi({ precedente: r?.testo || "", messaggi: blocco }).catch(() => null);
  if (!out?.testo) return r;                         // non è riuscito: per questa volta va la chat intera (o il riassunto di prima)
  chat.riassunto = { fino, testo: out.testo, quando: Date.now() };
  return chat.riassunto;
}

function rigaRiassunto(chat, i) {
  const r = chat.riassunto;
  if (!r || r.fino !== i) return "";
  return `<details class="riass"><summary>${svg("layers")}<span>Fin qui la chat è riassunta per il modello</span><small>${new Date(r.quando).toLocaleString("it-IT", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</small></summary><div class="md">${renderMd(r.testo)}</div></details>`;
}

// Con il web acceso, la ricerca parte dalla tua domanda così com'è e il motore restituisce sempre qualcosa, anche fuori tema
// («togli dalle note…» → pagine sulle recensioni). Sotto la risposta restano i link che il modello ha davvero citato nel testo;
// gli altri stanno in una riga chiusa.
function webUsati(m) {
  const testo = m.content || "", usati = [], altri = [];
  for (const w of m.web || []) {
    let chiave = w.url;
    try { const u = new URL(w.url); chiave = u.hostname.replace(/^www\./, "") + u.pathname.replace(/\/$/, ""); } catch {}
    (testo.includes(w.url) || testo.includes(chiave) ? usati : altri).push(w);
  }
  return { usati, altri };
}

function separatore(msgs, i) {
  const m = msgs[i]; if (!m.t) return "";
  let prima = null;
  for (let k = i - 1; k >= 0; k--) if (msgs[k].t) { prima = msgs[k].t; break; }
  return prima && new Date(prima).toDateString() === new Date(m.t).toDateString() ? "" : `<div class="giorno"><span>${giornoDi(m.t)}</span></div>`;
}

function tex(src) {
  const par = (x) => /^[\w.^]+$/.test(x.trim()) ? x.trim() : `(${x.trim()})`, g = String.raw`\{([^{}]*)\}`;
  let s = esc(src.trim());
  for (let i = 0; i < 3; i++) s = s   // tre giri: bastano per \frac dentro \text e simili
    .replace(new RegExp(String.raw`\\(?:text|mathrm|mathbf|textbf|mathit|operatorname|mbox)\s*` + g, "g"), "$1")
    .replace(new RegExp(String.raw`\\[dt]?frac\s*` + g + String.raw`\s*` + g, "g"), (_, a, b) => `${par(a)}⁄${par(b)}`)
    .replace(new RegExp(String.raw`\\sqrt\s*` + g, "g"), "√$1");
  return `<span class="tex">${s
    .replace(/\^\s*\{?\\circ\}?/g, "°")
    .replace(/\\([a-zA-Z]+|&amp;|[,;:! %$#_{}])/g, (m, c) => c in TEX ? TEX[c] : c)
    .replace(/\^\{([^{}]*)\}|\^([^\s{}])/g, (_, a, b) => `<sup>${a ?? b}</sup>`)
    .replace(/_\{([^{}]*)\}|_([A-Za-z0-9])/g, (_, a, b) => `<sub>${a ?? b}</sub>`)
    .replace(/[{}]/g, "")}</span>`;
}

// `…` è codice solo se lo sembra davvero (=, parentesi di funzione, percorsi, file.ext, byte esadecimali, snake_case…):
// «RESET», «DC INPUT», «45,5 V» sono etichette e restano nel carattere del testo, senza il riquadro in monospace
function sembraCodice(t) {
  const x = t.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&");
  if (/^[<>≤≥]=?\s?[\d.,]+\s?[a-zA-Zµ%°]*$/.test(x)) return false;      // «< 50 ms», «> 3 s»
  return /[=\\{}\[\];$#@|&_"'`]|->|=>|::|[<>](?!=?\s?[\d.,])|^>|~\//.test(x)
    || /^(git|npm|npx|pip3?|python3?|node|brew|cd|ls|curl|sudo|ssh|docker|chmod|open|swiftc)\s/.test(x) || /\w\(/.test(x) || /(^|\s)[.~]?\/\w|\w\/[\w-]+\.\w+/.test(x)
    || /\w\.[a-z]{2,5}\b/.test(x) || /[a-z]{2,}[A-Z][a-z]/.test(x) || /^-{1,2}[a-z]/.test(x) || /^([0-9A-F]{2}\s){3,}/.test(x);
}

function inline(s) {
  // «\.» «\*» e simili del Markdown: il carattere va mostrato com'è, senza barra e senza formattare
  const kept = [], formule = [];
  s = String(s ?? "").replace(/\$\$(.+?)\$\$|\\\((.+?)\\\)|\$(?=\S)([^$\n]*?[^\s$])\$(?!\d)/g, (m, a, b, c) => {
    if (c != null && !/[\\^_]/.test(c)) return m;      // «costa 5$ o 10$»: niente barre né apici, non è una formula
    formule.push(tex(a ?? b ?? c)); return `\u0002${formule.length - 1}\u0002`;
  }).replace(/\\([\\`*_{}\[\]()#+\-.!|>~])/g, (_, c) => { kept.push(c); return `\u0001${kept.length - 1}\u0001`; });
  return esc(s)
    .replace(/`([^`]+)`/g, (_, c) => sembraCodice(c) ? `<code>${c}</code>` : `<span class="etic">${c}</span>`)
    .replace(/\*\*(\S(?:.*?\S)??)\*\*(?!\*)/g, "<strong>$1</strong>")
    .replace(/(^|[\s(])\*([^*\n]+)\*(?=[\s).,;:!?]|$)/g, "$1<em>$2</em>")
    .replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>')
    .replace(/(^|[^\w\]>])\[(\d{1,2})\](?!\()/g, '$1<sup class="cite" data-n="$2">$2</sup>')
    .replace(/\u0001(\d+)\u0001/g, (_, i) => esc(kept[+i]))
    .replace(/\u0002(\d+)\u0002/g, (_, i) => formule[+i]);
}

function highlight(code, lang) {
  const hash = /^(py|python|sh|bash|zsh|shell|rb|ruby|yaml|yml|r|toml)$/i.test(lang);
  const re = new RegExp(String.raw`(\/\*[\s\S]*?\*\/|\/\/[^\n]*${hash ? String.raw`|#[^\n]*` : ""})|("(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|\x60(?:\\.|[^\x60\\])*\x60)|\b(\d+(?:\.\d+)?)\b|\b([A-Za-z_]\w*)(\s*\()?`, "g");
  let out = "", last = 0, m;
  while ((m = re.exec(code))) {
    out += esc(code.slice(last, m.index));
    if (m[1]) out += `<span class="c">${esc(m[1])}</span>`;
    else if (m[2]) out += `<span class="s">${esc(m[2])}</span>`;
    else if (m[3]) out += `<span class="n">${m[3]}</span>`;
    else if (KW.has(m[4])) out += `<span class="k">${m[4]}</span>${m[5] || ""}`;
    else if (m[5]) out += `<span class="f">${m[4]}</span>${m[5]}`;
    else out += m[4];
    last = re.lastIndex;
  }
  return out + esc(code.slice(last));
}

function renderMd(src) {
  const out = [];
  String(src || "").split(/```/).forEach((part, i) => {
    if (i % 2) {
      const nl = part.indexOf("\n");
      const lang = nl >= 0 ? part.slice(0, nl).trim() : "";
      const code = (nl >= 0 ? part.slice(nl + 1) : "").replace(/\n$/, "");
      out.push(`<div class="code"><div class="code-head"><span>${esc(lang || "codice")}</span><button data-copy>${svg("copy")}Copia</button></div><pre><code>${highlight(code, lang)}</code></pre></div>`);
      return;
    }
    let list = null, para = [], table = null;
    const flushP = () => { if (para.length) { out.push("<p>" + para.map(inline).join("<br>") + "</p>"); para = []; } };
    // liste annidate vere: ogni voce può avere una sottolista (rientro maggiore), così i sottopunti non prendono un numero
    let pila = [];
    const listaHtml = (l) => `<${l.tag}${l.start > 1 ? ` start="${l.start}"` : ""}>${l.items.map((it) => `<li>${it.h}${it.kids ? listaHtml(it.kids) : ""}</li>`).join("")}</${l.tag}>`;
    const flushL = () => { if (list) { out.push(listaHtml(list)); list = null; pila = []; } };
    const voce = (ind, tag, start, h) => {
      while (pila.length > 1 && ind < pila.at(-1).ind) pila.pop();
      let top = pila.at(-1);
      if (top && ind > top.ind && top.items.length) {
        const ultima = top.items.at(-1);
        if (!ultima.kids || ultima.kids.tag !== tag) ultima.kids = { tag, start, ind, items: [] };
        pila.push(top = ultima.kids);
      } else if (!top || (pila.length === 1 && top.tag !== tag)) {
        flushL(); list = top = { tag, start, ind, items: [] }; pila = [list];
      }
      top.items.push({ h, kids: null });
    };
    const flushT = () => {
      if (!table) return;
      const rows = table.filter((r) => !/^\s*\|?\s*:?-{2,}/.test(r));
      out.push("<table>" + rows.map((r, ri) => "<tr>" + r.replace(/^\s*\||\|\s*$/g, "").split("|").map((c) => ri ? `<td>${inline(c.trim())}</td>` : `<th>${inline(c.trim())}</th>`).join("") + "</tr>").join("") + "</table>");
      table = null;
    };
    for (const raw of unisciFormule(part).split("\n")) {
      const line = raw.replace(/\s+$/, "");
      let m;
      if (/^\s*\|.*\|\s*$/.test(line)) { flushP(); flushL(); (table = table || []).push(line); continue; }
      flushT();
      if (!line.trim()) { flushP(); flushL(); continue; }
      if ((m = line.match(/^(\s*)[-*•+]\s+(.*)/))) {
        flushP();
        voce(m[1].length, "ul", 1, inline(m[2]));
      } else if ((m = line.match(/^(\s*)(\d+)[.)]\s+(.*)/))) {
        flushP();
        voce(m[1].length, "ol", +m[2], inline(m[3]));
      } else if ((m = line.match(/^#{1,6}\s+(.*)/))) {
        flushP(); flushL(); out.push(`<h3>${inline(m[1])}</h3>`);
      } else if ((m = line.match(/^\s*>\s?(.*)/))) {
        flushP(); flushL(); out.push(`<blockquote>${inline(m[1])}</blockquote>`);
      } else if (/^(-{3,}|\*{3,})$/.test(line.trim())) {
        flushP(); flushL(); out.push("<hr>");
      } else { flushL(); para.push(line); }
    }
    flushT(); flushP(); flushL();
  });
  return out.join("");
}

function pesoHtml(s) {
  if (!s?.prompt_eval_count) return "";
  const n = s.prompt_eval_count, liv = n > 100000 ? " pesante" : n > 50000 ? " medio" : "";
  const tit = n > 100000 ? "Chat pesante: a ogni domanda il modello rilegge tutto questo. Per risparmiare tempo e soldi apri una nuova chat (la nota del workspace resta)."
    : "Token letti dal modello per questa risposta: chat, nota, estratti e fonti citate.";
  return `<span class="peso${liv}" title="${tit}">${kTok(n)} letti</span>`;
}

function lineDiff(a, b) {
  const A = a.split("\n"), B = b.split("\n"), n = A.length, m = B.length;
  const L = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = A[i] === B[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  const out = []; let i = 0, j = 0;
  while (i < n && j < m) {
    if (A[i] === B[j]) { out.push(esc(A[i]) + "\n"); i++; j++; }
    else if (L[i + 1][j] >= L[i][j + 1]) out.push(`<span class="diff-del">${esc(A[i++]) || " "}</span>`);
    else out.push(`<span class="diff-add">${esc(B[j++]) || " "}</span>`);
  }
  while (i < n) out.push(`<span class="diff-del">${esc(A[i++]) || " "}</span>`);
  while (j < m) out.push(`<span class="diff-add">${esc(B[j++]) || " "}</span>`);
  return out.join("");
}

// ---------------------------------------------------------------- finestre e fogli da tastiera e per chi ascolta lo schermo
// Una finestra ha un ruolo e un nome, prende il fuoco quando si apre, Tab gira al suo interno, e quando si chiude il fuoco
// torna dov'era. Ridisegnarla (un passo dopo l'altro) non conta come aprirla di nuovo.
const Finestra = {
  pila: [],
  apri(el) {
    let v = this.pila.find((x) => x.el === el);
    if (!v) { v = { el, da: document.activeElement }; this.pila.push(v); }
    el.setAttribute("role", "dialog"); el.setAttribute("aria-modal", "true"); el.tabIndex = -1;
    const tit = el.querySelector("h1, h2, h3, .ask");
    if (tit) { tit.id ||= "fin" + Math.random().toString(36).slice(2, 8); el.setAttribute("aria-labelledby", tit.id); } else el.removeAttribute("aria-labelledby");
    el.querySelectorAll("[data-close]:not([aria-label])").forEach((b) => { if (!b.textContent.trim()) b.setAttribute("aria-label", "Chiudi"); });
    setTimeout(() => { if (this.pila.includes(v) && !el.contains(document.activeElement)) el.focus({ preventScroll: true }); }, 30);      // il contenitore, non un campo: sul telefono non salta su la tastiera
  },
  chiudi(el) {
    const i = this.pila.findIndex((x) => x.el === el); if (i < 0) return;
    const [v] = this.pila.splice(i, 1);
    if ((el.contains(document.activeElement) || document.activeElement === document.body) && v.da?.isConnected) v.da.focus({ preventScroll: true });
  },
};
document.addEventListener("keydown", (e) => {
  const v = Finestra.pila[Finestra.pila.length - 1];
  if (e.key !== "Tab" || !v) return;
  const f = [...v.el.querySelectorAll("a[href], button, input, select, textarea, [tabindex='0'], summary")].filter((x) => !x.disabled && x.getClientRects().length);
  if (!f.length) return e.preventDefault();
  const dove = f.indexOf(document.activeElement);
  if (e.shiftKey ? dove <= 0 : dove === f.length - 1 || dove < 0) { e.preventDefault(); f[e.shiftKey ? f.length - 1 : 0].focus(); }
});

// ---------------------------------------------------------------- la nota mentre la scrivi: bozze e conflitti
// Quello che scrivi è una bozza del suo workspace: cambiare pagina o workspace, o chiudere l'app, non la butta. Con lei si
// tiene il testo da cui eri partito (base) e la sua revisione. Salvando, se intanto la nota è cambiata il Mac non scrive
// sopra: torna la sua versione, e decidi tu guardando le differenze.
// L'app dice in Bozze.casa: salva(wid, corpo), rileggi(wid), tieni(wid, bozza o null) e prendi(wid) (dove si conserva).
const Bozze = {
  casa: null, voci: {}, _t: {},
  di(wid) { return this.voci[wid] || null; },
  aperta(wid) { return !!this.voci[wid]?.aperta; },
  sporca(wid) { const b = this.voci[wid]; return !!b && b.testo !== b.base; },
  apri(wid, n) {
    let b = this.voci[wid];
    if (!b || b.testo === b.base) b = this.voci[wid] = { base: n.testo, rev: n.rev, testo: n.testo };
    b.aperta = true; return b;
  },
  // una riscrittura proposta (il modello, un'unione): diventa la bozza, con la versione a cui risponde
  metti(wid, testo, n) { this.voci[wid] = { base: n.testo, rev: n.rev, testo, t: Date.now(), aperta: true }; this.tieni(wid, 0); },
  scrivi(wid, testo) { const b = this.voci[wid]; if (!b) return; b.testo = testo; b.t = Date.now(); this.tieni(wid, 400); },
  tieni(wid, fra) {
    clearTimeout(this._t[wid]);
    const fai = () => { const b = this.voci[wid]; this.casa.tieni(wid, b && b.testo !== b.base ? { base: b.base, rev: b.rev, testo: b.testo, t: b.t } : null); };
    if (fra) this._t[wid] = setTimeout(fai, fra); else fai();
  },
  async riprendi(wid) {
    if (this.voci[wid]) return this.voci[wid];
    const b = await this.casa.prendi(wid);
    if (b && !this.voci[wid] && typeof b.testo === "string") this.voci[wid] = { ...b, aperta: false };
    return this.voci[wid] || null;
  },
  chiudi(wid) { delete this.voci[wid]; this.tieni(wid, 0); },
  // → { ok: la nota com'è adesso } · { conflitto: la nota sul Mac } · null se sta già salvando. Se non riesce lancia, e la bozza resta.
  async salva(wid) {
    const b = this.voci[wid]; if (!b || b.inCorso) return null;
    b.inCorso = true;
    try {
      if (!b.rev) { const n = await this.casa.rileggi(wid); if (n.testo !== b.base) return { conflitto: n }; }      // un Mac non ancora aggiornato
      const r = await this.casa.salva(wid, { testo: b.testo, rev: b.rev });
      if (this.voci[wid] === b) this.chiudi(wid);
      return { ok: r };
    } catch (e) {
      if (e.st === 409 && e.dati?.testo !== undefined) return { conflitto: e.dati };
      throw e;
    } finally { b.inCorso = false; }
  },
};
// Tre versioni della nota in una: da «base» sono partite «mia» e «sua». Riga per riga: quello che uno ha aggiunto entra,
// quello che uno ha tolto esce. Dove hanno cambiato la stessa riga restano tutte e due, una sotto l'altra (doppie: quante).
function unisciNota(base, mia, sua) {
  const B = base.split("\n"), n = B.length;
  const passi = (testo) => {
    const T = testo.split("\n"), m = T.length, L = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = B[i] === T[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
    const via = new Set(), messe = Array.from({ length: n + 1 }, () => []);
    let i = 0, j = 0;
    while (i < n || j < m) {
      if (i < n && j < m && B[i] === T[j]) { i++; j++; }
      else if (i < n && (j >= m || L[i + 1][j] >= L[i][j + 1])) via.add(i++);
      else messe[i].push(T[j++]);
    }
    return { via, messe };
  };
  const io = passi(mia), lui = passi(sua), fuori = [], piatta = (r) => r.trim().replace(/^[-*+•]\s+/, "").toLowerCase();
  let doppie = 0;
  for (let g = 0; g <= n; g++) {
    const gia = new Set(io.messe[g].map(piatta)), altre = lui.messe[g].filter((r) => !piatta(r) || !gia.has(piatta(r)));
    if (g && io.via.has(g - 1) && lui.via.has(g - 1) && io.messe[g].some(piatta) && altre.some(piatta)) doppie++;
    fuori.push(...io.messe[g], ...altre);
    if (g < n && !io.via.has(g) && !lui.via.has(g)) fuori.push(B[g]);
  }
  return { testo: fuori.join("\n").replace(/\n{3,}/g, "\n\n"), doppie };
}
// La finestra del conflitto, uguale nelle due app. cfg: mostra(html) → elemento, chiudi(), salva(testo), scarta()
function notaConflitto(b, sua, cfg) {
  const unita = unisciNota(b.base, b.testo, sua.testo), testi = { unita: unita.testo, mia: b.testo, sua: sua.testo };
  let quale = "unita";
  const dice = {
    unita: unita.doppie ? `Le tue righe e quelle arrivate. In ${unita.doppie === 1 ? "un punto" : unita.doppie + " punti"} avete cambiato la stessa riga: le trovi una sotto l'altra, da sistemare.` : "Le tue righe e quelle arrivate, insieme.",
    mia: "Solo la tua. Le righe in rosso, arrivate nel frattempo, escono dalla nota (restano tra le Versioni).",
    sua: "Solo quella che c'è adesso sul Mac. Le righe in rosso sono le tue, e vanno perse.",
  };
  const disegna = () => {
    const el = cfg.mostra(`<div class="cf-testa"><h2 id="cfTit">La nota è cambiata mentre scrivevi</h2><p>Non ho toccato niente: scegli cosa tenere.</p></div>
      <div class="cf-scelte" role="radiogroup" aria-labelledby="cfTit">${[["unita", "Tutte e due"], ["mia", "La mia"], ["sua", "Quella del Mac"]].map(([k, t]) => `<button role="radio" aria-checked="${k === quale}" data-cf="${k}">${t}</button>`).join("")}</div>
      <p class="cf-dice">${dice[quale]}</p>
      <div class="cf-diff" tabindex="0" aria-label="Differenze">${quale === "sua" ? lineDiff(b.testo, sua.testo) : lineDiff(sua.testo, testi[quale])}</div>
      <div class="cf-piede"><button class="btn" data-cf-no>Continua a scrivere</button><button class="btn primary" data-cf-si>${svg("ok")}${quale === "sua" ? "Tieni quella del Mac" : "Salva così"}</button></div>`);
    el.querySelectorAll("[data-cf]").forEach((x) => x.onclick = () => { quale = x.dataset.cf; disegna(); });
    el.querySelector("[data-cf-no]").onclick = () => cfg.chiudi();
    el.querySelector("[data-cf-si]").onclick = () => { cfg.chiudi(); quale === "sua" ? cfg.scarta() : cfg.salva(testi[quale]); };
    el.querySelector(`[data-cf="${quale}"]`).focus({ preventScroll: true });
  };
  disegna();
}
const bozzaAvviso = (b) => `<div class="bozza-avviso">${svg("edit")}<span><b>Hai una bozza non salvata</b><small>${b.t ? "di " + ago(b.t / 1000) : ""}</small></span><button class="btn sm" data-bz="via">Scarta</button><button class="btn sm primary" data-bz="su">Riprendi</button></div>`;

function regBarre(s) {
  let dati;
  if (s.tipo === "scorta") dati = s.voci.filter((v) => v.evento === "aperto").map((v) => ({ n: v.giorni, e: v.data, vivo: v.in_corso, t: v.in_corso ? `in uso da ${v.giorni} g` : `durato ${v.giorni} g` }));
  else if (s.tipo === "evento") dati = s.voci.filter((v) => v.giorni).map((v) => ({ n: v.giorni, e: v.data, t: `${v.giorni} g dalla volta prima` }));
  else dati = s.voci.map((v) => ({ n: v.quantita, e: v.data, t: regNum(v.quantita) + (s.unita ? " " + s.unita : "") }));
  dati = dati.filter((d) => d.n != null).slice(-12);
  if (dati.length < 2) return "";
  const max = Math.max(...dati.map((d) => d.n), 1), giorno = (g) => new Date(g + "T12:00").toLocaleDateString("it-IT", { day: "numeric", month: "short" });
  return `<div class="reg-barre"><em>${s.tipo === "misura" ? esc(s.unita || "valori") : "giorni"}</em>${dati.map((d) => `<span class="${d.vivo ? "vivo" : ""}" title="${esc(regData(d.e) + " · " + d.t)}"><b>${regNum(d.n, 1)}</b><i style="height:${Math.max(8, Math.round(d.n / max * 100))}%"></i><small>${esc(giorno(d.e))}</small></span>`).join("")}</div>`;
}

function regRiga(s, v) {
  const u = s.unita ? " " + s.unita : "";
  const quanto = [v.quantita != null ? regNum(v.quantita) + u + (v.presunto_q ? "~" : "") : "", v.costo != null ? regNum(v.costo) + " €" + (v.presunto_c ? "~" : "") : ""].filter(Boolean).join(" · ");
  const esito = v.in_corso ? `in uso da ${v.giorni} g` : v.fino ? `${v.giorni} g${v.fino_presunto ? "~" : ""}${v.al_giorno ? ` · ${regNum(v.al_giorno)}${u}/g` : ""}` : s.tipo === "evento" && v.giorni ? `dopo ${v.giorni} g` : "";
  return `<button class="reg-r${v.in_corso ? " vivo" : ""}" data-v="${v.id}"><span class="d">${regData(v.data)}</span><span class="reg-ev ${v.evento}">${v.evento}</span><span class="q">${esc(quanto)}</span><span class="x">${esc(esito)}</span>${v.nota ? `<small>${esc(v.nota)}</small>` : ""}</button>`;
}

function regForm(s, v) {
  const oggi = new Date(Date.now() - new Date().getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
  return `<form class="reg-f"><input type="date" name="data" value="${v ? v.data : oggi}" required>
    <select name="evento"${REG_EVENTI[s.tipo].length < 2 ? " hidden" : ""}>${REG_EVENTI[s.tipo].map((e) => `<option${v?.evento === e ? " selected" : ""}>${e}</option>`).join("")}</select>
    <input name="quantita" inputmode="decimal" autocomplete="off" placeholder="${s.tipo === "misura" ? "valore" : "quantità"}${s.unita ? " (" + esc(s.unita) + ")" : ""}" value="${v && v.quantita != null && !v.presunto_q ? regNum(v.quantita, 3) : ""}">
    <input name="costo" inputmode="decimal" autocomplete="off" placeholder="costo (€)" value="${v && v.costo != null && !v.presunto_c ? regNum(v.costo, 2) : ""}"${s.tipo === "misura" ? " hidden" : ""}>
    <input name="nota" autocomplete="off" placeholder="nota (facoltativa)" value="${esc(v?.nota || "")}">
    <div class="reg-fb">${v ? `<button type="button" class="via" data-via>${svg("trash")}Togli</button>` : ""}<span></span><button type="button" data-no>Annulla</button><button class="salva">${svg("ok")}Salva</button></div></form>`;
}

// un tocco per le cose di tutti i giorni: finito, aperto uno nuovo, rifatto. La data è oggi (si corregge toccando la riga)
function regRapidi(s) {
  const b = (ev, testo, forte) => `<button data-ora="${ev}" class="${forte ? "forte" : ""}">${svg(ev === "aperto" ? "plus" : "ok")}${testo}</button>`;
  if (s.tipo === "scorta") return `<div class="reg-az">${s.voci.some((v) => v.in_corso) ? b("finito", "Finito oggi", true) : ""}${b("aperto", "Aperto uno nuovo oggi")}</div>`;
  if (s.tipo === "evento") return `<div class="reg-az">${b("fatto", "Fatto oggi", true)}</div>`;
  return "";
}

function regHtml(d) {
  if (!d.serie.length) return `<div class="reg-vuoto">${svg("layers")}<b>Ancora nessun registro</b>
    <p>Qui finiscono da sole le cose che si ripetono: un sacco aperto, un rabbocco, una lettura. Scrivile in un appunto o in chat («stamattina ho aperto un sacco di mangime») e MyMind tiene il conto: quanto dura, quanto consuma, quando finisce.</p></div>`;
  return d.serie.map((s) => `<section class="reg" data-s="${s.id}">
    <header><h4>${esc(s.nome)}</h4><span class="reg-tipo">${REG_TIPO[s.tipo]}${s.unita ? " · " + esc(s.unita) : ""}</span><button class="reg-piu" data-piu title="Aggiungi una riga a mano">${svg("plus")}</button></header>
    <div class="reg-riep">${s.riepilogo.map(([k, v]) => `<div class="${/verso/i.test(k) ? "forte" : ""}"><small>${esc(k)}</small><b>${esc(v)}</b></div>`).join("")}</div>
    ${regRapidi(s)}
    ${regBarre(s)}
    <div class="reg-righe">${[...s.voci].reverse().map((v) => regRiga(s, v)).join("")}</div>
  </section>`).join("") + `<p class="reg-nota">Tocca una riga per correggerla. Il segno ~ indica un valore abituale o una fine dedotta dall'apertura successiva.</p>`;
}

// chiama(metodo, pezzo, corpo) parla col Mac; ridisegna(dati) rifà la vista
function regLega(root, d, chiama, ridisegna) {
  root.querySelectorAll(".reg").forEach((sec) => {
    const s = d.serie.find((x) => x.id === sec.dataset.s);
    const apri = (v, riga) => {
      root.querySelector(".reg-f")?.remove(); root.querySelectorAll(".reg-r[hidden]").forEach((r) => r.hidden = false);
      const t = document.createElement("div"); t.innerHTML = regForm(s, v); const f = t.firstElementChild;
      if (v) { riga.hidden = true; riga.after(f); } else sec.querySelector(".reg-righe").prepend(f);
      f.querySelector("[data-no]").onclick = () => ridisegna(d);
      if (v) f.querySelector("[data-via]").onclick = async () => { try { ridisegna(await chiama("DELETE", "voce/" + v.id)); } catch (e) { toast(e.message, true); } };
      f.onsubmit = async (e) => {
        e.preventDefault();
        try { ridisegna(await chiama("POST", "voce", { ...Object.fromEntries(new FormData(f)), serie: s.id, id: v?.id })); } catch (err) { toast(err.message, true); }
      };
      if (!v) f.querySelector("[name=quantita]").focus();
    };
    sec.querySelector("[data-piu]").onclick = () => apri(null);
    sec.querySelectorAll("[data-ora]").forEach((b) => b.onclick = async () => {
      b.disabled = true;
      try { ridisegna(await chiama("POST", "voce", { serie: s.id, evento: b.dataset.ora, data: regOggi() })); toast(`${s.nome}: ${b.dataset.ora} oggi`); } catch (e) { toast(e.message, true); b.disabled = false; }
    });
    sec.querySelectorAll(".reg-r").forEach((r) => r.onclick = () => apri(s.voci.find((v) => v.id === r.dataset.v), r));
  });
}

function memRiga(r, oggi, conCose) {
  if (!r.id) return `<div class="mem-reg">${svg("layers")}${memInl(r.testo)}</div>`;
  if (r.testo.startsWith("|")) return `<div class="mem-tab md" data-f="${esc(r.id)}">${renderMd(r.testo)}</div>`;
  const segno = r.stato === "chiuso" ? svg("ok") : r.tipo === "da_fare" ? "" : ["previsto", "manca", "decisione"].includes(r.tipo) ? svg(MEM_TIPI[r.tipo][1]) : "";
  const data = r.data && ["previsto", "da_fare"].includes(r.tipo) && r.stato === "vale" ? `<em class="mem-d${r.data < oggi ? " tardi" : r.data === oggi ? " oggi" : ""}">${memGiorno(r.data, true)}</em>` : "";
  const cose = conCose && r.cose?.length ? `<span class="mem-chi">${r.cose.map((c) => esc(c.nome)).join(" · ")}</span>` : "";
  return `<button class="mem-r t-${r.tipo}${r.zitto ? " zitto" : ""}${r.stato === "chiuso" ? " chiuso" : ""}${r.registro ? " reg" : ""}" data-f="${esc(r.id)}" style="--rie:${r.rientro || 0}">
    <i class="mem-s">${segno}</i><span class="mem-t">${cose}${memInl(r.testo)}</span>${data}</button>`;
}

function memHtml(d, lente) {
  const n = d.conta, aperti = d.argomenti.reduce((s, a) => s + a.righe.filter((r) => r.id && memAperto(r)).length, 0);
  let corpo = "";
  if (lente === "cose") {
    corpo = d.cose.length ? `${d.cose.length > 8 ? `<label class="mem-cerca">${svg("search")}<input placeholder="Cerca una cosa…" autocomplete="off" spellcheck="false"></label>` : ""}<div class="mem-cose">${d.cose.map((c) => `<button class="mem-cosa" data-cosa="${esc(c.id)}" data-nomi="${esc([c.nome, ...c.alias].join(" ").toLowerCase())}">
      <b>${esc(c.nome)}</b><small>${[MEM_GENERI[c.genere], c.serie ? "tiene un registro" : "", `${c.fatti} ${c.fatti === 1 ? "fatto" : "fatti"}`].filter(Boolean).join(" · ")}</small>
      ${c.aperti ? `<i>${c.aperti}</i>` : ""}</button>`).join("")}</div>`
      : `<p class="mem-vuoto">Ancora nessuna cosa: nascono da sole quando la memoria parla più volte dello stesso oggetto, luogo o persona.</p>`;
  } else if (lente === "tempo") {
    const poi = d.tempo.filter((f) => f.giorno > d.oggi && f.stato === "vale").reverse(), prima = d.tempo.filter((f) => !(f.giorno > d.oggi && f.stato === "vale"));
    const gruppi = (lista) => { const g = []; for (const f of lista) { if (!g.length || g[g.length - 1][0] !== f.giorno) g.push([f.giorno, []]); g[g.length - 1][1].push(f); } return g; };
    const blocco = (lista) => gruppi(lista).map(([g, fs]) => `<div class="mem-g${g === d.oggi ? " oggi" : ""}"><h4>${g === d.oggi ? "Oggi · " : ""}${memGiorno(g)}</h4>${fs.map((f) => memRiga(f, d.oggi, true)).join("")}</div>`).join("");
    corpo = (poi.length ? `<div class="mem-lab">In arrivo</div>${blocco(poi)}` : "") + (prima.length ? `<div class="mem-lab">${poi.length ? "Fin qui" : "Nel tempo"}</div>${blocco(prima)}` : "")
      || `<p class="mem-vuoto">Qui compaiono i fatti che hanno un giorno: quello che è successo e quello che deve succedere.</p>`;
  } else {
    corpo = d.argomenti.map((a) => `<section class="mem-arg"><h3>${esc(a.nome)}</h3>${a.righe.map((r) => memRiga(r, d.oggi)).join("")}</section>`).join("")
      || `<p class="mem-vuoto">La memoria è vuota. Scrivi in chat cosa ricordare, o usa «Annota al volo»: si riempie da sola.</p>`;
  }
  return `<div class="mem" data-lente="${lente}"><div class="mem-lenti">
      <button data-lente="argomenti" class="${lente === "argomenti" ? "on" : ""}">${svg("note")}Argomenti</button>
      <button data-lente="cose" class="${lente === "cose" ? "on" : ""}">${svg("layers")}Cose<b>${n.cose}</b></button>
      <button data-lente="tempo" class="${lente === "tempo" ? "on" : ""}">${svg("history")}Tempo</button></div>
    <div class="mem-conta">${n.fatti} fatti${aperti ? ` · <b>${aperti}</b> ${aperti === 1 ? "aspetta te" : "aspettano te"}` : ""}${n.superati ? ` · ${n.superati} ${n.superati === 1 ? "cambiato" : "cambiati"} nel tempo` : ""}</div>
    ${corpo}</div>`;
}

function memLega(root, { lente, fatto, cosa }) {
  root.querySelectorAll("[data-lente]").forEach((b) => { if (b.tagName === "BUTTON") b.onclick = () => lente(b.dataset.lente); });
  root.querySelectorAll("[data-f]").forEach((b) => b.onclick = (e) => { if (!e.target.closest("a")) fatto(b.dataset.f); });
  root.querySelectorAll("[data-cosa]").forEach((b) => b.onclick = () => cosa(b.dataset.cosa));
  const cerca = root.querySelector(".mem-cerca input");
  if (cerca) cerca.oninput = () => { const q = cerca.value.trim().toLowerCase(); root.querySelectorAll(".mem-cosa").forEach((b) => b.hidden = !!q && !b.dataset.nomi.includes(q)); };
}

// ---- un fatto: cos'è, da dove viene, cosa c'era prima, cosa ci puoi fare
function memOrigine(o) {
  return `<div class="mem-o"><i>${svg(MEM_DA[o.tipo] || "file")}</i><div><b>${esc(o.titolo)}${o.ruolo === "chiuso" ? " · chiuso qui" : o.ruolo === "ripetuto" ? " · ridetto qui" : ""}</b>
    ${o.quando && o.tipo !== "nota" ? `<small>${memQuando(o.quando)}</small>` : ""}${o.testo ? `<q>${esc(o.testo)}</q>` : ""}
    ${o.tipo === "chat" && o.rif && !/non c'è più/.test(o.titolo) ? `<button class="mem-link" data-chat="${esc(o.rif)}" data-pos="${o.pos ?? ""}">Apri la chat ${svg("right")}</button>` : ""}</div></div>`;
}

function memFattoHtml(f) {
  const [nome, icona] = MEM_TIPI[f.tipo] || MEM_TIPI.dato, vale = f.stato === "vale";
  const az = [];
  if (vale && f.tipo === "da_fare") az.push(["chiudi", "ok", "Fatto", "main"], ["lascia", "x", "Non la faccio"]);
  if (vale && f.tipo === "previsto") az.push(["chiudi", "ok", "È successo", "main"]);
  if (vale && f.tipo === "manca") az.push(["chiudi", "ok", "Non manca più", "main"]);
  if (vale && ["previsto", "manca"].includes(f.tipo)) az.push(f.zitto ? ["parla", "bell", "Ricordamelo"] : ["zitto", "bell", "Non ricordarmelo"]);
  if (!vale) az.push(["riapri", "redo", "Riapri", "main"]);
  az.push(["correggi", "edit", "Correggi"]);
  if (vale) az.push(["togli", "trash", "Togli", "rosso"]);
  return `<div class="mem-f">
    <div class="mem-f-su"><span class="mem-tipo t-${f.tipo}">${svg(icona)}${nome}</span>${f.data ? `<span class="mem-quando">${svg("bell")}${memGiorno(f.data)}</span>` : ""}
      ${!vale ? `<span class="mem-quando">${f.stato === "chiuso" ? (f.esito === "lasciato" ? "lasciata perdere" : "fatto") : f.stato}</span>` : f.zitto ? `<span class="mem-quando">non te lo ricordo</span>` : ""}
      ${f.fiducia === "dedotto" ? `<span class="mem-quando" title="È una stima o un valore generale dell'assistente, non una cosa detta da te">dedotto</span>` : f.fiducia === "fonte" ? `<span class="mem-quando">da una fonte</span>` : ""}</div>
    <div class="mem-f-t md" id="memTesto">${f.testo.startsWith("|") ? renderMd(f.testo) : memInl(f.testo)}</div>
    <div class="mem-f-dove">${esc(f.argomento)}${f.sotto_di ? ` › ${esc(f.sotto_di.replace(/\*\*/g, "").slice(0, 60))}` : ""}</div>
    ${f.cose.length ? `<div class="mem-f-cose">${f.cose.map((c) => `<button data-cosa="${esc(c.id)}">${svg("layers")}${esc(c.nome)}</button>`).join("")}</div>` : ""}
    <div class="mem-az">${az.map(([k, ic, t, cl]) => `<button class="btn ${cl === "main" ? MEM_PRIMO : cl === "rosso" ? "mem-rosso" : ""}" data-fai="${k}">${svg(ic)}${t}</button>`).join("")}</div>
    <div class="mem-lab">Da dove viene</div>
    ${f.origini.length ? f.origini.map(memOrigine).join("") : `<p class="mem-vuoto">Non lo so: non è rimasta traccia.</p>`}
    ${f.storia.length ? `<div class="mem-lab">Prima era</div>${f.storia.map((v) => `<div class="mem-prima"><span class="md">${memInl(v.testo)}</span>
      <small>${v.origini[0] ? esc(v.origini[0].titolo) + (v.origini[0].quando && v.origini[0].tipo !== "nota" ? " · " + memQuando(v.origini[0].quando) : "") : memQuando(v.detto)}</small></div>`).join("")}` : ""}
  </div>`;
}

// chiama(metodo, pezzo, corpo) parla col workspace; dopo(idNuovo|null) ridisegna; apri = { cosa(id), chat(id, pos) }
function memFattoLega(root, f, chiama, dopo, apri) {
  root.querySelectorAll("[data-cosa]").forEach((b) => b.onclick = () => apri.cosa(b.dataset.cosa));
  root.querySelectorAll("[data-chat]").forEach((b) => b.onclick = () => apri.chat(b.dataset.chat, b.dataset.pos === "" ? null : +b.dataset.pos));
  const fai = async (corpo, detto) => { try { const r = await chiama("POST", "fatti/" + f.id, corpo); toast(detto); dopo(corpo.fai === "togli" ? null : r.id); } catch (e) { toast(e.message, true); } };
  root.querySelectorAll("[data-fai]").forEach((b) => b.onclick = () => {
    const k = b.dataset.fai;
    if (k !== "correggi") return fai({ fai: k }, { chiudi: "Segnato", lascia: "Lasciata perdere", zitto: "Non te lo ricordo più", parla: "Te lo ricordo", riapri: "Riaperto", togli: "Tolto: resta nella storia" }[k]);
    const box = root.querySelector("#memTesto");
    box.outerHTML = `<div class="mem-ed"><textarea id="memEd" rows="4">${esc(f.testo)}</textarea>
      <div class="mem-ed-r"><label>Tipo<select id="memTipo">${Object.entries(MEM_TIPI).map(([k2, v]) => `<option value="${k2}"${k2 === f.tipo ? " selected" : ""}>${v[0]}</option>`).join("")}</select></label>
        <label>Giorno<input type="date" id="memData" value="${f.data || ""}"></label>
        <label>Argomento<select id="memArg">${f.argomenti.map((a) => `<option${a === f.argomento ? " selected" : ""}>${esc(a)}</option>`).join("")}</select></label></div>
      <div class="mem-az"><button class="btn" data-no>Annulla</button><button class="btn ${MEM_PRIMO}" data-si>${svg("ok")}Salva</button></div>
      <small class="mem-nota">Se cambi il testo, quello di prima resta nella storia del fatto.</small></div>`;
    root.querySelector(".mem-az:not(.mem-ed .mem-az)")?.remove();
    const ed = root.querySelector("#memEd"); ed.focus();
    root.querySelector("[data-no]").onclick = () => dopo(f.id);
    root.querySelector("[data-si]").onclick = () => fai({ testo: ed.value, tipo: root.querySelector("#memTipo").value, data: root.querySelector("#memData").value || null, argomento: root.querySelector("#memArg").value }, "Corretto");
  });
}

// ---- «già che ci sei»: dopo un appunto, il dato che alla memoria manca ancora su quella cosa
function memMancaHtml(lista) {
  return `<div class="mem-manca"><h3 class="mem-m-t">${svg("search")}Già che ci sei</h3>
    <p class="mem-nota">Su ${lista.length === 1 ? "questa cosa mi manca ancora un dato" : "queste cose mi manca ancora qualche dato"}. Se lo sai dimmelo, altrimenti lascia stare.</p>
    ${lista.map((v, i) => `<div class="mem-m" data-i="${i}"><b>${esc(v.cosa)}</b><span>${esc(v.testo)}</span>
      <div class="mem-m-r"><input placeholder="Scrivi il dato…" enterkeyhint="send" autocomplete="off"><button class="btn ${MEM_PRIMO}" data-ok aria-label="Manda">${svg("up")}</button></div>
      <button class="mem-link" data-zitto>Non mi serve saperlo</button></div>`).join("")}
    <div class="mem-az"><button class="btn" data-fine>Non ora</button></div></div>`;
}

function memMancaLega(root, lista, { rispondi, zitto, fine }) {
  root.querySelectorAll(".mem-m").forEach((el) => {
    const v = lista[+el.dataset.i], inp = el.querySelector("input");
    const via = () => { el.remove(); if (!root.querySelector(".mem-m")) fine(); };
    const ok = async () => {
      const t = inp.value.trim(); if (!t) return inp.focus();
      el.classList.add("attesa");
      try { await rispondi(v, t); toast("Annotato"); via(); } catch (e) { el.classList.remove("attesa"); toast(e.message, true); }
    };
    el.querySelector("[data-ok]").onclick = ok;
    inp.onkeydown = (e) => { e.stopPropagation(); if (e.key === "Enter") ok(); };
    el.querySelector("[data-zitto]").onclick = async () => { try { await zitto(v); toast("Non te lo chiedo più"); } catch (e) { toast(e.message, true); } via(); };
  });
  root.querySelector("[data-fine]").onclick = fine;
}

// ---- una cosa: tutto quello che la riguarda, in un posto solo
function memCosaHtml(c, oggi) {
  const gruppo = (titolo, lista) => lista.length ? `<div class="mem-lab">${titolo}<b>${lista.length}</b></div>${lista.map((f) => memRiga(f, oggi)).join("")}` : "";
  const vale = c.fatti.filter((f) => f.stato === "vale"), giorno = (f) => f.data || "";
  const aperti = vale.filter(memAperto), storia = c.fatti.filter((f) => !memAperto(f) && (["evento", "misura"].includes(f.tipo) || f.stato === "chiuso")).sort((a, b) => giorno(b).localeCompare(giorno(a)));
  const so = vale.filter((f) => !aperti.includes(f) && !storia.includes(f));
  return `<div class="mem-c"><div class="mem-c-su"><h3>${esc(c.nome)}</h3><button class="btn sm" data-rin>${svg("edit")}Rinomina</button></div>
    <div class="mem-f-dove">${[MEM_GENERI[c.genere], c.sopra ? "parte di " + c.sopra : "", c.alias.length ? "detta anche " + c.alias.join(", ") : ""].filter(Boolean).map(esc).join(" · ") || "&nbsp;"}</div>
    ${c.parti?.length ? `<div class="mem-f-cose">${c.parti.map((p) => `<button data-cosa="${esc(p.id)}">${svg("layers")}${esc(p.nome)}</button>`).join("")}</div>` : ""}
    ${c.registro?.riepilogo?.length ? `<div class="mem-conti">${c.registro.riepilogo.slice(0, 4).map(([k, v]) => `<div><small>${esc(k)}</small><b>${esc(v)}</b></div>`).join("")}</div><button class="mem-link" data-registro>Apri il registro ${svg("right")}</button>` : ""}
    ${c.altrove?.length ? `<div class="mem-altrove">${c.altrove.map((a) => `<button data-ws="${esc(a.ws)}" data-altra="${esc(a.id)}" style="--c:${esc(a.colore || "#999")}"><i></i>Se ne parla anche in «${esc(a.nome)}» · ${a.fatti} ${a.fatti === 1 ? "fatto" : "fatti"}${svg("right")}</button>`).join("")}</div>` : ""}
    ${gruppo("Aspetta te", aperti)}${gruppo("Quello che so", so)}${gruppo("Storia", storia)}
    ${c.tutte?.length ? `<details class="mem-unisci"><summary>È la stessa cosa di un'altra?</summary><div><select id="memAltra"><option value="">scegli…</option>${c.tutte.map((x) => `<option value="${esc(x.id)}">${esc(x.nome)}</option>`).join("")}</select>
      <button class="btn sm" data-unisci>Unisci</button></div><small class="mem-nota">I fatti dell'altra passano a questa, e il suo nome resta come secondo nome.</small></details>` : ""}</div>`;
}

function memCosaLega(root, c, chiama, dopo, apri) {
  root.querySelectorAll("[data-f]").forEach((b) => b.onclick = (e) => { if (!e.target.closest("a")) apri.fatto(b.dataset.f); });
  root.querySelectorAll("[data-cosa]").forEach((b) => b.onclick = () => apri.cosa(b.dataset.cosa));
  root.querySelectorAll("[data-altra]").forEach((b) => b.onclick = () => apri.altrove(b.dataset.ws, b.dataset.altra));
  const reg = root.querySelector("[data-registro]"); if (reg) reg.onclick = () => apri.registro();
  root.querySelector("[data-rin]").onclick = async () => {
    const nome = await apri.chiedi("Come si chiama?", c.nome); if (!nome || nome === c.nome) return dopo();
    try { await chiama("POST", "cose/" + c.id, { nome }); toast("Rinominata"); } catch (e) { toast(e.message, true); } dopo();
  };
  const un = root.querySelector("[data-unisci]");
  if (un) un.onclick = async () => {
    const altra = root.querySelector("#memAltra").value; if (!altra) return;
    try { await chiama("POST", "cose/" + c.id, { unisci: altra }); toast("Unite"); } catch (e) { toast(e.message, true); } dopo();
  };
}

function minoTesto(t, vivo) {
  if (vivo) t = t.replace(/\n\s*(→|->|>>)[^\n]*$/, "").replace(/\[f:[^\]]*$/, "");
  const rif = [];
  t = t.replace(/((?:\s*\[f:[^\]]+\])+)([.,;:!?])/g, "$2$1");        // il numerino va dopo il punto, non prima
  const pulito = t.replace(/\s*\[f:([a-z0-9_-]+)\/([0-9a-f]{8})\]/g, (m, ws, id) => { rif.push([ws, id]); return `⟦${rif.length - 1}⟧`; });
  return renderMd(pulito).replace(/⟦(\d+)⟧/g, (m, i) => `<button class="mino-f" data-mf="${rif[i][1]}" data-mw="${rif[i][0]}" title="Da dove lo so">${+i + 1}</button>`);
}

function minoCarta(c, i, mi) {
  if (c.tipo === "cosa") return `<button class="mino-c cosa" data-mc="${esc(c.id)}" data-mw="${esc(c.ws)}">${svg("layers")}<span><b>${esc(c.nome)}</b><small>Tutto quello che so · ${c.fatti} ${c.fatti === 1 ? "fatto" : "fatti"} · ${esc(c.ws_nome)}</small></span>${svg("right")}</button>`;
  if (c.tipo === "io") return `<div class="mino-c io">${svg("key")}<span><small>Me lo ricordo, su di te</small><b>${esc(c.testo)}</b></span></div>`;
  const [ic, nome] = MINO_OP[c.op] || MINO_OP.nuovo;
  return `<div class="mino-c op${c.annullato ? " via" : ""}"><i>${svg(ic)}</i><span ${c.fatto ? `data-mf="${esc(c.fatto)}" data-mw="${esc(c.ws)}"` : ""}><small>${c.annullato ? "Annullato" : nome} · ${esc(c.ws_nome)}</small><b>${memInl(c.testo || "")}</b>${c.prima ? `<s>${memInl(c.prima)}</s>` : ""}</span>
    ${c.annulla && !c.annullato ? `<button class="mino-ann" data-ann="${mi}:${i}">Annulla</button>` : ""}</div>`;
}

function minoMsg(m, mi, ultimo) {
  if (m.chi === "tu") return `<div class="mino-m tu"><p>${esc(m.testo)}</p></div>`;
  return `<div class="mino-m lui${m.vivo ? " vivo" : ""}">${m.punto ? `<span class="mino-lab">${svg("sun")}Il punto di oggi</span>` : ""}
    ${m.testo ? `<div class="md">${minoTesto(m.testo, m.vivo)}</div>` : ""}
    ${m.passo ? `<div class="mino-passo"><span class="waiting"><i></i><i></i><i></i></span>${esc(m.passo)}…</div>` : ""}
    ${(m.carte || []).length ? `<div class="mino-carte">${m.carte.map((c, i) => minoCarta(c, i, mi)).join("")}</div>` : ""}
    ${ultimo && !m.vivo && (m.proposte || []).length ? `<div class="mino-prop">${m.proposte.map((p) => `<button data-prop="${esc(p)}">${esc(p)}</button>`).join("")}</div>` : ""}</div>`;
}

function minoDisegna(inFondo = true) {
  const c = document.getElementById("minoCorpo"); if (!c) return;
  const tutti = Mino.vivo ? [...Mino.msgs, Mino.vivo] : Mino.msgs, giu = c.scrollHeight - c.scrollTop - c.clientHeight < 120;
  c.innerHTML = tutti.length ? tutti.map((m, i) => (i && new Date(m.t * 1000).toDateString() !== new Date(tutti[i - 1].t * 1000).toDateString() ? `<div class="mino-giorno">${new Date(m.t * 1000).toLocaleDateString("it-IT", { weekday: "long", day: "numeric", month: "long" })}</div>` : "") + minoMsg(m, i, i === tutti.length - 1)).join("")
    : Mino.caricato ? `<div class="mino-vuoto"><span class="mino-av grande">${LOGO}</span><h3>Sono Mino.</h3><p>Dimmi una cosa e la annoto. Chiedimi una cosa e la cerco. Oppure ragioniamo insieme: finché non me lo dici non scrivo niente.</p>
      <div class="mino-prop">${["Cosa devo fare oggi?", "Cosa sai di me?", "Come funzioni?"].map((p) => `<button data-prop="${esc(p)}">${esc(p)}</button>`).join("")}</div></div>` : `<div class="mino-vuoto"><span class="waiting"><i></i><i></i><i></i></span></div>`;
  c.querySelectorAll("[data-mf]").forEach((b) => b.onclick = () => MINO_CASA.fatto(b.dataset.mf, b.dataset.mw));
  c.querySelectorAll("[data-mc]").forEach((b) => b.onclick = () => MINO_CASA.cosa(b.dataset.mc, b.dataset.mw));
  c.querySelectorAll("[data-prop]").forEach((b) => b.onclick = () => minoManda(b.dataset.prop));
  c.querySelectorAll("[data-ann]").forEach((b) => b.onclick = () => minoAnnulla(...b.dataset.ann.split(":").map(Number)));
  if (inFondo && (giu || Mino.vivo)) c.scrollTop = c.scrollHeight;
}

async function minoAnnulla(mi, ci) {
  const carta = Mino.msgs[mi]?.carte?.[ci]; if (!carta?.annulla) return;
  try {
    if (carta.annulla.appunto) await MINO_CASA.api("POST", `annota/${carta.annulla.appunto}/annulla`, {});
    else await MINO_CASA.api("POST", `workspace/${carta.annulla.ws}/fatti/${carta.annulla.fatto}`, { fai: carta.annulla.fai });
    for (const c of Mino.msgs[mi].carte) if (c.annulla && JSON.stringify(c.annulla) === JSON.stringify(carta.annulla)) c.annullato = true;
    toast("Annullato"); minoDisegna(false); MINO_CASA.dopo();
  } catch (e) { toast(e.message, true); }
}

async function minoManda(testo) {
  testo = (testo || "").trim();
  if (!testo) return;
  const inp = document.getElementById("minoIn"); if (inp) { inp.value = ""; inp.style.height = ""; }
  if (Mino.vivo) { Mino.coda = Mino.coda ? Mino.coda + "\n" + testo : testo; return toast("Te la mando appena ho finito"); }   // sta ancora parlando: aspetta il suo turno
  Mino.msgs.push({ chi: "tu", testo, t: Date.now() / 1000, locale: true });
  Mino.vivo = { chi: "mino", testo: "", t: Date.now() / 1000, carte: [], passo: "Ci penso", vivo: true };
  minoDisegna(); document.getElementById("mino")?.classList.add("occupato");
  let scritto = false, fine = null, errore = null;
  try {
    await MINO_CASA.flusso({ testo, dove: MINO_CASA.dove() }, (j) => {
      if (j.passo) Mino.vivo.passo = j.passo;
      if (j.rifai) { Mino.vivo.testo = ""; Mino.vivo.passo = "Lo faccio davvero"; }      // aveva detto «fatto» senza fare: riparte
      if (j.testo) { Mino.vivo.testo += j.testo; Mino.vivo.passo = ""; }
      if (j.carte) { Mino.vivo.carte.push(...j.carte); scritto = scritto || j.carte.some((c) => c.tipo === "op"); }
      if (j.errore) errore = j.errore;
      if (j.fine) fine = j.fine.messaggi;
      minoDisegna();
    });
  } catch (e) { errore = errore || e.message; }
  Mino.vivo = null; document.getElementById("mino")?.classList.remove("occupato");
  if (fine) { Mino.msgs.pop(); Mino.msgs.push(...fine); }
  else Mino.msgs.push({ chi: "mino", testo: "Non ci sono riuscito: " + (errore || "il Mac non risponde") + ".", t: Date.now() / 1000, carte: [], proposte: [testo] });
  minoDisegna();
  if (scritto) MINO_CASA.dopo();
  minoCoda();
}

function minoCoda() { const t = Mino.coda; Mino.coda = ""; if (t) minoManda(t); }

async function minoCarica() {
  try {
    const r = await MINO_CASA.api("GET", "mino");
    Mino.msgs = r.messaggi; Mino.oggi = r.oggi; Mino.caricato = true; minoDisegna();
  } catch (e) { Mino.caricato = true; minoDisegna(); toast(e.message, true); }
}

async function minoPunto() {                              // la prima volta di oggi che lo apri senza dire niente
  if (!Mino.oggi || Mino.vivo || Mino.msgs.some((m) => m.punto === Mino.oggi) || Mino.puntoChiesto === Mino.oggi) return;
  Mino.puntoChiesto = Mino.oggi;
  Mino.vivo = { chi: "mino", testo: "", t: Date.now() / 1000, carte: [], passo: "Guardo cosa c'è oggi", vivo: true }; minoDisegna();
  const p = await MINO_CASA.api("POST", "mino/punto", {}).catch(() => null);
  Mino.vivo = null;
  if (p?.messaggi?.length && !Mino.msgs.some((m) => m.punto === Mino.oggi)) Mino.msgs.push(...p.messaggi);
  minoDisegna(); minoCoda();
}

// il microfono: Chrome scrive mentre parli; quando ti fermi (o tocchi di nuovo) la frase parte da sola
function minoAscolta(suTesto, suFine) {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition; if (!SR) return null;
  const unisci = typeof dettato === "function" ? dettato : (p) => p.join(" ");
  const r = new SR(); r.lang = "it-IT"; r.continuous = true; r.interimResults = true;
  let detto = "";
  r.onresult = (e) => { const fermi = []; let prov = ""; for (const x of e.results) x.isFinal ? fermi.push(x[0].transcript) : prov += x[0].transcript; detto = (unisci(fermi) + " " + prov).trim(); suTesto(detto); };
  r.onerror = (e) => { if (!["aborted", "no-speech"].includes(e.error)) toast("Il microfono non va: " + e.error, true); };
  r.onend = () => { Mino.ascolto = null; suFine(detto); };
  try { r.start(); Mino.ascolto = r; navigator.vibrate?.(12); } catch { toast("Il microfono non parte", true); return null; }
  return r;
}

function minoMic() {
  const b = document.getElementById("minoMic"), inp = document.getElementById("minoIn");
  if (Mino.ascolto) return Mino.ascolto.stop();
  if (minoAscolta((t) => { inp.value = t; }, (t) => { b?.classList.remove("on"); if (t) minoManda(t); })) b.classList.add("on");
}

function minoApri(testo) {
  if (!document.getElementById("mino")) minoMonta();
  const el = document.getElementById("mino");
  if (!el.classList.contains("open")) { el.classList.add("open", "appena"); setTimeout(() => el.classList.remove("appena"), 700); document.body.classList.add("mino-aperto"); MINO_CASA.aperto?.(); }
  const dove = MINO_CASA.dove();
  document.getElementById("minoDove").textContent = dove?.nome ? "sei in " + dove.nome : "su tutto il second brain";
  const poi = () => testo ? minoManda(testo) : minoPunto();
  if (!Mino.caricato) minoCarica().then(poi); else { minoDisegna(); poi(); }
  if (!testo && !MINO_CASA.tocco) setTimeout(() => document.getElementById("minoIn")?.focus(), 200);
}

function minoChiudi() {
  const el = document.getElementById("mino"); if (!el?.classList.contains("open")) return;
  el.classList.remove("open"); document.body.classList.remove("mino-aperto");
  Mino.ascolto?.stop();
  if (mvAperto()) minoVoceChiudi();
}

async function minoMenu() {
  const io = await MINO_CASA.api("GET", "mino/io").catch(() => ({ voci: [] }));
  const c = document.getElementById("minoCorpo");
  c.innerHTML = `<div class="mino-io"><h3>Cosa so di te</h3><p class="mem-nota">Sono le cose che mi hai detto di te e di come vuoi essere aiutato. Le uso in ogni risposta.</p>
    ${io.voci.length ? io.voci.map((v) => `<div class="mino-c io"><span><b>${esc(v.testo)}</b></span><button class="mino-ann" data-via="${esc(v.id)}">Dimentica</button></div>`).join("") : `<p class="mem-vuoto">Ancora niente. Dimmi per esempio «preferisco le risposte corte», o come ti chiami.</p>`}
    <div class="mem-az"><button class="btn" data-torna>${svg("left")}Torna a parlare</button><button class="btn" data-nuovo>${svg("redo")}Cambiamo discorso</button></div>
    <p class="mem-nota">«Cambiamo discorso»: la conversazione resta scritta, ma da qui in poi non mi porto dietro quello che ci siamo detti prima.</p></div>`;
  c.querySelector("[data-torna]").onclick = () => minoDisegna();
  c.querySelector("[data-nuovo]").onclick = async () => { await MINO_CASA.api("POST", "mino/nuovo", {}).catch(() => {}); toast("Va bene, ripartiamo da capo"); minoDisegna(); };
  c.querySelectorAll("[data-via]").forEach((b) => b.onclick = async () => { await MINO_CASA.api("DELETE", "mino/io/" + b.dataset.via).catch(() => {}); minoMenu(); });
}

function minoMonta() {
  if (document.getElementById("mino")) return;
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const el = document.createElement("div"); el.id = "mino";
  el.innerHTML = `<header><span class="mino-av">${LOGO}</span><span class="mino-chi"><b>Mino</b><small id="minoDove"></small></span>
      <button class="mino-ib mino-voce" id="minoVoce" title="Torna al nucleo: parlami o scrivimi lì">${svg("volume")}<span>Parlami</span></button>
      <button class="mino-ib" id="minoMenuB" title="Cosa so di te · cambiamo discorso">${svg("dots")}</button>
      <button class="mino-ib" id="minoX" title="Chiudi">${svg("x")}</button></header>
    <div id="minoCorpo"></div>
    <form id="minoForm"><textarea id="minoIn" rows="1" placeholder="Dimmi, chiedimi, o ragiona con me…" enterkeyhint="send"></textarea>
      ${SR ? `<button type="button" class="mino-ib mic" id="minoMic" title="Parla">${svg("mic")}</button>` : ""}<button class="mino-ib manda" title="Manda">${svg("up")}</button></form>`;
  document.body.appendChild(el);
  const inp = el.querySelector("#minoIn");
  el.querySelector("#minoForm").onsubmit = (e) => { e.preventDefault(); minoManda(inp.value); };
  inp.onkeydown = (e) => { e.stopPropagation(); if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); minoManda(inp.value); } if (e.key === "Escape") MINO_CASA.chiudi(); };
  inp.oninput = () => { inp.style.height = ""; inp.style.height = Math.min(inp.scrollHeight, 140) + "px"; };
  el.querySelector("#minoX").onclick = () => MINO_CASA.chiudi();
  el.querySelector("#minoMenuB").onclick = minoMenu;
  el.querySelector("#minoVoce").onclick = () => minoVoceApri();
  if (SR) el.querySelector("#minoMic").onclick = minoMic;
}

// il pulsante di Mino: un tocco apre la sua schermata (il nucleo); tenuto premuto la apre già in ascolto
function minoPulsante(b) {
  // Si apre sul «click», non quando alzi il dito: altrimenti il click che il telefono manda subito dopo finisce su quello che
  // è comparso sotto il dito (la riga per scrivere), e si apre la tastiera.
  let timer = 0, lungo = false;
  b.addEventListener("pointerdown", (e) => { if (e.button) return; lungo = false; timer = setTimeout(() => { timer = 0; lungo = true; navigator.vibrate?.(15); minoVoceApri(true); }, 380); });
  b.addEventListener("pointerup", () => { clearTimeout(timer); timer = 0; });
  b.addEventListener("pointercancel", () => { clearTimeout(timer); timer = 0; });
  b.addEventListener("click", (e) => {
    e.preventDefault();
    if (lungo) { lungo = false; return; }                // era una pressione lunga: ha già aperto in ascolto
    mvAperto() ? (MINO_CASA.voceChiudi || minoVoceChiudi)() : minoAperto() ? MINO_CASA.chiudi() : minoVoceApri();
  });
  b.addEventListener("contextmenu", (e) => e.preventDefault());
}

function mvStato(stato, etichetta) {
  MV.stato = stato;
  const el = mvEl("minoParla"); if (!el) return;
  el.dataset.stato = stato;
  if (etichetta !== undefined) mvEl("mvEtichetta").textContent = etichetta;
}

function mvFerma() {                                      // ferma il giro in corso, qualunque cosa stesse facendo
  MV.giro++;
  try { MV.sr?.abort(); } catch {} MV.sr = null;
  try { MV.mic?.via(); } catch {} MV.mic = null;
  try { MV.audio?.pause(); } catch {}
  window.speechSynthesis?.cancel();
  MV.frasi = []; MV.suona = false; MV.finito = true; MV.breve = ""; MV.scade = null; MV.finisci = null; MV.zitto = false;
}

async function mvBenvenuto() {                            // appena aperto: il punto di oggi (la prima volta), o da dove eravate rimasti
  const g = MV.giro;
  if (!Mino.caricato) await minoCarica();
  if (g !== MV.giro || !mvAperto()) return;
  let m = Mino.msgs.find((x) => x.punto === Mino.oggi);
  if (!m && Mino.oggi && Mino.puntoChiesto !== Mino.oggi) {
    Mino.puntoChiesto = Mino.oggi; mvStato("pensa", "Guardo cosa c'è oggi");
    const p = await MINO_CASA.api("POST", "mino/punto", {}).catch(() => null);
    if (p?.messaggi?.length && !Mino.msgs.some((x) => x.punto === Mino.oggi)) Mino.msgs.push(...p.messaggi);
    if (g !== MV.giro || !mvAperto()) return;
    m = Mino.msgs.find((x) => x.punto === Mino.oggi);
  } else m = [...Mino.msgs].reverse().find((x) => x.chi === "mino") || m;
  mvStato("riposo", m?.punto ? "Il punto di oggi" : "");
  if (m) mvMostra(m.testo, m.proposte); else mvEl("mvLui").innerHTML = `<p>Sono Mino. Dimmi una cosa e la annoto, chiedimi una cosa e la cerco, oppure ragioniamo insieme.</p>`;
}

function mvMostra(testo, proposte, vivo) {                 // una risposta scritta sullo schermo, coi fatti che si toccano
  const el = mvEl("mvLui"); el.innerHTML = minoTesto(testo, vivo); el.classList.toggle("lungo", testo.length > 170);
  el.querySelectorAll("[data-mf]").forEach((b) => b.onclick = () => MINO_CASA.fatto(b.dataset.mf, b.dataset.mw));
  if (proposte) {
    mvEl("mvProp").innerHTML = proposte.map((p) => `<button data-p="${esc(p)}">${esc(p)}</button>`).join("");
    mvEl("mvProp").querySelectorAll("[data-p]").forEach((b) => b.onclick = () => mvManda(b.dataset.p, false));
  }
}

function minoVoceChiudi() {
  mvFerma(); mvStato("spento", "");
  mvEl("minoParla")?.classList.remove("open");
  if (!minoAperto()) document.body.classList.remove("mino-aperto");
}

function mvTocco() {
  if (MV.stato === "ascolta" && MV.finisci) return MV.finisci();     // hai finito di parlare: manda subito quello che ha sentito
  mvAscolta();                                                       // a riposo: parla. Mentre pensa o parla: lo interrompi
}

async function mvAscoltaCasa(daSolo, g) {
  let flusso;
  try { flusso = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } }); }
  catch (e) {
    if (g !== MV.giro) return;
    if (/NotAllowed|Security/.test(e.name)) { mvEl("mvNota").textContent = "Non ho il permesso di usare il microfono."; return mvStato("riposo", "Tocca per riprovare"); }
    MV.orecchio = false; return mvAscoltaChrome(daSolo);  // microfono assente o occupato: ci prova Chrome
  }
  const lascia = () => { try { flusso.getTracks().forEach((t) => t.stop()); } catch {} };
  if (g !== MV.giro) return lascia();
  let rec, fonte, an;
  const tipo = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"].find((t) => MediaRecorder.isTypeSupported(t)) || "";
  try {
    rec = new MediaRecorder(flusso, tipo ? { mimeType: tipo, audioBitsPerSecond: 32000 } : {});
    MV.ctx.resume?.(); fonte = MV.ctx.createMediaStreamSource(flusso); an = MV.ctx.createAnalyser(); an.fftSize = 2048; fonte.connect(an);
  } catch { lascia(); MV.orecchio = false; return mvAscoltaChrome(daSolo); }
  const pezzi = [], buf = new Float32Array(an.fftSize), chi = Math.random().toString(36).slice(2, 10), attesa = daSolo ? 7000 : MV_ATTESA;
  let aperto = Date.now(), pronto = false, chiuso = false, parlato = false, ultimaVoce = 0, primaVoce = 0, caldo = 0, fondo = 0, soglia = .012, picco = 0, n = 0, anticipo = null, tic = 0;
  rec.ondataavailable = (e) => { if (e.data?.size) pezzi.push(e.data); };
  const fermo = new Promise((ok) => { rec.onstop = ok; rec.onerror = ok; });
  const via = () => {                                     // tutto spento: il microfono è libero
    clearInterval(tic);
    try { if (rec.state !== "inactive") rec.stop(); } catch {}
    try { fonte.disconnect(); } catch {}
    lascia();
  };
  const manda = (come) => {                               // la frase com'è adesso → le parole
    const q = { id: chi, n: ++n, come, tipo: (tipo.split(";")[0].split("/")[1] || "audio"), fondo: fondo.toFixed(4), soglia: soglia.toFixed(4), picco: picco.toFixed(3), voce_ms: String(primaVoce ? ultimaVoce - primaVoce : 0), ws: MINO_CASA.dove()?.ws || "" };
    return MINO_CASA.ascolta(new Blob(pezzi, { type: tipo || "audio/webm" }), q);
  };
  const fine = async (come) => {
    if (chiuso) return;
    mvEl("minoParla")?.setAttribute("data-pronto", "1"); chiuso = true; MV.scade = null; MV.finisci = null; MV.mic = null;
    const pronto = anticipo;                              // vale: dopo quella pausa non hai più detto niente
    clearInterval(tic);
    try { if (rec.state !== "inactive") rec.stop(); } catch {}
    if (!pronto) await Promise.race([fermo, new Promise((r) => setTimeout(r, 900))]);     // l'ultimo pezzo dell'audio
    via();
    if (g !== MV.giro) return;
    // tu hai toccato per parlare: la frase va sempre al Mac, anche se il volume non ha visto una voce (così un microfono
    // tarato male non ti lascia senza risposta). Dopo una sua risposta, invece, il silenzio è solo silenzio.
    if (!parlato && (daSolo ? picco < soglia * .5 : !pezzi.length)) return mvStato("riposo", daSolo ? "Tocca per parlare" : "Non ho sentito");
    mvStato("pensa", parlato ? "Ti ho sentito" : "Un attimo");
    let r = null;
    try { r = await (pronto || manda(come)); if (r?.superata) r = await manda(come); }
    catch (e) {
      if (g !== MV.giro) return;
      MV.orecchio = false; mvEl("mvNota").textContent = "Dal Mac non riesco a capire le parole (" + (e.message || "errore") + "): la prossima volta uso il microfono di Chrome.";
      return mvStato("riposo", "Tocca per riprovare");
    }
    if (g !== MV.giro) return;
    const t = (r?.testo || "").trim();
    t ? mvManda(t) : mvStato("riposo", daSolo ? "Tocca per parlare" : parlato ? "Non ho capito" : "Non ho sentito");
  };
  tic = setInterval(() => {
    if (chiuso || g !== MV.giro) return via();
    an.getFloatTimeDomainData(buf); let q = 0; for (const v of buf) q += v * v;
    const liv = Math.sqrt(q / buf.length), ora = Date.now();
    if (!pronto) {                                        // il microfono è davvero aperto: adesso si può parlare
      if (rec.state !== "recording" || liv < 1e-6) { aperto = ora; MV.scade = null; return; }
      pronto = true; aperto = ora; mvStato("ascolta", "Ti ascolto"); mvEl("minoParla")?.setAttribute("data-pronto", "1"); navigator.vibrate?.(10);
    }
    // il rumore di fondo: scende subito, sale piano (così la tua voce non lo alza). La voce è quello che lo supera di netto.
    fondo = !fondo ? liv : liv < fondo ? fondo * .6 + liv * .4 : fondo + (liv - fondo) * .003;
    soglia = Math.max(.012, fondo * 3 + .004); picco = Math.max(picco, liv);
    caldo = liv > soglia ? caldo + 1 : 0;
    MV.energia = Math.max(MV.energia, Math.min(1, liv / .12));
    if (caldo >= 2) {                                     // stai parlando
      if (!parlato) { parlato = true; primaVoce = ora; }
      ultimaVoce = ora; MV.scade = null;
      if (anticipo) { anticipo = null; mvEl("mvTu").textContent = ""; }       // hai ripreso: la versione mandata non vale più
    }
    if (!parlato) {
      MV.scade = { inizio: aperto, durata: attesa, parole: false };
      if (ora - aperto > attesa) fine("silenzio");
      return;
    }
    const zitto = ora - ultimaVoce;
    if (zitto > 250) MV.scade = { inizio: ultimaVoce, durata: MV_FINE_FRASE, parole: true };
    if (zitto >= MV_ANTICIPO && !anticipo && pezzi.length) {
      const p = manda("anticipo"); p.catch(() => {}); anticipo = p;
      p.then((r) => { if (anticipo === p && !chiuso && g === MV.giro && r?.testo) mvEl("mvTu").textContent = r.testo; }).catch(() => { if (anticipo === p) anticipo = null; });
    }
    if (zitto >= MV_FINE_FRASE) fine("parole");
    else if (ora - aperto > MV_MASSIMO) fine("massimo");
  }, 50);
  MV.mic = { via: () => { chiuso = true; via(); } };
  MV.finisci = () => fine("tocco");
  MV.scade = { inizio: aperto, durata: attesa, parole: false };
  try { rec.start(200); } catch { chiuso = true; via(); MV.mic = null; MV.orecchio = false; return mvAscoltaChrome(daSolo); }
}

// Il riconoscimento vocale della pagina (SpeechRecognition): nelle app è quello del telefono o di Apple sul Mac, senza
// rete; in Chrome è Google. Un ascolto è UNA finestra: a decidere che hai finito è un timer nostro (MV_FINE_FRASE di
// silenzio dopo l'ultima parola). Se il riconoscitore si chiude A META' FRASE (Android lo fa a ogni pausa) se ne riapre
// un altro e quello che aveva capito resta.
function mvAscoltaChrome(daSolo) {
  mvFerma(); const g = MV.giro;
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) { mvStato("riposo", "Qui il microfono non c'è"); mvEl("mvNota").textContent = "Su questo dispositivo non posso ascoltarti: scrivimi qui sotto."; return; }
  const pezzi = [];                                       // quello che hanno capito i riconoscitori già chiusi
  let finale = "", parziale = "", fineAl = 0, timer = 0, chiuso = false, riavvii = 0, r = null, partito = 0;
  const unisci = typeof dettato === "function" ? dettato : (x) => x.join(" ");        // in ascolto continuo Android ripete i pezzi: «dettato» li ricompone
  const testo = () => [...pezzi, finale, parziale].filter(Boolean).join(" ").replace(/\s+/g, " ").trim();
  const arma = (ms) => { fineAl = Date.now() + ms; MV.scade = { inizio: Date.now(), durata: ms, parole: !!testo() }; clearTimeout(timer); timer = setTimeout(chiudi, ms); };
  const chiudi = () => {
    if (chiuso) return; chiuso = true; clearTimeout(timer);
    if (g !== MV.giro) return;
    MV.scade = null; MV.finisci = null;
    try { r?.abort(); } catch {} MV.sr = null;
    const t = testo();
    t ? mvManda(t) : mvStato("riposo", daSolo ? "Tocca per parlare" : "Non ho sentito");
  };
  const avvia = () => {
    const q = new SR(); r = q; MV.sr = q;
    q.lang = "it-IT"; q.interimResults = true; q.continuous = true; partito = Date.now();
    const mio = (f) => (e) => { if (r === q && !chiuso && g === MV.giro) f(e); };
    q.onspeechstart = mio(() => { if (fineAl - Date.now() < MV_FINE_FRASE) arma(MV_FINE_FRASE); });      // c'è voce: non chiudere adesso
    q.onresult = mio((e) => {
      const fermi = []; let p = "";
      for (const x of e.results) { const t = x[0]?.transcript || ""; if (x.isFinal) fermi.push(t); else p += " " + t; }
      finale = unisci(fermi).trim(); parziale = p.trim();
      mvEl("mvTu").textContent = testo(); MV.energia = Math.min(1, MV.energia + .45);
      arma(MV_FINE_FRASE);
    });
    q.onerror = mio((e) => {
      if (!["not-allowed", "service-not-allowed", "audio-capture", "network", "language-not-supported"].includes(e.error)) return;      // «no-speech» e simili: ci pensa onend
      mvEl("mvNota").textContent = /allowed/.test(e.error) ? "Non ho il permesso di usare il microfono." : e.error === "network" ? "Per ascoltarti serve la rete." : "Il microfono non va (" + e.error + ").";
      chiuso = true; clearTimeout(timer); MV.scade = null; MV.sr = null; mvStato("riposo", "Tocca per riprovare");
    });
    q.onend = () => {
      if (r !== q) return;
      const qui = [finale, parziale].filter(Boolean).join(" "); if (qui) pezzi.push(qui);
      finale = parziale = "";
      if (chiuso || g !== MV.giro) return;
      // chiuso dal telefono prima del tempo: si riapre solo se stavi già parlando (o se si è chiuso appena aperto, una volta)
      const aMeta = pezzi.length > 0, subito = Date.now() - partito < 1200 && riavvii === 0;
      if ((aMeta || subito) && Date.now() < fineAl - 150 && riavvii < 4) { riavvii++; try { avvia(); return; } catch {} }
      chiudi();
    };
    q.start();
  };
  mvStato("ascolta", "Ti ascolto"); mvEl("mvTu").textContent = ""; mvEl("mvProp").innerHTML = ""; navigator.vibrate?.(10);
  MV.finisci = chiudi;
  arma(daSolo ? 7000 : MV_ATTESA);
  try { avvia(); } catch { chiuso = true; clearTimeout(timer); MV.scade = null; mvStato("riposo", "Il microfono non parte"); }
}

// la voce scelta è del dispositivo (nell'app Android: una voce del telefono senza rete)? → il suo nome, sennò null
const mvVoceQui = () => MV_VOCI.find((v) => v.id === MV.voce)?.qui || null;

function mvFrase(testo, g) {                              // una frase pronta da dire: l'audio si prepara subito, si suona al suo turno
  testo = mvPulito(MV.breve + " " + testo);
  if (!testo) return;
  if (testo.length < 28 && !MV.finito) { MV.breve = testo; return; }        // troppo corta da sola: aspetta la prossima
  MV.breve = "";
  MV.frasi.push({ testo, audio: (MV.kokoro || MV.google) && !mvVoceQui() ? MINO_CASA.audio(testo, MV.vel).catch(() => null) : Promise.resolve(null) });
  mvAvanti(g);
}

async function mvAvanti(g) {
  if (g !== MV.giro || MV.suona) return;
  const f = MV.frasi.shift();
  if (!f) { if (MV.finito) mvDopo(g); return; }
  MV.suona = true;
  const audio = await f.audio;
  if (g !== MV.giro) return;
  mvStato("parla", "Mino"); mvEl("mvLui").textContent = f.testo;
  const poi = () => { if (g !== MV.giro) return; MV.suona = false; mvAvanti(g); };
  if (audio) {
    const url = URL.createObjectURL(audio);
    MV.audio.onended = () => { URL.revokeObjectURL(url); poi(); }; MV.audio.onerror = poi;
    MV.audio.src = url; MV.audio.play().catch(poi);
  } else if (window.speechSynthesis) {                    // senza la voce IA: quella del dispositivo
    const u = new SpeechSynthesisUtterance(f.testo); u.lang = "it-IT"; u.rate = MV.vel; u.onend = poi; u.onerror = poi; MV.finta = true;
    const qui = mvVoceQui(); if (qui) u.voice = speechSynthesis.getVoices().find((v) => v.name === qui) || null;
    speechSynthesis.speak(u);
  } else setTimeout(poi, 400 + f.testo.length * 55);
}

function mvDopo(g) {                                       // ha finito di parlare: il microfono si riapre da solo (dopo un respiro, per non sentire la sua coda)
  MV.finta = false; mvStato("riposo", "");
  if (MV.zitto) { MV.zitto = false; return; }             // era solo la prova di una voce: il microfono resta chiuso
  setTimeout(() => { if (g === MV.giro && mvAperto()) mvAscolta(true); }, 380);
}

// «ok», «va bene», «grazie»… detti a voce quando Mino non ti aveva chiesto niente: la conversazione è finita, si chiude
// la schermata senza disturbare il modello. Se l'ultima risposta era una domanda (o aveva risposte pronte) «ok» è un sì
// e va a Mino come sempre.
const MV_CHIUSURA = /^(ok(ay|ei)?|va bene|va benissimo|benissimo|bene|perfetto|ottimo|d'accordo|a posto|tutto chiaro|chiaro|capito|ricevuto|basta( così)?|niente|nient'altro|no grazie|grazie|grazie mille|grazie tante|ti ringrazio|ciao|a dopo|a più tardi|buonanotte)(,? (grazie|ciao|mino|a dopo|perfetto|va bene))*$/;
function mvSoloChiusura(testo) {
  const t = testo.toLowerCase().replace(/[’`]/g, "'").replace(/[.!?…]+/g, "").replace(/\s+/g, " ").trim();
  if (!MV_CHIUSURA.test(t)) return false;
  const ultimo = [...Mino.msgs].reverse().find((m) => m.chi === "mino");
  return !(ultimo && (/\?\s*$/.test(mvPulito(ultimo.testo || "")) || ultimo.proposte?.length));
}

async function mvManda(testo, aVoce = true) {              // aVoce: gliel'hai detto a voce, quindi risponde a voce; scritto → risponde scritto
  if (aVoce && mvSoloChiusura(testo)) { mvFerma(); navigator.vibrate?.(10); toast("A dopo"); return (MINO_CASA.voceChiudi || minoVoceChiudi)(); }
  mvFerma(); const g = MV.giro;
  mvStato("pensa", "Ci penso"); mvEl("mvTu").textContent = testo; mvEl("mvLui").classList.remove("lungo");
  for (const id of ["mvLui", "mvCarte", "mvProp"]) mvEl(id).innerHTML = "";
  const mio = { chi: "tu", testo, t: Date.now() / 1000, locale: true };
  Mino.msgs.push(mio);
  let tutto = "", letto = 0, fine = null, errore = null; MV.finito = false;
  const taglia = (ultima) => {                             // dal testo che arriva, le frasi complete non ancora dette
    let t = tutto.replace(/\n\s*(→|->|>>)[^\n]*$/, "");                // la riga delle risposte pronte non si legge
    if (!ultima) t = t.replace(/\[f:[^\]]*$/, "").replace(/\n\s*[-–>→]?$/, "");
    const fineFrase = (r) => {                             // dove finisce la prima frase di r (-1: non è ancora finita)
      for (let k = 0; k < r.length; k++) {
        if (r[k] === "\n") return k + 1;
        if (!".!?…".includes(r[k])) continue;
        let q = k + 1; while (q < r.length && ".!?…".includes(r[q])) q++;
        const m = /^(\s*\[f:[^\]]*\])+/.exec(r.slice(q)); if (m) q += m[0].length;
        if (q >= r.length) return ultima ? q : -1;
        if (/\s/.test(r[q])) return q;                     // un punto seguito da una cifra («19.00») non chiude la frase
        k = q - 1;
      }
      return -1;
    };
    let fin = 0, k;
    const resto = t.slice(letto);
    while ((k = fineFrase(resto.slice(fin))) > 0) { mvFrase(resto.slice(fin, fin + k), g); fin += k; }
    if (ultima && resto.slice(fin).trim()) { mvFrase(resto.slice(fin), g); fin = resto.length; }
    letto += fin;
  };
  try {
    await MINO_CASA.flusso({ testo, dove: MINO_CASA.dove(), voce: aVoce }, (j) => {
      if (j.errore) errore = j.errore;
      if (j.fine) fine = j.fine.messaggi;
      if (g !== MV.giro) return;
      if (j.rifai) { tutto = ""; letto = 0; MV.frasi = []; MV.breve = ""; mvEl("mvLui").textContent = ""; }      // riparte: quello che non ha ancora detto non lo dice
      if (j.passo && !tutto) mvStato("pensa", j.passo);
      if (j.testo) { tutto += j.testo; if (aVoce) taglia(false); else { mvStato("parla", "Mino"); MV.energia = Math.min(1, MV.energia + .25); mvMostra(tutto, null, true); } }
      if (j.carte) mvEl("mvCarte").innerHTML += j.carte.filter((c) => c.tipo !== "cosa").map((c) => `<span>${svg(c.tipo === "io" ? "key" : (MINO_OP[c.op] || MINO_OP.nuovo)[0])}${esc(c.tipo === "io" ? "Me lo ricordo" : (MINO_OP[c.op] || MINO_OP.nuovo)[1] + " · " + c.ws_nome)}</span>`).join("");
    });
  } catch (e) { errore = errore || e.message; }
  const i = Mino.msgs.indexOf(mio);
  if (fine) { if (i >= 0) Mino.msgs.splice(i, 1); Mino.msgs.push(...fine); if (fine[1].carte.some((c) => c.tipo === "op")) MINO_CASA.dopo(); }
  if (g !== MV.giro) return;
  if (!fine) { MV.finito = true; mvStato("riposo", "Non ci sono riuscito"); mvEl("mvNota").textContent = errore || "Il Mac non risponde."; return; }
  MV.finito = true;
  if (!aVoce) { mvMostra(fine[1].testo, fine[1].proposte || []); return mvStato("riposo", ""); }
  taglia(true);
  if (MV.breve) { const b = MV.breve; MV.breve = ""; MV.frasi.push({ testo: b, audio: MV.kokoro ? MINO_CASA.audio(b, MV.vel).catch(() => null) : Promise.resolve(null) }); }
  mvEl("mvProp").innerHTML = (fine[1].proposte || []).map((p) => `<button data-p="${esc(p)}">${esc(p)}</button>`).join("");
  mvEl("mvProp").querySelectorAll("[data-p]").forEach((b) => b.onclick = () => mvManda(b.dataset.p, true));
  mvAvanti(g);
}

// il nucleo: la costellazione dentro due anelli a tacche. Cambia con lo stato, e l'energia (voce, parole sentite) lo muove.
function mvDisegna(ora) {
  const el = mvEl("minoParla"); if (!el?.classList.contains("open")) return;
  const cv = el.querySelector("canvas"), dpr = window.devicePixelRatio || 1, lato = cv.clientWidth;
  if (cv.width !== Math.round(lato * dpr)) { cv.width = cv.height = Math.round(lato * dpr); }
  const g = cv.getContext("2d"), c = lato / 2, R = lato * .30, s = MV.stato, sec = ora / 1000;
  g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, lato, lato);
  if (s === "parla") {
    if (MV.an && !MV.finta) { MV.an.getByteTimeDomainData(MV.onda); let q = 0; for (const v of MV.onda) q += (v - 128) * (v - 128); MV.energia = Math.max(MV.energia, Math.min(1, Math.sqrt(q / MV.onda.length) / 26)); }
    else MV.energia = Math.max(MV.energia, .35 + .3 * Math.abs(Math.sin(sec * 9)) * Math.abs(Math.sin(sec * 2.3)));
  }
  MV.liscia += (MV.energia - MV.liscia) * .25; MV.energia *= .9;
  const e = MV.liscia, respiro = .5 + .5 * Math.sin(sec * 1.3);
  const col = (hex, a) => { const n = parseInt(hex.replace("#", "").padEnd(6, "0").slice(0, 6), 16); return `rgba(${n >> 16 & 255},${n >> 8 & 255},${n & 255},${a})`; };
  const acc = /^#/.test(MV.acc) ? MV.acc : "#f5c518", ink = /^#/.test(MV.ink) ? MV.ink : "#a9a59b";
  MV.rot += s === "pensa" ? .022 : s === "ascolta" ? .008 : .0025;
  // anello esterno a tacche
  for (let k = 0; k < 72; k++) {
    const a = MV.rot + k * Math.PI / 36, lungo = k % 6 === 0, r1 = R * 1.52, r2 = r1 + (lungo ? R * .09 : R * .045);
    g.strokeStyle = col(lungo ? acc : ink, lungo ? .5 + e * .4 : .28); g.lineWidth = lungo ? 1.6 : 1;
    g.beginPath(); g.moveTo(c + Math.cos(a) * r1, c + Math.sin(a) * r1); g.lineTo(c + Math.cos(a) * r2, c + Math.sin(a) * r2); g.stroke();
  }
  // tre archi che girano al contrario
  g.lineWidth = 2; g.strokeStyle = col(acc, s === "spento" ? .15 : .3 + e * .5 + (s === "riposo" ? respiro * .1 : 0));
  for (let k = 0; k < 3; k++) { const a = -MV.rot * 1.7 + k * Math.PI * 2 / 3; g.beginPath(); g.arc(c, c, R * (1.34 + e * .04), a, a + Math.PI * .42); g.stroke(); }
  // mentre ascolta: l'arco del tempo che resta prima che consideri finita la frase
  if (s === "ascolta" && MV.scade) {
    const resta = Math.max(0, 1 - (Date.now() - MV.scade.inizio) / MV.scade.durata);
    g.strokeStyle = col(MV.scade.parole ? acc : ink, MV.scade.parole ? .85 : .45); g.lineWidth = 3; g.lineCap = "round";
    g.beginPath(); g.arc(c, c, R * 1.2, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * resta); g.stroke(); g.lineCap = "butt";
  }
  // onde quando ascolta
  if (s === "ascolta" && (!MV.onde.length || ora - MV.onde[MV.onde.length - 1] > 620 - e * 300)) MV.onde.push(ora);
  MV.onde = MV.onde.filter((t0) => ora - t0 < 1700);
  for (const t0 of MV.onde) { const p = (ora - t0) / 1700; g.strokeStyle = col(acc, (1 - p) * .45); g.lineWidth = 1.5; g.beginPath(); g.arc(c, c, R * (.5 + p * 1.0), 0, Math.PI * 2); g.stroke(); }
  // la costellazione: i quattro nodi del logo, uno acceso
  const P = [[13, 34], [24, 14], [35, 30], [38, 16]].map(([x, y]) => [c + (x - 25.5) / 14 * R * .82, c + (y - 24) / 14 * R * .82]);
  const linee = [[0, 1], [1, 2], [2, 0], [2, 3], [3, 1]];
  g.strokeStyle = col(ink, .55); g.lineWidth = 1.6; g.lineJoin = "round";
  for (const [a, b] of linee) { g.beginPath(); g.moveTo(...P[a]); g.lineTo(...P[b]); g.stroke(); }
  if (s === "pensa") {                                     // una luce corre lungo le linee: il pensiero che attraversa la memoria
    const giro = [0, 1, 2, 0, 2, 3, 1, 0], t = (sec * 2.4) % (giro.length - 1), k = Math.floor(t), f = t - k, A = P[giro[k]], B = P[giro[k + 1]];
    const x = A[0] + (B[0] - A[0]) * f, y = A[1] + (B[1] - A[1]) * f;
    g.strokeStyle = col(acc, .9); g.lineWidth = 2.4; g.beginPath(); g.moveTo(A[0] + (B[0] - A[0]) * Math.max(0, f - .35), A[1] + (B[1] - A[1]) * Math.max(0, f - .35)); g.lineTo(x, y); g.stroke();
    g.fillStyle = acc; g.shadowColor = acc; g.shadowBlur = 16; g.beginPath(); g.arc(x, y, R * .05, 0, Math.PI * 2); g.fill(); g.shadowBlur = 0;
  }
  P.forEach(([x, y], k) => {
    const acceso = k === 1, r = R * (acceso ? .13 : k === 3 ? .065 : .08) * (1 + (acceso ? e * .55 + (s === "riposo" ? respiro * .08 : 0) : s === "ascolta" ? e * .3 : 0));
    if (acceso) {
      g.shadowColor = acc; g.shadowBlur = s === "spento" ? 0 : 14 + e * 34 + (s === "riposo" ? respiro * 8 : 0);
      if (s === "parla") { g.strokeStyle = col(acc, .35 * e + .1); g.lineWidth = 1.5; g.beginPath(); g.arc(x, y, r + R * (.1 + e * .28), 0, Math.PI * 2); g.stroke(); }
    }
    g.fillStyle = acceso ? acc : ink; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill(); g.shadowBlur = 0;
  });
  requestAnimationFrame(mvDisegna);
}

// ---------------------------------------------------------------- tieni premuto un messaggio: copia o elimina
// Uguale su Mac, telefono e PC: dopo ~½ s sopra il messaggio compare una barretta con quando è stato scritto e le icone.
// Eliminare una domanda propone anche «con la risposta». Si salva dopo 5 s: fino ad allora «Annulla» rimette tutto com'era.
// Ogni messaggio ha un id suo, che non cambia mai: il Mac lo usa per salvarlo (una riga per messaggio, conversazioni.py)
// e per riconoscerlo quando due dispositivi scrivono nella stessa chat. Nasce qui, la prima volta che serve.
const msgId = (m) => (m.id ||= "m" + Math.random().toString(36).slice(2, 12));
const chatConId = (chat) => { (chat.messages || []).forEach(msgId); return chat; };
const msgChiave = msgId;
// Lo stesso messaggio in due versioni della chat: stesso id; per quelli di prima degli id, stesso autore e stesso testo
// (una risposta ancora in scrittura è l'inizio di quella finita).
const stessoMsg = (a, b) => a.id && b.id ? a.id === b.id
  : a.role === b.role && (a.content === b.content || (a.role === "assistant" && ((a.content || "").startsWith(b.content || "") || (b.content || "").startsWith(a.content || ""))));

// ---------------------------------------------------------------- al Mac va solo quello che cambia
// Di ogni chat tengo a mente com'era l'ultima volta che il Mac e io ci siamo parlati (SUL_MAC). Salvare vuol dire
// confrontarla con com'è adesso e mandare la differenza: i messaggi nuovi o cambiati, gli id di quelli tolti, le voci
// della chat che non sono più le stesse (titolo, data, riassunto…). Chi la cambia non deve ricordarsi di dire che cosa
// ha cambiato, e due dispositivi nella stessa chat non si pestano i piedi: ognuno tocca solo i suoi messaggi.
const SUL_MAC = new WeakMap();                                    // chat → { dati: {voce: json}, msg: Map(id → json) }
const CHAT_FISSI = new Set(["id", "messages", "rev", "tolti"]);   // voci che non decide chi salva
const RIMESSI = new Set();                                        // messaggi cancellati e poi rivoluti (un «Annulla»)
function chatFoto(chat) {
  const dati = {};
  for (const [k, v] of Object.entries(chat)) if (!CHAT_FISSI.has(k) && v !== undefined) dati[k] = JSON.stringify(v);
  return { dati, msg: new Map((chat.messages || []).map((m) => [msgId(m), JSON.stringify(m)])) };
}
// una chat appena arrivata dal Mac: è già lì com'è
const chatVista = (chat) => { SUL_MAC.set(chat, chatFoto(chat)); return chat; };
function chatCambi(chat) {
  const ora = chatFoto(chat), prima = SUL_MAC.get(chat) || { dati: {}, msg: new Map() };
  const dati = {}, metti = [], dove = {};
  for (const [k, v] of Object.entries(ora.dati)) if (prima.dati[k] !== v) dati[k] = JSON.parse(v);
  for (const k of Object.keys(prima.dati)) if (!(k in ora.dati)) dati[k] = null;
  const lista = chat.messages || [];
  lista.forEach((m, i) => {
    if (prima.msg.get(m.id) === ora.msg.get(m.id)) return;
    metti.push(JSON.parse(ora.msg.get(m.id)));
    if (prima.msg.has(m.id)) return;
    // uno nuovo va in fondo; se dopo di lui ce n'è uno che il Mac ha già (un «Annulla»), gli va davanti
    const dopo = lista.slice(i + 1).find((x) => prima.msg.has(x.id));
    if (dopo) dove[m.id] = dopo.id;
  });
  // un messaggio già cancellato torna solo se qualcuno l'ha voluto (RIMESSI): il Mac gli altri li ignora
  const rimetti = metti.filter((m) => RIMESSI.has(m.id)).map((m) => m.id);
  const togli = [...prima.msg.keys()].filter((id) => !ora.msg.has(id));
  if (SUL_MAC.has(chat) && !metti.length && !togli.length && !Object.keys(dati).length) return null;
  return { corpo: { rev: chat.rev || 0, dati, metti, togli, prima: dove, ...(rimetti.length ? { rimetti } : {}) }, foto: ora };
}
// Manda i cambi di una chat, uno alla volta per chat. invia(corpo) → la risposta del Mac ({rev, chat?, cancellata?}).
// → {niente: true} se non c'era niente da mandare, sennò la risposta.
const CHAT_IN_VIAGGIO = new WeakMap();
function chatManda(chat, invia) {
  const p = (CHAT_IN_VIAGGIO.get(chat) || Promise.resolve()).catch(() => {}).then(async () => {
    const c = chatCambi(chat);
    if (!c) return { niente: true };
    const r = (await invia(c.corpo)) || {};
    if (r.cancellata) return r;                    // sul Mac è nel cestino, e ci resta
    if (r.rev != null) chat.rev = r.rev;
    SUL_MAC.set(chat, c.foto);                     // quello che ho mandato ora è sul Mac
    (c.corpo.rimetti || []).forEach((id) => RIMESSI.delete(id));
    if (r.chat) adottaChat(chat, r.chat);          // nel frattempo ci ha scritto un altro dispositivo: prendo anche il suo
    return r;
  });
  CHAT_IN_VIAGGIO.set(chat, p);
  return p;
}
// La chat com'è sul Mac entra in quella che ho in mano. Si confrontano tre cose: com'era l'ultima volta (SUL_MAC), com'è
// qui, com'è là. Di ogni messaggio tengo il mio oggetto (una risposta in scrittura continua a crescere lì dentro).
//   c'è di qua e di là    se non l'avevo toccato prende il contenuto del Mac, sennò resta il mio e parte al prossimo salvataggio
//   solo là               nuovo: entra. Ma se c'era l'ultima volta, l'ho tolto io e non l'ho ancora detto: resta tolto
//   solo qui              mai stato sul Mac: è nuovo, resta in fondo. C'era l'ultima volta: l'ha cancellato un altro, ed esce;
//                         resta soltanto se qui il suo testo era andato avanti (una risposta ancora in arrivo): perderlo sarebbe peggio
function adottaChat(loc, srv) {
  const foto = SUL_MAC.get(loc)?.msg || new Map();
  const prima = [...(loc.messages || [])], liberi = [...prima], miei = new Set(liberi.map((m) => m.id));
  loc.messages = (srv.messages || []).filter((m) => !(foto.has(m.id) && !miei.has(m.id))).map((m) => {
    const i = liberi.findIndex((x) => stessoMsg(x, m));
    if (i < 0) return m;
    const mio = liberi.splice(i, 1)[0];
    if (!mio.id || foto.get(mio.id) === JSON.stringify(mio)) { for (const k of Object.keys(mio)) delete mio[k]; Object.assign(mio, m); }
    return mio;
  });
  for (const m of liberi) {
    const era = foto.get(m.id);
    if (!era) { loc.messages.push(m); continue; }
    if (JSON.parse(era).content === m.content) continue;
    RIMESSI.add(m.id);
    const sopra = prima.slice(0, prima.indexOf(m)).reverse().find((x) => loc.messages.includes(x));
    loc.messages.splice(sopra ? loc.messages.indexOf(sopra) + 1 : 0, 0, m);
  }
  // lo stesso per le voci della chat: quelle che non avevo cambiato io diventano quelle del Mac
  const mieVoci = SUL_MAC.get(loc)?.dati || {};
  for (const k of new Set([...Object.keys(srv), ...Object.keys(mieVoci)])) {
    if (CHAT_FISSI.has(k)) continue;
    const intatta = k in loc ? mieVoci[k] === JSON.stringify(loc[k]) : !(k in mieVoci);
    if (!intatta) continue;
    if (k in srv) loc[k] = srv[k]; else delete loc[k];
  }
  loc.rev = srv.rev;
  SUL_MAC.set(loc, chatFoto(srv));
}

// ---------------------------------------------------------------- i salvataggi delle chat, per tutte e due le app
// Un salvataggio appartiene al workspace e alla chat in cui è nato: cambiare workspace, chiudere la chat o perdere il Mac
// non lo sposta e non lo cancella. Resta in elenco finché il Mac non conferma; se non riesce si riprova da solo, sempre
// più di rado, e intanto l'app lo mostra («Da salvare», «Riprova»).
// L'app dice in Salvataggi.casa: invia(wid, id, corpo), attesa (ms prima di partire: raggruppa i cambi vicini),
// arrivata(chat, wid, risposta) e stato(come) per ridisegnare il segnalino.
const Salvataggi = {
  casa: null, voci: new Map(),                                    // "wid/chat" → { chat, wid, prove, timer, inCorso, ancora }
  chiave: (wid, id) => wid + "/" + id,
  salva(chat, wid, subito) {
    const k = this.chiave(wid, chat.id), d = this.voci.get(k) || { prove: 0 };
    Object.assign(d, { chat, wid }); this.voci.set(k, d);
    if (d.inCorso) { d.ancora = true; return; }                   // uno solo per volta: quello dopo porta la versione nuova
    clearTimeout(d.timer);
    if (subito || !this.casa.attesa) this.manda(d); else d.timer = setTimeout(() => this.manda(d), this.casa.attesa);
    this.segna();
  },
  async manda(d) {
    clearTimeout(d.timer); d.inCorso = true; d.ancora = false; this.segna();
    const k = this.chiave(d.wid, d.chat.id);
    try {
      const r = await chatManda(d.chat, (corpo) => this.casa.invia(d.wid, d.chat.id, corpo));
      const guarita = d.prove; d.prove = 0; d.inCorso = false;
      if (d.ancora) this.salva(d.chat, d.wid); else if (this.voci.get(k) === d) this.voci.delete(k);
      this.casa.arrivata?.(d.chat, d.wid, r, guarita);
    } catch (e) {
      d.inCorso = false; d.prove++; d.perche = e.message;
      if (this.voci.get(k) !== d) return;                         // intanto la chat è stata cancellata
      d.timer = setTimeout(() => this.manda(d), Math.min(60e3, 5e3 * 2 ** (d.prove - 1)));
      if (d.prove === 1) this.casa.fallita?.(d.chat, d.wid, e);
    } finally { this.segna(); }
  },
  riprova() { for (const d of this.voci.values()) if (!d.inCorso) this.manda(d); },
  // prima di cancellare una chat: quello che aveva in sospeso arriva al Mac (così nel cestino ci va intera), poi non se ne parla più
  async completa(wid, id) {
    const k = this.chiave(wid, id), d = this.voci.get(k); if (!d) return;
    clearTimeout(d.timer);
    try { await chatManda(d.chat, (corpo) => this.casa.invia(wid, id, corpo)); } catch (e) { this.salva(d.chat, wid); throw e; }
    if (this.voci.get(k) === d) this.voci.delete(k);
    this.segna();
  },
  // com'è messa una chat, o tutte: "" niente da dire · "attesa" · "corso" · "errore"
  stato(wid, id) {
    const v = [...this.voci.values()].filter((d) => wid === undefined || (d.wid === wid && (id === undefined || d.chat.id === id)));
    return v.some((d) => d.prove) ? "errore" : v.some((d) => d.inCorso) ? "corso" : v.length ? "attesa" : "";
  },
  segna() { this.casa.stato?.(); },
  // L'elenco letto dal Mac, unito a quello che c'è qui: le chat che ho in mano restano gli stessi oggetti, quelle con
  // un salvataggio in sospeso pure se nel frattempo ero altrove, e quelle nate qui e non ancora arrivate non spariscono.
  unisci(wid, srv, mie = []) {
    const qui = new Map(mie.map((c) => [c.id, c])), mosse = [];
    for (const d of this.voci.values()) if (d.wid === wid) qui.set(d.chat.id, d.chat);
    const out = srv.map((s) => {
      const c = qui.get(s.id); if (!c) return chatVista(s);
      qui.delete(s.id);
      if ((c.rev || 0) !== (s.rev || 0) || c.messages.length !== (s.messages || []).length) { adottaChat(c, s); mosse.push(c); }
      return c;
    });
    for (const c of qui.values()) if (this.voci.has(this.chiave(wid, c.id)) && !SUL_MAC.has(c)) out.unshift(c);
    for (const c of mosse) if (!this.voci.has(this.chiave(wid, c.id)) && chatCambi(c)) this.salva(c, wid);
    return out;
  },
};
function msgElimina(chat, idx) {
  const via = [...new Set(idx)].filter((i) => chat.messages[i]).sort((a, b) => a - b);
  const tolti = via.map((i) => chat.messages[i]);
  const primaRiass = chat.riassunto ? { ...chat.riassunto } : null;
  chat.messages = chat.messages.filter((_, i) => !via.includes(i));
  if (chat.riassunto) {                                     // il riassunto segna «fin qui» con un indice: si sposta con loro
    chat.riassunto.fino -= via.filter((i) => i < primaRiass.fino).length;
    if (chat.riassunto.fino <= 0) delete chat.riassunto;
  }
  return {
    conferma() {},                                         // niente da segnare: al salvataggio il Mac saprà che non ci sono più
    annulla() { via.forEach((i, k) => { chat.messages.splice(i, 0, tolti[k]); RIMESSI.add(msgId(tolti[k])); }); if (primaRiass) chat.riassunto = primaRiass; },
  };
}
function msgPremuto(contenitore, cfg) {   // cfg: { chat(), occupato(i), salva(chat), ridisegna(), copia(testo), avviso(testo, annulla) }
  let timer = null, x = 0, y = 0;
  const via = () => { clearTimeout(timer); timer = null; };
  contenitore.addEventListener("pointerdown", (e) => {
    if (e.button > 0 || e.target.closest("a, button, summary, input, textarea, .msgmenu")) return;
    const row = e.target.closest("[data-i]"); if (!row || !cfg.chat()) return;
    x = e.clientX; y = e.clientY; via();
    timer = setTimeout(() => { timer = null; window.getSelection?.().removeAllRanges(); msgMenu(row, cfg); }, 520);
  });
  contenitore.addEventListener("pointermove", (e) => { if (timer && Math.hypot(e.clientX - x, e.clientY - y) > 10) via(); });
  for (const ev of ["pointerup", "pointercancel", "scroll"]) contenitore.addEventListener(ev, via, true);
  contenitore.addEventListener("contextmenu", (e) => { if (e.target.closest("[data-i]") && e.pointerType !== "mouse" && !e.target.closest("a")) e.preventDefault(); });
}
function msgMenuChiudi() { document.querySelector(".msgmenu")?.remove(); document.querySelectorAll(".msg-scelto").forEach((r) => r.classList.remove("msg-scelto")); }
function msgMenu(row, cfg) {
  msgMenuChiudi();
  const chat = cfg.chat(), i = +row.dataset.i, m = chat.messages[i];
  if (!m) return;
  navigator.vibrate?.(10);
  const tua = m.role === "user", risp = tua && chat.messages[i + 1]?.role === "assistant" ? i + 1 : null;
  const ora = m.t ? new Date(m.t).toLocaleString("it-IT", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "senza orario";
  const b = (k, ic, t, extra = "") => `<button data-mm="${k}"${extra}>${svg(ic)}<span>${t}</span></button>`;
  const el = document.createElement("div"); el.className = "msgmenu"; el.setAttribute("role", "menu");
  el.innerHTML = `<small>${tua ? "Scritto" : "Risposto"} · ${esc(ora)}</small><div class="mm-b">${b("copia", "copy", "Copia")}${tua && cfg.modifica ? b("modifica", "edit", "Modifica") : ""}${b("via", "trash", tua ? "Elimina domanda" : "Elimina risposta", ' class="pericolo"')}${risp != null ? b("tutto", "trash", "Con la risposta", ' class="pericolo"') : ""}</div>`;
  document.body.appendChild(el); row.classList.add("msg-scelto");
  const r = row.getBoundingClientRect(), w = el.offsetWidth, h = el.offsetHeight, vw = document.documentElement.clientWidth;
  const sopra = r.top - h - 8 > 60, top = sopra ? r.top - h - 8 : Math.min(r.bottom + 8, innerHeight - h - 12);
  Object.assign(el.style, { top: Math.max(12, top) + "px", left: Math.max(10, Math.min(vw - w - 10, (tua ? r.right - w : r.left))) + "px" });
  el.onclick = (e) => {
    const k = e.target.closest("[data-mm]")?.dataset.mm; if (!k) return;
    msgMenuChiudi();
    if (k === "copia") return cfg.copia(m.content || "");
    if (k === "modifica") return cfg.occupato(i) || cfg.occupato(risp ?? i) ? cfg.avviso("Aspetta che la risposta finisca") : msgModifica(chat, i, cfg);
    const idx = k === "tutto" ? [i, risp] : [i];
    if (idx.some((j) => cfg.occupato(j))) return cfg.avviso("Aspetta che la risposta finisca");
    const op = msgElimina(chat, idx);
    cfg.ridisegna();
    let fatto = false;
    const salva = () => { if (fatto) return; fatto = true; op.conferma(); cfg.salva(chat); document.removeEventListener("visibilitychange", nascosta); };
    const nascosta = () => document.hidden && salva();
    document.addEventListener("visibilitychange", nascosta);
    const timer = setTimeout(salva, 5000);
    cfg.avviso(idx.length > 1 ? "Domanda e risposta eliminate" : tua ? "Domanda eliminata" : "Risposta eliminata",
      () => { if (fatto) return; fatto = true; clearTimeout(timer); document.removeEventListener("visibilitychange", nascosta); op.annulla(); cfg.ridisegna(); });
  };
  const fuori = (e) => { if (!e.target.closest(".msgmenu")) { msgMenuChiudi(); document.removeEventListener("pointerdown", fuori, true); } };
  setTimeout(() => document.addEventListener("pointerdown", fuori, true));
  addEventListener("scroll", msgMenuChiudi, { once: true, capture: true });
}
// «Modifica e rimanda»: il testo della domanda torna nel riquadro di scrittura, con sopra una fascetta che dice cosa stai
// cambiando. All'invio la vecchia domanda e la sua risposta escono (come quelle eliminate) e la
// domanda corretta riparte: se era l'ultima resta al suo posto, se era più indietro la nuova risposta arriva in fondo.
// Le fonti indicate con @ e le foto della domanda vecchia passano alla nuova. ✕ sulla fascetta lascia tutto com'era.
let MSG_MOD = null;                       // { id della chat, impronta della domanda e della risposta, cfg }
function msgModifica(chat, i, cfg) {
  const m = chat.messages[i], r = chat.messages[i + 1]?.role === "assistant" ? chat.messages[i + 1] : null;
  MSG_MOD = { id: chat.id, chiavi: [m, r].filter(Boolean).map(msgChiave), t: m.t, ultima: !chat.messages.slice(i + 2).some((x) => x.role === "user"), cfg };
  cfg.modifica?.(m);                      // l'app rimette nel riquadro le fonti indicate
  const inp = document.getElementById("input");
  if (inp) { inp.value = m.content || ""; inp.dispatchEvent(new Event("input")); inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length); }
  msgModFascetta();
}
function msgModFascetta() {               // la ridisegnano anche le app quando rifanno il riquadro di scrittura
  document.querySelector(".msgmod")?.remove();
  const comp = document.getElementById("composer");
  if (!MSG_MOD || !comp) return;
  if (MSG_MOD.cfg.chat()?.id !== MSG_MOD.id) return;   // sei in un'altra chat: la modifica aspetta, senza fascetta
  const ora = MSG_MOD.t ? new Date(MSG_MOD.t).toLocaleString("it-IT", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "";
  const el = document.createElement("div"); el.className = "msgmod";
  el.innerHTML = `${svg("edit")}<div><b>Modifichi la domanda${ora ? " di " + esc(ora) : ""}</b><small>${MSG_MOD.ultima ? "Invia: la nuova domanda prende il posto della vecchia e Mino risponde di nuovo" : "Invia: vecchia domanda e risposta escono, la nuova risposta arriva in fondo alla chat"}</small></div><button aria-label="Lascia com'era" title="Lascia com'era">${svg("x")}</button>`;
  el.querySelector("button").onclick = () => { MSG_MOD = null; el.remove(); const inp = document.getElementById("input"); if (inp) { inp.value = ""; inp.dispatchEvent(new Event("input")); } };
  comp.parentNode.insertBefore(el, comp);
}
// la chiamano le app all'invio, prima di aggiungere la domanda: toglie la vecchia e la restituisce (per fonti e foto)
function msgModApplica(chat) {
  const mod = MSG_MOD; MSG_MOD = null; document.querySelector(".msgmod")?.remove();
  if (!mod || !chat || chat.id !== mod.id) return null;
  const idx = mod.chiavi.map((k) => chat.messages.findIndex((x) => msgChiave(x) === k)).filter((i) => i >= 0);
  if (!idx.length) return null;
  const vecchia = chat.messages[Math.min(...idx)];
  msgElimina(chat, idx).conferma();
  return vecchia?.role === "user" ? vecchia : null;
}
// ---------------------------------------------------------------- gli avvisi che passano (Mac e telefono)
// Quattro specie, che si riconoscono a colpo d'occhio: una notizia (passa da sola) · un lavoro in corso (gira, e resta finché
// non arriva il suo esito, che prende il suo posto) · una scelta che tocca a te (bordo d'accento e un bottone) · un errore (rosso,
// resta di più e si chiude col dito). Quello che deve restare finché non è risolto non sta qui: sta nelle righe fisse delle pagine.
// cosa: il nome di quello di cui si parla: un avviso con lo stesso nome prende il posto di prima, invece di mettersi in fila.
// Lo stesso testo due volte è un avviso solo, col numero. Mai più di due insieme, e mai sopra testata, comandi o titolo di un foglio.
const AVVISI_VIVI = [];
let avvisiGuarda = null;
function toast(msg, bad, { cosa, lavoro, scelta, icona, dura } = {}) {
  const box = document.getElementById("toasts"); if (!box) return;
  const specie = bad ? "bad" : lavoro ? "lavoro" : scelta ? "scelta" : "";
  let v = cosa ? AVVISI_VIVI.find((x) => x.cosa === cosa) : scelta ? null : AVVISI_VIVI.find((x) => x.msg === msg && x.specie === specie && !x.cosa);
  const n = v && !cosa ? v.n + 1 : 1;
  if (!v) {
    v = { el: document.createElement("div") }; AVVISI_VIVI.push(v); box.appendChild(v.el);
    const troppi = AVVISI_VIVI.filter((x) => !x.lavoro && !x.scelta);         // un «Annulla» o un lavoro in corso non si tolgono per fare posto
    if (AVVISI_VIVI.length > 2 && troppi.length > 1) avvisoVia(troppi.find((x) => x !== v && x.specie !== "bad") || troppi[0]);
  }
  clearTimeout(v.orologio); Object.assign(v, { msg, cosa, specie, lavoro, scelta, n });
  v.el.className = "toast " + specie;
  if (bad) v.el.setAttribute("role", "alert"); else v.el.removeAttribute("role");
  v.el.innerHTML = (lavoro ? '<i class="gira"></i>' : svg(icona || (bad ? "x" : scelta ? "right" : "ok"))) + `<span>${esc(msg)}</span>` + (n > 1 ? `<em aria-label="${n} volte">×${n}</em>` : "")
    + (scelta ? `<button>${esc(scelta.nome)}</button>` : "");
  if (scelta) v.el.querySelector("button").onclick = () => { avvisoVia(v); scelta.fai(); };
  v.el.onclick = bad ? () => avvisoVia(v) : null;
  v.orologio = setTimeout(() => avvisoVia(v), dura || (lavoro ? 180e3 : bad || scelta ? 8000 : 2800));      // un lavoro senza esito non gira per sempre
  avvisiPosto();
  avvisiGuarda ||= setInterval(() => { if (AVVISI_VIVI.length) return avvisiPosto(); clearInterval(avvisiGuarda); avvisiGuarda = null; }, 250);
}
function avvisoVia(v) {
  const i = AVVISI_VIVI.indexOf(v); if (i < 0) return;
  AVVISI_VIVI.splice(i, 1); clearTimeout(v.orologio); v.el.classList.add("via"); setTimeout(() => v.el.remove(), 300);
}
// Dove stanno: sopra i comandi in fondo alla pagina; con un foglio o una finestra aperti, nella striscia scura fuori dal foglio.
function avvisiPosto() {
  const box = document.getElementById("toasts"), alto = window.innerHeight; if (!box) return;
  const si = (e) => { const r = e.getBoundingClientRect(); return r.height > 4 && r.top < alto - 4 && getComputedStyle(e).visibility !== "hidden" && getComputedStyle(e).display !== "none" ? r : null; };
  const foglio = [...document.querySelectorAll("#sheet.open:not(.full), .modal-bg.open .modal, .confirm-layer .confirm")].map(si).filter(Boolean).pop();
  let giu = 20, su = null;
  if (foglio) {                                           // nella striscia libera più alta, sopra o sotto
    const h = (box.lastElementChild?.offsetHeight || 42) + 2, sopra = foglio.top, sotto = alto - foglio.bottom;
    if (sopra >= h && sopra >= sotto) giu = alto - sopra + Math.min(8, (sopra - h) / 2); else if (sotto >= h) su = foglio.bottom + Math.min(8, (sotto - h) / 2);
  }
  else for (const r of [...document.querySelectorAll("#composer, #minoBtn")].map(si)) if (r && r.top > alto * .4) giu = Math.max(giu, alto - r.top + 10);
  box.classList.toggle("stretto", !!foglio);
  box.style.bottom = su == null ? giu + "px" : "auto"; box.style.top = su == null ? "auto" : su + "px";
}
// un avviso con «Annulla» (5 s): lo usano Mac e telefono per i messaggi eliminati
const avvisoAnnulla = (testo, annulla) => toast(testo, false, { icona: "trash", dura: annulla ? 5000 : 2600, scelta: annulla && { nome: "Annulla", fai: annulla } });

// ================================================================ piccole cose uguali ovunque
const regOggi = () => new Date(Date.now() - new Date().getTimezoneOffset() * 6e4).toISOString().slice(0, 10);

// Una riga che si sposta di lato: a destra conferma, a sinistra annulla; un tocco (o un clic) senza trascinare apre.
// Col dito e col mouse si trascina, sul trackpad si scorre con due dita. Col dito le soglie sono un po' più larghe.
function scorrevole(el, carta, { destra, sinistra, tocco }) {
  let x0 = null, y0 = 0, dx = 0, attivo = false, dito = false, ruota = 0, ruotaT = 0, uscita = false;
  const soglia = () => dito ? Math.min(120, el.offsetWidth * 0.3) : Math.min(140, el.offsetWidth * 0.25);
  const mostra = () => {
    carta.style.transform = `translateX(${dx}px)`;
    el.classList.toggle("verso-si", dx > 0); el.classList.toggle("verso-no", dx < 0); el.classList.toggle("oltre", Math.abs(dx) > soglia());
  };
  const decidi = () => {
    carta.style.transition = "";
    if (Math.abs(dx) > soglia()) {
      const si = dx > 0; uscita = true; carta.style.transform = `translateX(${si ? "110%" : "-110%"})`; navigator.vibrate?.(10);
      setTimeout(() => { el.style.height = el.offsetHeight + "px"; requestAnimationFrame(() => { el.classList.add("via"); el.style.height = "0px"; }); setTimeout(() => { el.remove(); (si ? destra : sinistra)(); }, 220); }, 160);
    } else { dx = 0; carta.style.transform = ""; el.classList.remove("verso-si", "verso-no", "oltre"); }
  };
  carta.addEventListener("pointerdown", (e) => { if (uscita) return; x0 = e.clientX; y0 = e.clientY; dx = 0; attivo = false; dito = e.pointerType === "touch"; carta.style.transition = "none"; });
  carta.addEventListener("pointermove", (e) => {
    if (x0 === null) return;
    const ddx = e.clientX - x0, ddy = e.clientY - y0;
    if (!attivo) {
      if (Math.abs(ddx) > (dito ? 12 : 8) && Math.abs(ddx) > Math.abs(ddy) * 1.3) { attivo = true; try { carta.setPointerCapture(e.pointerId); } catch {} }
      else { if (Math.abs(ddy) > 12) x0 = null; return; }
    }
    dx = ddx; mostra();
  });
  const fine = (e) => {
    if (x0 === null) return;
    x0 = null;
    if (!attivo) { carta.style.transition = ""; if (e.type === "pointerup") tocco?.(); return; }
    decidi();
  };
  carta.addEventListener("pointerup", fine); carta.addEventListener("pointercancel", fine);
  el.addEventListener("wheel", (e) => {              // due dita sul trackpad
    if (uscita || Math.abs(e.deltaX) <= Math.abs(e.deltaY)) return;
    e.preventDefault(); dito = false; carta.style.transition = "none";
    ruota -= e.deltaX; dx = Math.max(-el.offsetWidth, Math.min(el.offsetWidth, ruota)); mostra();
    clearTimeout(ruotaT); ruotaT = setTimeout(() => { ruota = 0; decidi(); }, 160);
  }, { passive: false });
}

// ================================================================ Da ricordare: scadenze e cose aperte lette dalle note
// Uguale sul Mac e sul telefono: i conti, l'elenco, il numerino sulla campanella e i pallini stanno qui. Niente notifiche:
// un foglio alla prima apertura del giorno, e la campanella per rivederli. «Fatto» lo scrive nella nota. Fatto o no, un
// avviso chiuso non torna: lo ricorda il Mac, per tutti i dispositivi.
// Ogni app dice solo com'è fatta lei, in Avvisi.casa:
//   chiama(metodo, percorso, corpo)   la strada verso il server
//   leggi(k) · scrivi(k, v)           la memoria del dispositivo; k è "nascosti" (un oggetto) o "giorno" (una data)
//   qui()                             il workspace aperto {id, nome, colore}; null in home e nella chat libera
//   schede                            selettore degli elementi con data-ws che prendono il pallino arancio
//   numerino()                        l'elemento del numero sulla campanella (o null se adesso non c'è)
//   soloQui()                         true se la campanella che si vede adesso parla del workspace aperto
//   dataLunga                         true: «martedì 15 dicembre»; false: «mar 15 dic»
//   libero()                          true se il foglio può aprirsi da solo
//   mostra(tutti)                     apre il foglio: la cornice è dell'app, il contenuto è Avvisi.corpo()
//   chiudi() · apri(ws)               chiude il foglio · apre la nota di un workspace
//   fatto(v)                          scrive «Fatto: …» nella nota, per la strada dell'app
const Avvisi = {
  dati: null, casa: null,
  // Quello che chiudi qui lo deve sapere il Mac. Finché il Mac continua a mandare un avviso che qui risulta chiuso, glielo
  // ridico: copre anche quelli chiusi senza rete, o prima di questa versione.
  detti: new Set(),
  nascosti() { return this.casa.leggi("nascosti") || {}; },
  dillo(esiti = {}) {
    const via = this.nascosti(), voci = (this.dati?.voci || []).filter((v) => via[v.id] && !this.detti.has(v.id));
    if (!voci.length) return;
    voci.forEach((v) => this.detti.add(v.id));
    this.casa.chiama("POST", "avvisi/chiudi", { voci: voci.map((v) => ({ id: v.id, ws: v.ws, testo: v.testo, data: v.data, registro: v.registro, esito: esiti[v.id] || "no" })) })
      .catch(() => voci.forEach((v) => this.detti.delete(v.id)));
  },
  scelti() {
    const a = this.dati; if (!a) return { ritardo: [], oggi: [], prossimi: [], nuove: [], aperte: [], n: 0 };
    const via = this.nascosti(), g = (d, n) => { const x = new Date(d + "T12:00"); x.setDate(x.getDate() + n); return x.toISOString().slice(0, 10); };
    const voci = a.voci.filter((v) => !via[v.id]);
    const conData = voci.filter((v) => v.data).sort((x, y) => x.data.localeCompare(y.data));
    const r = {
      ritardo: conData.filter((v) => v.data < a.oggi && v.data >= g(a.oggi, -10)),
      oggi: conData.filter((v) => v.data === a.oggi),
      prossimi: conData.filter((v) => v.data > a.oggi && v.data <= g(a.oggi, 7)),
    };
    // senza scadenza: quelle segnate negli ultimi 7 giorni si fanno vedere da sole, le altre restano in fondo.
    // Una cosa da fare con una data passata da più di 10 giorni non sparisce: torna tra quelle aperte.
    const libere = voci.filter((v) => !v.data || (v.data < g(a.oggi, -10) && v.tipo !== "scadenza")), fresca = (v) => (v.vista || 0) > Date.now() / 1000 - 7 * 86400;
    r.nuove = libere.filter(fresca); r.aperte = libere.filter((v) => !fresca(v));
    r.n = r.ritardo.length + r.oggi.length + r.prossimi.length + r.nuove.length;
    return r;
  },
  dipingi() {
    const c = this.casa, s = this.scelti();
    // sulle schede dei workspace un pallino arancio, col numero, se lì qualcosa è in ritardo o scade oggi
    document.querySelectorAll(c.schede).forEach((el) => {
      const id = el.dataset.ws, rit = s.ritardo.filter((v) => v.ws === id).length, og = s.oggi.filter((v) => v.ws === id).length;
      let p = el.querySelector(".pallino");
      if (!rit && !og) return p?.remove();
      if (!p) { p = document.createElement("i"); p.className = "pallino"; el.appendChild(p); }
      p.textContent = rit + og;
      p.title = [rit ? `${rit} in ritardo` : "", og ? `${og} per oggi` : ""].filter(Boolean).join(", ");
    });
    // la campanella: se parla del workspace aperto conta solo le sue cose, arancio se una è in ritardo o scade oggi;
    // se lì non c'è niente ma altrove sì, resta un puntino grigio senza numero
    const el = c.numerino(); if (!el) return;
    const qui = c.soloQui() ? c.qui() : null, f = qui ? (v) => v.ws === qui.id : () => true;
    const caldo = s.ritardo.some(f) || s.oggi.some(f), n = s.ritardo.filter(f).length + s.oggi.filter(f).length + s.prossimi.filter(f).length + s.nuove.filter(f).length;
    el.textContent = n || ""; el.className = n ? (caldo ? "caldo" : "") : qui && s.n ? "punto" : "vuoto";
    el.parentElement.title = qui ? (n ? `Da ricordare: ${n} in «${qui.nome}»${s.n > n ? `, ${s.n - n} negli altri` : ""}` : s.n ? `Niente qui, ${s.n} negli altri workspace` : "Da ricordare") : "Da ricordare: scadenze e cose aperte lette dalle note";
  },
  async carica(apri = true) {
    const c = this.casa;
    try { this.dati = await c.chiama("GET", "avvisi"); } catch { return; }
    this.dillo(); this.dipingi();
    if (apri && this.scelti().n && c.leggi("giorno") !== this.dati.oggi && c.libero()) { c.scrivi("giorno", this.dati.oggi); c.mostra(false); }
  },
  // L'elenco. Aperto da dentro un workspace: prima le sue cose (senza ripeterne il nome), poi quelle degli altri, un po' più
  // in piccolo. tutti: anche le cose aperte senza data. → HTML, "" se non c'è niente
  corpo(tutti) {
    const c = this.casa, s = this.scelti(), qui = c.qui();
    const quando = (d) => new Date(d + "T12:00").toLocaleDateString("it-IT", c.dataLunga ? { weekday: "long", day: "numeric", month: "long" } : { weekday: "short", day: "numeric", month: "short" });
    const riga = (v) => `<div class="av" data-id="${esc(v.id)}"><div class="av-sotto"><span class="si">${svg("ok")}Fatto</span><span class="no">Non mi serve${svg("x")}</span></div>
      <div class="av-t" title="A destra: fatto · a sinistra: non mi serve · un tocco: apri la nota"><i style="--c:${esc(v.colore || "#999")}"></i><span><b>${esc(v.testo)}</b><small>${[v.ws === qui?.id ? "" : esc(v.nome), v.data ? quando(v.data) : ""].filter(Boolean).join(" · ")}</small></span></div></div>`;
    const gruppo = (tit, voci, cls = "") => voci.length ? `<div class="lab ${cls}">${tit}</div>${voci.map(riga).join("")}` : "";
    const gruppi = (f) => gruppo("In ritardo", s.ritardo.filter(f), "rosso") + gruppo("Oggi", s.oggi.filter(f), "oro") + gruppo("Nei prossimi 7 giorni", s.prossimi.filter(f))
      + gruppo("Da fare, segnate da poco", s.nuove.filter(f)) + (tutti ? gruppo("Ancora aperte, senza data", s.aperte.filter(f)) : "");
    const tutto = gruppi(() => true);
    if (!qui || !tutto) return tutto;
    const mie = gruppi((v) => v.ws === qui.id), altre = gruppi((v) => v.ws !== qui.id);
    return `<div class="av-qui" style="--c:${esc(qui.colore || "var(--ws)")}"><div class="av-tit"><i></i>Qui, in «${esc(qui.nome)}»</div>${mie || `<p class="av-niente">Niente da ricordare in questo workspace.</p>`}</div>`
      + (altre ? `<div class="av-altri"><div class="av-tit">Negli altri workspace</div>${altre}</div>` : "");
  },
  // Dà vita alle righe dell'elenco dentro «radice»
  lega(radice) {
    const c = this.casa;
    radice.querySelectorAll(".av").forEach((el) => {
      const v = this.dati.voci.find((x) => x.id === el.dataset.id);
      const nascondi = (esito) => { const n = this.nascosti(); n[v.id] = Date.now(); c.scrivi("nascosti", n); this.dillo({ [v.id]: esito }); this.dipingi(); };
      scorrevole(el, el.querySelector(".av-t"), {
        tocco: () => { c.chiudi(); c.apri(v.ws); },
        sinistra: () => nascondi("no"),
        destra: () => {
          nascondi("fatto");
          if (v.registro) {                              // viene da un registro: «fatto» è una riga lì, non un appunto nella nota
            c.chiama("POST", `workspace/${v.ws}/registro/voce`, { ...v.registro, data: regOggi() })
              .then(() => { toast(`Segnato nel registro di «${v.nome}»`); this.carica(false); }, (e) => toast(e.message, true));
          } else c.fatto(v);
        },
      });
    });
  },
};

// ================================================================ Mino a voce: parlarci, a mani libere
// Sulla falsariga di IRIS: al centro c'è un nucleo (la costellazione di Mino) che cambia con quello che succede. Riposa e
// respira; quando ti ascolta manda onde; quando pensa una luce corre lungo le linee, da un nodo all'altro; quando parla il
// nodo acceso pulsa con la voce. Si va a mani libere: parli, lui risponde a voce, e il microfono si riapre da solo.
// Regola presa da IRIS: UN GIRO ALLA VOLTA. Ogni volta che parte qualcosa di nuovo (ascolto, risposta, chiusura) il giro
// di prima viene fermato, e non può più né parlare né scrivere sullo schermo (ogni suo passo controlla MV.giro).
// Vale per il Mac, per il telefono e per il PC: cambia solo chi può capire le parole, e le voci in più dell'app Android.
const MV_NAT = typeof NATIVO !== "undefined" ? NATIVO : { voci: Promise.resolve([]) };      // l'app Android (nativo.js); sul Mac non c'è
// Chi capisce le parole, a seconda di dove gira l'app. Le strade sono sempre due: il dispositivo («chrome») o il Mac («casa»).
// → [scritta se ascolta il dispositivo, scritta se ascolta il Mac, avviso passando al dispositivo, avviso passando al Mac]
const mvOrecchi = () => MV_NAT.app
  ? ["Le parole le capisce il telefono, senza rete · <u>usa il Mac</u>", "Le parole le capisce il Mac, in casa · <u>usa il telefono</u>",
     "Il telefono: le parole compaiono mentre parli, e non escono dal telefono", "Il Mac: il microfono si apre una volta sola per frase, le parole arrivano alla fine"]
  : window.MYMIND_MAC?.ascolto
  ? ["Le parole le capisce Apple, sul Mac senza rete · <u>usa Whisper</u>", "Le parole le capisce Whisper, sul Mac · <u>usa Apple</u>",
     "Apple, sul Mac: le parole compaiono mentre parli, e non escono dal Mac", "Whisper, sul Mac: le parole arrivano alla fine della frase"]
  : ["Le parole le capisce Google (Chrome) · <u>usa il Mac</u>", "Le parole le capisce il Mac, in casa · <u>usa Chrome</u>",
     "Chrome: le parole compaiono mentre parli, ma il microfono può riaprirsi a ogni pausa", "Il Mac: il microfono si apre una volta sola per frase, le parole arrivano alla fine"];
const MV_VELOCITA = [1, 1.08, 1.15, 1.22, 1.3, 1.45];
// Le voci stanno tutte sul Mac. Charon e Orus sono di Google (Chirp 3 HD, come IRIS): italiane vere, il Mac manda a Google
// solo le frasi di Mino, con un tetto mensile in comune con IRIS (server.py, voce_google). Nicola e Sara (Kokoro) hanno il
// timbro più naturale ma la cadenza non è da madrelingua; Paola (Piper) ha la cadenza italiana e un timbro più meccanico.
const MV_VOCI = [
  { id: "charon", nome: "Charon", google: true, come: "voce di Google, la stessa di IRIS: italiana vera, uomo", prova: "Ecco, questa è la voce di Charon, la stessa di IRIS. Dimmi tu se ti torna." },
  { id: "orus", nome: "Orus", google: true, come: "voce di Google: italiana vera, uomo, più giovane", prova: "Ecco, questa è la voce di Orus. Dimmi tu se ti torna." },
  { id: "nicola", nome: "Nicola", come: "timbro naturale, cadenza un po' straniera", prova: "Ecco, questa è la voce di Nicola. Dimmi tu se ti torna." },
  { id: "sara", nome: "Sara", come: "timbro naturale, cadenza un po' straniera", prova: "Ecco, questa è la voce di Sara. Dimmi tu se ti torna." },
  { id: "paola", nome: "Paola", come: "cadenza italiana, timbro più meccanico", prova: "Ecco, questa è la voce di Paola. Dimmi tu se ti torna." },
];
// Nell'app Android, dopo le voci del Mac vengono quelle del telefono: solo italiane, solo senza rete (nativo.js). Hanno
// nomi tecnici («it-it-x-itd-local»): quelle scelte hanno un nome vero (VOCI_TELEFONO) e sono le sole che compaiono; se il
// telefono non ne ha nessuna, compaiono tutte come Telefono 1, 2, 3… Tenendo premuto il nome della voce si aprono le
// impostazioni di Android per scaricarne altre.
const VOCI_TELEFONO = { "it-it-x-itc-local": "Marco", "it-it-x-itd-local": "Luca" };     // scelte sul Redmi il 29/11/2026
MV_NAT.voci.then((voci) => {
  const ci = voci.filter((v) => v.installata), scelte = ci.filter((v) => VOCI_TELEFONO[v.nome]);
  (scelte.length ? scelte : ci).forEach((v, i) => MV_VOCI.push({ id: "tel:" + v.nome, qui: v.nome, nome: VOCI_TELEFONO[v.nome] || "Telefono " + (i + 1),
    come: "voce del telefono, senza rete. Tieni premuto per scaricarne altre",
    prova: `Ecco, sono ${VOCI_TELEFONO[v.nome] || "una voce del telefono"}: lavoro senza rete. Dimmi tu se ti piaccio.` }));
  mvEl("mvVoce") && (mvEl("mvVoce").textContent = (MV_VOCI.find((v) => v.id === MV.voce) || MV_VOCI[0]).nome);
});
const MV = { vel: +localStorage.getItem("mino.velocita") || 1.15, giro: 0, stato: "spento", energia: 0, liscia: 0, rot: 0, onde: [], frasi: [], suona: false, finito: true, audio: null, sr: null, kokoro: null, orecchio: null, modo: localStorage.getItem("mino.orecchio") || (MV_NAT.app ? "chrome" : "casa"), mic: null, voce: localStorage.getItem("mino.voce") || "nicola", breve: "" };
const MV_SILENZIO = "data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=";
const mvAperto = () => !!document.getElementById("minoParla")?.classList.contains("open");
const mvEl = (id) => document.getElementById(id);
function minoVoceApri(ascolta, testo, aVoce) {          // ascolta: parte già col microfono aperto · testo: una frase da mandare (aVoce: detta, risponde a voce)
  let el = mvEl("minoParla");
  if (!el) {
    el = document.createElement("div"); el.id = "minoParla";
    el.innerHTML = `<header><span class="mino-av">${LOGO}</span><span class="mino-chi"><b>Mino</b><small id="mvDove"></small></span>
        <button class="mino-ib mino-voce" id="mvConv" title="Tutta la conversazione, con quello che ho scritto e gli «Annulla»">${svg("chat")}<span>Conversazione</span></button>
        <button class="mino-ib mino-vel" id="mvVoce" title="Con che voce parlo: tocca per cambiare"></button>
        <button class="mino-ib mino-vel" id="mvVel" title="Quanto parlo svelto: tocca per cambiare"></button>
        <button class="mino-ib" id="mvX" title="Chiudi">${svg("x")}</button></header>
      <div id="mvScena"><button id="mvNucleo" aria-label="Tocca per parlare, o per interrompermi"><canvas></canvas></button>
        <b id="mvEtichetta"></b>
        <p id="mvTu"></p><div id="mvLui" class="md"></div><div id="mvCarte"></div><div class="mino-prop" id="mvProp"></div></div>
      <small id="mvNota"></small><button id="mvOrecchio" hidden></button>
      <form id="mvForm"><textarea id="mvIn" rows="1" placeholder="…oppure scrivimi" enterkeyhint="send"></textarea><button class="mino-ib manda" title="Manda">${svg("up")}</button></form>`;
    document.body.appendChild(el);
    el.querySelector("#mvX").onclick = () => (MINO_CASA.voceChiudi || minoVoceChiudi)();
    el.querySelector("#mvConv").onclick = () => MINO_CASA.aConversazione();
    el.querySelector("#mvNucleo").onclick = mvTocco;
    const vel = el.querySelector("#mvVel"), scrivi = () => { vel.textContent = String(MV.vel).replace(".", ",") + "×"; };
    vel.onclick = () => { MV.vel = MV_VELOCITA[(MV_VELOCITA.indexOf(MV.vel) + 1) % MV_VELOCITA.length] || 1.15; localStorage.setItem("mino.velocita", MV.vel); scrivi(); toast(MV.vel <= 1 ? "Parlo con calma" : MV.vel >= 1.45 ? "Parlo molto svelto" : "Velocità " + String(MV.vel).replace(".", ",") + "×"); };
    scrivi();
    const voce = el.querySelector("#mvVoce"), nomeVoce = () => { voce.textContent = (MV_VOCI.find((v) => v.id === MV.voce) || MV_VOCI[0]).nome; };
    voce.onclick = () => {                                 // cambia voce e si fa sentire subito, senza riaprire il microfono
      const ci = MV_VOCI.filter((x) => x.id === MV.voce || !x.google || MV.google);           // le voci di Google solo se ci sono (chiave, tetto)
      const v = ci[(ci.findIndex((x) => x.id === MV.voce) + 1) % ci.length]; MV.voce = v.id; localStorage.setItem("mino.voce", v.id); nomeVoce(); toast(v.nome + ": " + v.come);
      if (MV.kokoro === false && !v.qui && !v.google) return;
      mvFerma(); const g = MV.giro; MV.zitto = true; MV.finito = true; mvFrase(v.prova, g);
    };
    voce.oncontextmenu = (e) => {                          // tenendo premuto: le impostazioni di Android, per scaricare altre voci
      if (!MV_NAT.Voce) return; e.preventDefault(); MV_NAT.vociImpostazioni()?.catch(() => toast("Non riesco ad aprire le impostazioni della voce"));
    };
    nomeVoce();
    el.querySelector("#mvOrecchio").onclick = () => {
      MV.modo = MV.modo === "chrome" ? "casa" : "chrome"; localStorage.setItem("mino.orecchio", MV.modo); mvOrecchio();
      toast(mvOrecchi()[MV.modo === "chrome" ? 2 : 3]);
    };
    const inp = el.querySelector("#mvIn"), manda = () => { const t = inp.value.trim(); if (!t) return; inp.value = ""; inp.style.height = ""; inp.blur(); mvManda(t, false); };
    el.querySelector("#mvForm").onsubmit = (e) => { e.preventDefault(); manda(); };
    inp.onkeydown = (e) => { e.stopPropagation(); if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); manda(); } if (e.key === "Escape") (MINO_CASA.voceChiudi || minoVoceChiudi)(); };
    inp.oninput = () => { inp.style.height = ""; inp.style.height = Math.min(inp.scrollHeight, 120) + "px"; };
  }
  const gia = el.classList.contains("open");
  if (!gia) {
    if (minoAperto()) minoChiudi();
    el.classList.add("open", "appena"); setTimeout(() => el.classList.remove("appena"), 700); document.activeElement?.blur?.();
    document.body.classList.add("mino-aperto"); MINO_CASA.voceAperta?.();
    for (const id of ["mvTu", "mvLui", "mvCarte", "mvProp"]) mvEl(id).innerHTML = "";
    const dove = MINO_CASA.dove(); mvEl("mvDove").textContent = dove?.nome ? "sei in " + dove.nome : "su tutto il second brain";
    mvEl("mvNota").textContent = (window.SpeechRecognition || window.webkitSpeechRecognition || navigator.mediaDevices?.getUserMedia) ? "Tocca il nucleo per parlare, o per interrompermi." : "Su questo dispositivo non posso ascoltarti: scrivimi qui sotto.";
    // l'audio va sbloccato dentro il tocco che ha aperto la schermata, altrimenti il telefono non lo lascia suonare dopo
    MV.audio = MV.audio || new Audio();
    try { MV.audio.src = MV_SILENZIO; MV.audio.play().catch(() => {}); } catch {}
    try {
      MV.ctx = MV.ctx || new AudioContext(); MV.ctx.resume();
      if (!MV.an) { const fonte = MV.ctx.createMediaElementSource(MV.audio); MV.an = MV.ctx.createAnalyser(); MV.an.fftSize = 256; fonte.connect(MV.an); MV.an.connect(MV.ctx.destination); MV.onda = new Uint8Array(MV.an.fftSize); }
    } catch {}
    // cosa sa fare il Mac: la voce IA e l'ascolto in casa (e intanto li accende)
    if (!MV.capacita) MV.capacita = MINO_CASA.api("GET", "mino/voce").then((r) => { MV.kokoro = !!r.disponibile; MV.orecchio = !!r.ascolto; MV.google = !!r.google; mvOrecchio(); }).catch(() => { MV.kokoro = false; MV.orecchio = false; MV.capacita = null; });
    const cs = getComputedStyle(el); MV.acc = cs.getPropertyValue("--m-acc").trim() || "#f5c518"; MV.ink = cs.getPropertyValue("--muted").trim() || "#a9a59b";
    mvStato("riposo", ""); mvOrecchio();
    requestAnimationFrame(mvDisegna);
  }
  if (testo) return mvManda(testo, !!aVoce);
  if (ascolta) return mvAscolta();
  if (!gia) mvBenvenuto();
}
// —— L'ascolto ——  Chi capisce le parole (MV.modo, si cambia sotto il nucleo):
// · «casa»: il microfono lo tiene la pagina e trascrive Whisper sul Mac (mvAscoltaCasa, in comune.js);
// · «chrome»: il riconoscimento vocale che la pagina trova (mvAscoltaChrome). Nell'app Android è quello del telefono,
//   senza rete (nativo.js); nell'app del Mac quello di Apple sul Mac (mac/main.swift); in Chrome, Google.
// Le app partono da «chrome», il browser da «casa». Se la strada scelta manca, si prende l'altra.
// la voce arriva in Ogg/Opus (leggera); il motore di Safari (l'app del Mac) non lo suona: allora WAV
const MV_FORMATO = (() => { try { return new Audio().canPlayType('audio/ogg; codecs="opus"') ? "" : "wav"; } catch { return ""; } })();
const MV_FINE_FRASE = 2200;                               // silenzio che vuol dire «ho finito»
const MV_ATTESA = 9000;                                   // quanto aspetta che cominci a parlare (meno, se il microfono si è riaperto da solo)
const MV_ANTICIPO = 900;                                  // dopo questa pausa la frase parte già verso il Mac
const MV_MASSIMO = 90e3;                                  // una frase non dura più di così
const mvPuoCasa = () => !!(MV.orecchio && MV.ctx && window.MediaRecorder && navigator.mediaDevices?.getUserMedia);
function mvOrecchio() {                                   // chi capisce le parole: si vede e si cambia, se le strade sono due
  const b = mvEl("mvOrecchio"); if (!b) return;
  const chrome = !!(window.SpeechRecognition || window.webkitSpeechRecognition), casa = mvPuoCasa();
  b.hidden = !(chrome && casa);
  b.innerHTML = mvOrecchi()[MV.modo === "chrome" ? 0 : 1];
}
async function mvAscolta(daSolo) {
  mvFerma(); const g = MV.giro;
  mvStato("ascolta", "Apro il microfono…"); mvEl("mvTu").textContent = ""; mvEl("mvProp").innerHTML = "";
  mvEl("minoParla")?.setAttribute("data-pronto", "0");
  // se ascolta il dispositivo (telefono, Mac, Chrome) il Mac non serve: si parte subito. Solo per l'ascolto in casa si aspetta
  // di sapere se il Mac ce l'ha (al massimo 1,5 s): prima si aspettava sempre, e tenendo premuto Mino restava su «Apro il microfono…»
  if (MV_NAT.app && MV_NAT.orecchio == null) await Promise.race([MV_NAT.pronto, new Promise((r) => setTimeout(r, 1500))]);     // sul telefono, svelto
  if (g !== MV.giro) return;
  const qui = () => MV.modo === "chrome" && (window.SpeechRecognition || window.webkitSpeechRecognition);
  if (!qui() && MV.orecchio == null && MV.capacita) await Promise.race([MV.capacita, new Promise((r) => setTimeout(r, 1500))]);
  if (g !== MV.giro) return;
  if ((MV.modo !== "chrome" || !(window.SpeechRecognition || window.webkitSpeechRecognition)) && mvPuoCasa()) return mvAscoltaCasa(daSolo, g);
  mvAscoltaChrome(daSolo);
}
const mvPulito = (t) => t.replace(/\[f:[^\]]*\]/g, "").replace(/[*_`#>|]/g, "").replace(/\s+/g, " ").trim();
