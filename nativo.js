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
      N.occupato = true;                                                         // il microfono è suo: niente ascolto del nome
      try {
        await N.svegliaFerma?.();                                                // e quello del nome deve essere finito del tutto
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
    _fine() { if (this._fatto) return; this._fatto = true; N.occupato = false; if (this._testo) this._manda(true); this._pulisci(); T.stop().catch(() => {}); this.onend?.({}); }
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
  // «Ciky» con l'app aperta: lo stesso riconoscitore senza rete, a segmenti, in sessioni che si rinnovano finché serve.
  // Le parole vanno a sente(testo); a cercare il nome è comune.js. Non chiede mai il permesso: se il microfono non è
  // già concesso (lo chiede Ciky la prima volta che lo usi) non parte.
  let svAttiva = false, svSub = null, svCiclo = Promise.resolve();
  N.svegliaParti = async (sente) => {
    if (svAttiva || !N.orecchio || N.occupato) return;
    if ((await T.checkPermissions().catch(() => ({}))).microfono !== "granted") return;
    svAttiva = true;
    svSub = svSub || await T.addListener("partialResults", (d) => { if (svAttiva) N.svegliaSente?.(d.matches?.[0] || ""); });
    N.svegliaSente = sente;
    let fatto; svCiclo = new Promise((r) => (fatto = r));
    while (svAttiva) {
      const t0 = Date.now();
      try { await T.start({ language: "it-IT", continuo: true }); }
      catch (e) { if (/permission|lingua/i.test(String(e?.message || e))) { svAttiva = false; break; } }
      if (svAttiva) await new Promise((r) => setTimeout(r, Date.now() - t0 < 1500 ? 2000 : 300));   // mai un giro a vuoto troppo svelto
    }
    fatto();
  };
  // → finisce quando la sessione del nome è chiusa davvero (al massimo 1,5 s): chi vuole il microfono aspetta questo
  N.svegliaFerma = () => {
    if (svAttiva) { svAttiva = false; T.stop().catch(() => {}); }
    return Promise.race([svCiclo, new Promise((r) => setTimeout(r, 1500))]);
  };
  // —— voce: speechSynthesis sopra il motore di sintesi di Android, SOLO voci senza rete (plugin VoceTelefono) ——
  // Nella WebView speechSynthesis non c'è: senza questo, quando la voce del Mac manca Mino resta muto. Una voce che
  // chiede la rete il plugin non la elenca e non la usa mai; u.voice (dall'elenco qui sotto) sceglie quale.
  if (N.Voce) {
    N.voci = N.Voce.voci().then((r) => r.voci || []).catch(() => []);
    let elenco = [];
    N.voci.then((v) => { elenco = v.filter((x) => x.installata).map((x) => ({ name: x.nome, voiceURI: x.nome, lang: "it-" + (x.paese || "IT"), localService: true, default: false })); });
    // la WebView ha già un speechSynthesis (muto) in sola lettura: si rimpiazza con defineProperty, non con =
    const metti = (nome, valore) => Object.defineProperty(window, nome, { value: valore, configurable: true, writable: true });
    metti("SpeechSynthesisUtterance", class { constructor(t) { this.text = t || ""; this.lang = "it-IT"; this.rate = 1; this.voice = null; } });
    metti("speechSynthesis", {
      speak: (u) => N.Voce.parla({ testo: u.text, voce: u.voice?.name || "", velocita: u.rate || 1 })
        .then(() => u.onend?.({})).catch((e) => u.onerror?.({ error: String(e?.message || e) })),
      cancel: () => { N.Voce.ferma().catch(() => {}); },
      getVoices: () => elenco,
    });
  }
  N.vociImpostazioni = () => N.Voce?.impostazioni();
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
  const prendi = async () => {
    const r = await N.Condivisi?.prendi().catch(() => null);
    if (!r || (!r.testo && !r.foto?.length)) return;
    try {
      const c = await caches.open("mmt-condiviso");
      await c.put("testo", new Response(r.testo || ""));
      let n = 0;
      for (const f of r.foto || []) {
        const b = await fetch(C.convertFileSrc(f.percorso)).then((x) => x.blob()).catch(() => null);
        if (b?.size) await c.put("foto-" + n++, new Response(b, { headers: { "Content-Type": f.tipo || b.type || "image/jpeg" } }));
      }
    } catch {}
    N.Condivisi.pulisci().catch(() => {});
    dispatchEvent(new Event("mmt-condiviso"));
  };
  prendi();
  N.Condivisi?.addListener?.("arrivato", prendi);
  return N;
})();
