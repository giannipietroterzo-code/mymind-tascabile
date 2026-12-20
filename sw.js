// MyMind tascabile · tiene l'app sul telefono anche senza rete (i dati no: quelli arrivano solo dal Mac, cifrati).
// Prima la rete, poi la copia: un aggiornamento pubblicato si vede alla prima apertura con la rete.
const V = "mmt-1.88";
const FILE = ["./", "index.html", "comune.css", "stile.css", "icone.js", "tunnel.js", "nativo.js", "comune.js", "app.js", "manifest.webmanifest", "icone/icona.svg", "icone/icona-192.png", "icone/icona-512.png"];
self.addEventListener("install", (e) => { e.waitUntil(caches.open(V).then((c) => c.addAll(FILE)).then(() => self.skipWaiting())); });
self.addEventListener("activate", (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== V && k !== "mmt-condiviso" && k !== "mmt-busta" && k !== "mmt-bozze").map((k) => caches.delete(k)))).then(() => self.clients.claim())); });
// «Condividi → MyMind» da un'altra app: Android manda qui un POST. Lo fermo prima che esca in rete, metto testo e foto da
// parte (cache «mmt-condiviso») e apro l'app: li legge lei dopo il PIN, e li toglie quando sono salvati. Ogni condivisione
// sta per conto suo («condivisa-<id>/»): prima le foto, per ultima la scheda, che dice che è intera e se manca qualcosa.
const FOTO_MAX = 6;
async function condiviso(req) {
  let detto = "";
  try {
    const fd = await req.formData(), c = await caches.open("mmt-condiviso"), qui = `condivisa-${Date.now()}-${Math.random().toString(36).slice(2, 8)}/`;
    const testo = ["titolo", "testo", "url"].map((k) => (fd.get(k) || "").toString().trim()).filter(Boolean).filter((x, i, a) => a.indexOf(x) === i).join("\n");
    const file = fd.getAll("file").filter((f) => f && f.size !== undefined), buone = file.filter((f) => f.size), avvisi = [];
    let n = 0, fuori = 0;
    for (const f of buone.slice(0, FOTO_MAX)) try { await c.put(qui + "foto-" + n, new Response(f, { headers: { "Content-Type": f.type || "image/jpeg" } })); n++; } catch { fuori++; }
    if (buone.length > FOTO_MAX) avvisi.push(`Ne prendo ${FOTO_MAX} per volta: ${buone.length - FOTO_MAX === 1 ? "una foto è rimasta fuori" : `${buone.length - FOTO_MAX} foto sono rimaste fuori`}.`);
    if (file.length > buone.length) avvisi.push("Qualche foto è arrivata vuota.");
    if (fuori) avvisi.push(`${fuori} foto non ci stanno: il telefono è quasi pieno.`);
    if (n || testo || avvisi.length) await c.put(qui + "meta", new Response(JSON.stringify({ testo, avvisi, t: Date.now() }), { headers: { "Content-Type": "application/json" } }));
  } catch { detto = "?condivisione=persa"; }
  return Response.redirect("./" + detto, 303);
}
self.addEventListener("fetch", (e) => {
  const u = new URL(e.request.url);
  if (e.request.method === "POST" && u.origin === location.origin && u.pathname.endsWith("/condividi")) return e.respondWith(condiviso(e.request));
  if (e.request.method !== "GET" || u.origin !== location.origin) return;
  e.respondWith(fetch(e.request, { cache: "no-cache" }).then((r) => { if (r.ok) { const k = r.clone(); caches.open(V).then((c) => c.put(e.request, k)); } return r; })
    .catch(() => caches.match(e.request, { ignoreSearch: true }).then((r) => r || caches.match("index.html"))));
});
