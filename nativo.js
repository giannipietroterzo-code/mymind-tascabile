// MyMind tascabile dentro l'app Android (Capacitor, cartella android-app/ di MyMind). Nel browser non fa niente.
// Va caricato PRIMA di app.js: sostituisce il riconoscimento vocale del browser col riconoscitore che lavora SUL
// TELEFONO, senza rete (plugin AscoltoTelefono), e aggiunge quello che una pagina web da sola non ha:
// - l'abbinamento dal QR: la pagina aperta in Chrome passa la chiave all'app con mymind://abbina?mm=…
// - «Condividi → MyMind» (plugin Condivisi): testo e foto finiscono dove li mette il service worker sul web
// - gli aggiornamenti: un APK nuovo su GitHub Releases a ogni versione pubblicata.
"use strict";
const NATIVO = (() => {
  const C = window.Capacitor, app = !!C?.isNativePlatform?.();
  const P = (n) => (app ? C.Plugins?.[n] || C.registerPlugin?.(n) : null);
  const SITO = "https://giannipietroterzo-code.github.io/mymind-tascabile/";
  const N = {
    app, Telefono: P("AscoltoTelefono"), Condivisi: P("Condivisi"), App: P("App"), Scanner: P("ScannerQR"), Voce: P("VoceTelefono"),
    sito: SITO,
    apk: "https://github.com/giannipietroterzo-code/mymind-tascabile/releases/latest/download/MyMind.apk",
    pacchetto: "casa.mymind.tascabile",
    orecchio: null,            // null = ancora da capire · true = il telefono ascolta da sé · false = no (manca il pacchetto, Android vecchio)
    voci: Promise.resolve([]), // le voci italiane del telefono che lavorano senza rete: [{ nome, paese, qualita, installata }]
  };
  if (!app) return N;
  document.documentElement.classList.add("nativo");

  // —— ascolto: SpeechRecognition sopra il riconoscitore on-device di Android ——
  // Una sessione = una frase. Da Android 13 a segmenti: il microfono resta aperto, alle pause Android consegna un pezzo e a
  // chiudere è Mino (silenzio vero, MV_FINE_FRASE). Prima, o dove il riconoscitore non lo sa fare, Android si ferma da solo
  // alla pausa e Mino riapre se ti eri fermato a metà. Le parole arrivano man mano (partialResults, sempre tutto il testo).
  const T = N.Telefono;
  class AscoltoTelefono {
    constructor() { this.lang = "it-IT"; this.interimResults = true; this.continuous = false; this.maxAlternatives = 1; this._subs = []; this._testo = ""; this._fatto = false; this._sentito = false; }
    async start() {
      try {
        const p = await T.checkPermissions().catch(() => ({ microfono: "prompt" }));
        if (p.microfono !== "granted" && (await T.requestPermissions()).microfono !== "granted") return this._errore("not-allowed");
        if (this._fatto) return;
        this._subs.push(await T.addListener("partialResults", (d) => {
          const t = (d.matches?.[0] || "").trim();
          if (!t || this._fatto) return;
          if (!this._sentito) { this._sentito = true; this.onspeechstart?.({}); }
          this._testo = t; this._manda(false);
        }));
        this._subs.push(await T.addListener("listeningState", (d) => {
          if (d.status === "started") this.onaudiostart?.({});
          else if (d.status === "stopped") setTimeout(() => this._fine(), 250);      // l'ultimo pezzo arriva un attimo dopo
        }));
        T.start({ language: this.lang, continuo: true })                         // a segmenti dove c'è (Android 13+): un'apertura sola per frase
          .then((r) => { if (r?.matches?.[0]) { this._testo = r.matches[0]; } this._fine(); })
          .catch((e) => {
            const m = String(e?.message || e);
            if (/match|timeout|busy|client/i.test(m)) this._fine();                    // silenzio o niente di capito: fine normale
            else this._errore(/permission/i.test(m) ? "not-allowed" : /lingua/i.test(m) ? "language-not-supported" : "audio-capture");
          });
      } catch { this._errore("audio-capture"); }
    }
    _manda(finale) { const r = [{ transcript: this._testo, confidence: 1 }]; r.isFinal = finale; this.onresult?.({ results: [r], resultIndex: 0 }); }
    _pulisci() { this._subs.forEach((s) => s.remove?.()); this._subs = []; }
    _fine() { if (this._fatto) return; this._fatto = true; if (this._testo) this._manda(true); this._pulisci(); T.stop().catch(() => {}); this.onend?.({}); }
    _errore(codice) { if (this._fatto) return; this.onerror?.({ error: codice }); this._fine(); }
    stop() { T.stop().catch(() => {}); setTimeout(() => this._fine(), 700); }
    abort() { this._testo = ""; this._fine(); }
  }
  // l'ascolto del telefono si usa solo se c'è davvero (Android 12+, pacchetto italiano): mai quello in rete di Google
  delete window.SpeechRecognition; delete window.webkitSpeechRecognition;
  N.pronto = (async () => {
    if (!T) return (N.orecchio = false);
    const s = await T.stato({ language: "it-IT" }).catch(() => null);
    N.stato = s;
    const it = (xs) => (xs || []).some((l) => String(l).toLowerCase().startsWith("it"));
    N.orecchio = !!(s?.disponibile && (!s.installate || it(s.installate)));
    if (N.orecchio) window.SpeechRecognition = window.webkitSpeechRecognition = AscoltoTelefono;
    return N.orecchio;
  })();
  N.scaricaItaliano = () => T.scarica({ language: "it-IT" });
  // il QR dell'abbinamento, inquadrato dentro l'app (lettore di Google Play Services): restituisce il testo del codice
  N.inquadra = async () => (await N.Scanner.inquadra()).testo || "";

  // —— abbinamento: mymind://abbina?mm=…&n=… → la stessa pagina con #mm=… (la legge app.js) ——
  const link = (url) => {
    const m = /^mymind:\/\/abbina\/?\?(.+)$/.exec(url || "");
    if (!m || sessionStorage.getItem("mmt-link") === url) return;
    sessionStorage.setItem("mmt-link", url);
    history.replaceState(null, "", location.pathname + "#" + m[1]);
    location.reload();
  };
  N.App?.getLaunchUrl?.().then((r) => link(r?.url)).catch(() => {});
  N.App?.addListener?.("appUrlOpen", (e) => link(e?.url));

  // —— condivisi: dal plugin alla cache «mmt-condiviso», come fa il service worker sul web ——
  // Il plugin li tiene sul disco finché qui non si conferma, uno per uno. Si conferma solo una condivisione intera: ogni foto
  // letta senza errori, lunga quanto dice il plugin e riletta dalla cache. Se no di qua si toglie il pezzo e si riprova:
  // dopo poco, e ogni volta che l'app torna davanti. «messe»: quelle già salvate. Ognuna si
  // ricorda finché il plugin non dice che non c'è più: un elenco a metà, o una scheda che adesso non si legge, non bastano.
  const MESSE = "mmt-condivise-messe";
  const messe = () => { try { return JSON.parse(localStorage.getItem(MESSE)) || []; } catch { return []; } };
  const ricorda = (ids) => { try { localStorage.setItem(MESSE, JSON.stringify(ids)); } catch { /* senza posto: al massimo una torna una volta in più */ } };
  const metti = async (x) => {
    const c = await caches.open("mmt-condiviso"), qui = `condivisa-${x.id}/`, fatti = [];
    const scrivi = async (nome, corpo, tipo) => {
      const b = new Blob([corpo]); fatti.push(qui + nome);
      await c.put(qui + nome, new Response(b, { headers: { "Content-Type": tipo } }));
      if ((await (await c.match(qui + nome))?.blob())?.size !== b.size) throw new Error("non salvata intera");
    };
    try {
      let n = 0;
      for (const f of x.foto || []) {
        const r = await fetch(C.convertFileSrc(f.percorso)), b = r.ok && await r.blob();
        if (!b || !b.size || f.byte && b.size !== f.byte) throw new Error("foto non letta intera");
        await scrivi("foto-" + n++, b, f.tipo || b.type || "image/jpeg");
      }
      await scrivi("meta", JSON.stringify({ testo: x.testo || "", avvisi: x.avvisi || [], t: Date.now() }), "application/json");
    } catch (e) { for (const k of fatti) await c.delete(k).catch(() => {}); throw e; }
  };
  let presa = Promise.resolve(), riprova = null, giri = 0, detto = false;
  const prendi = () => (presa = presa.then(async () => {
    clearTimeout(riprova);
    const r = await N.Condivisi?.prendi().catch(() => null);
    const ci = r?.presenti || [], lette = (r?.condivisioni || []).map((x) => x.id);
    if (r?.completo && messe().some((id) => !ci.includes(id))) ricorda(messe().filter((id) => ci.includes(id)));
    let indietro = ci.some((id) => !lette.includes(id) && !messe().includes(id));      // c'è, ma adesso non si legge
    for (const x of r?.condivisioni || []) {
      if (!messe().includes(x.id)) {
        try { await metti(x); } catch { indietro = true; continue; }
        ricorda([...messe(), x.id]);
        dispatchEvent(new Event("mmt-condiviso"));
      }
      await N.Condivisi.pulisci({ id: x.id }).catch(() => {});
    }
    if (indietro && !detto) dispatchEvent(new Event("mmt-condiviso-indietro"));      // una volta, non a ogni ritorno sull'app
    detto = indietro;
    if (!indietro && r?.completo) { giri = 0; return; }      // senza elenco, o a metà, si riprova in silenzio: non si sa se c'è qualcosa
    if (++giri < 5) riprova = setTimeout(prendi, 2000 * giri);
  }).catch(() => {}));
  prendi();
  N.Condivisi?.addListener?.("arrivato", prendi);
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") { giri = 0; prendi(); } });
  N.Condivisi?.addListener?.("persa", () => dispatchEvent(new Event("mmt-condiviso-persa")));      // non c'era posto nemmeno sul disco
  return N;
})();
