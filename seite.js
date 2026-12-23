// Holt die Push-Adresse dieses iPhones, zeigt sie als Code und danach die alten Meldungen. Die Seite selbst sendet nichts.
const finde = (id) => document.getElementById(id)
const sage = (text) => void (finde('hinweis').textContent = text)
function zeige(stand) {
  for (const s of document.querySelectorAll('[data-stand]')) s.hidden = s.dataset.stand !== stand
  sage('')
}

const alsText = (puffer) =>
  btoa(String.fromCharCode(...new Uint8Array(puffer))).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '')

/** Der öffentliche Schlüssel des Mac: 65 Byte, beginnt mit 4 */
const passt = (k) => /^B[\w-]{86}$/.test(k)
const ausLink = (t) => t.trim().split('#').at(-1)

function schluessel() {
  const neu = ausLink(location.hash)
  if (passt(neu)) localStorage.setItem('schluessel', neu)
  return localStorage.getItem('schluessel') ?? ''
}

// Verlauf: /sw.js legt die Meldungen ab, hier werden sie nur gelesen und gelöscht.
const oeffne = () =>
  new Promise((fertig, fehler) => {
    const r = indexedDB.open('meldungen', 2)
    r.onupgradeneeded = (e) => {
      if (e.oldVersion < 1) r.result.createObjectStore('verlauf', { keyPath: 'nr', autoIncrement: true })
      r.result.createObjectStore('staende', { keyPath: 'name' })
    }
    r.onsuccess = () => fertig(r.result)
    r.onerror = () => fehler(r.error)
  })

async function lager(name, modus, tu) {
  const db = await oeffne()
  try {
    return await new Promise((fertig, fehler) => {
      const r = tu(db.transaction(name, modus).objectStore(name))
      r.onsuccess = () => fertig(r.result)
      r.onerror = () => fehler(r.error)
    })
  } finally {
    db.close()
  }
}

const uhrzeit = new Intl.DateTimeFormat('de-DE', { hour: '2-digit', minute: '2-digit' })
const tag = new Intl.DateTimeFormat('de-DE', { weekday: 'long', day: 'numeric', month: 'long' })
function tagname(zeit) {
  const vor = (tage) => new Date(new Date().setDate(new Date().getDate() - tage)).toDateString()
  const d = new Date(zeit)
  return d.toDateString() === vor(0) ? 'Heute' : d.toDateString() === vor(1) ? 'Gestern' : tag.format(d)
}

const baue = (art, klasse, text) => {
  const e = document.createElement(art)
  e.className = klasse
  // Nur als Text einsetzen, nie als HTML.
  e.textContent = text
  return e
}

const zahl = (n, eins, viele) => `${n} ${n === 1 ? eins : viele}`

/** Kein Livestand: Er kommt mit einer Meldung, deshalb steht die Zeit dabei. */
function standkarte({ name, status, etappen, fertig, offen, naechstes, zeit }) {
  const karte = baue('section', 'stand', '')
  karte.append(baue('h2', '', name))
  if (etappen > 0) {
    const balken = baue('progress', '', '')
    balken.max = etappen
    balken.value = fertig
    balken.setAttribute('aria-label', 'Fertige Etappen')
    karte.append(balken)
  }
  const teile = [etappen > 0 && `${fertig} von ${etappen} Etappen fertig`, `${zahl(offen, 'Aufgabe', 'Aufgaben')} offen`, status && status !== 'aktiv' && status]
  karte.append(baue('p', 'aufgabe', teile.filter(Boolean).join(', ')))
  if (naechstes) karte.append(baue('p', 'ergebnis', `Als Nächstes: ${naechstes}`))
  karte.append(baue('p', 'zeit', `Stand: ${tagname(zeit)}, ${uhrzeit.format(zeit)}`))
  return karte
}

async function zeigeVerlauf() {
  const staende = (await lager('staende', 'readonly', (l) => l.getAll()).catch(() => [])).sort((a, b) => b.zeit - a.zeit)
  finde('staende').replaceChildren(...staende.map(standkarte))
  const liste = (await lager('verlauf', 'readonly', (l) => l.getAll()).catch(() => [])).sort((a, b) => b.zeit - a.zeit)
  let letzter = ''
  finde('verlauf').replaceChildren(
    ...liste.flatMap(({ titel, text, zeit, projekt, info, lang }) => {
      const zeile = baue('li', 'meldung', '')
      const [aufgabe = '', ...rest] = text.split('\n')
      const kopf = baue('div', 'kopf', '')
      kopf.append(baue('span', 'titel', titel), baue('time', 'zeit', uhrzeit.format(zeit)))
      zeile.append(kopf, baue('p', 'aufgabe', aufgabe), ...(rest.length ? [baue('p', 'ergebnis', rest.join(' '))] : []))
      // Der Name steht bei einem neuen Projektstand schon im Titel.
      const fuss = [projekt !== titel && projekt, info].filter(Boolean).join(', ')
      if (fuss) zeile.append(baue('p', 'zeit', fuss))
      if (lang) {
        const mehr = document.createElement('details')
        mehr.append(baue('summary', '', 'Ganzes Ergebnis'), baue('p', 'lang', lang))
        zeile.append(mehr)
      }
      const name = tagname(zeit)
      const neu = name !== letzter
      letzter = name
      return neu ? [baue('li', 'tag', name), zeile] : [zeile]
    })
  )
  finde('leer').hidden = liste.length + staende.length > 0
  finde('leeren').hidden = !liste.length && !staende.length
}

/** Gehört das Skript zum Abo der Seite, kommt jede neue Meldung auch dort an. */
const starteAblage = () => navigator.serviceWorker?.register('/sw.js', { scope: '/' }).catch((f) => console.error('Verlauf aus', f))

const istApp = navigator.standalone === true || matchMedia('(display-mode: standalone)').matches

const STUMM = 'stumm'
/** Antwortet der Push-Dienst nicht, bliebe die Seite sonst leer. */
const mitFrist = (versprechen, ms) =>
  Promise.race([versprechen, new Promise((_, nein) => setTimeout(() => nein(STUMM), ms))])

async function abo() {
  const da = await mitFrist(window.pushManager.getSubscription(), 6000)
  const key = da?.options.applicationServerKey
  // Ein Abo für einen alten Schlüssel nimmt Apple vom Mac nicht mehr an.
  return da && key && alsText(key) === schluessel() ? da : null
}

function code(a) {
  const { endpoint, keys } = a.toJSON()
  return `push1.${alsText(new TextEncoder().encode(JSON.stringify({ endpoint, p256dh: keys.p256dh, auth: keys.auth })))}`
}

async function pruefe() {
  if (!istApp) return zeige('browser')
  void starteAblage()
  if (!window.pushManager) return zeige('alt')
  if (!passt(schluessel())) return zeige('link')
  if (Notification.permission === 'denied') return zeige('gesperrt')
  let a
  try {
    a = await abo()
  } catch {
    return zeige('stumm')
  }
  await zeigeVerlauf()
  zeige(!a ? 'bereit' : localStorage.getItem('kopiert') === a.endpoint ? 'fertig' : 'code')
}

finde('weiter').addEventListener('click', () => {
  const k = ausLink(finde('link').value)
  if (!passt(k)) return sage('Das ist nicht der ganze Link. Kopiere ihn auf dem Mac noch einmal.')
  localStorage.setItem('schluessel', k)
  void pruefe()
})

finde('einschalten').addEventListener('click', async (e) => {
  const knopf = e.currentTarget
  knopf.disabled = true
  try {
    const alt = await mitFrist(window.pushManager.getSubscription(), 6000)
    if (alt && !(await abo())) await alt.unsubscribe()
    // Länger, weil hier die Frage von iOS auf eine Antwort wartet
    await mitFrist(window.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: schluessel() }), 60_000)
    await pruefe()
  } catch (f) {
    if (f === STUMM) return zeige('stumm')
    await pruefe()
    if (Notification.permission !== 'denied') sage(`Das hat nicht geklappt. Prüfe die Internetverbindung und versuch es noch einmal. (${f.name})`)
  } finally {
    knopf.disabled = false
  }
})

async function kopiere() {
  const a = await abo().catch(() => null)
  if (!a) return pruefe()
  try {
    await navigator.clipboard.writeText(code(a))
    localStorage.setItem('kopiert', a.endpoint)
    zeige('fertig')
    sage('Code kopiert. Füge ihn jetzt auf dem Mac ein.')
  } catch {
    sage('Kopieren hat nicht geklappt. Tippe noch einmal.')
  }
}
finde('kopieren').addEventListener('click', kopiere)
finde('nochmal').addEventListener('click', kopiere)

// Löscht erst beim zweiten Tippen, zurückholen lässt sich nichts.
let sicher = 0
finde('leeren').addEventListener('click', async (e) => {
  const knopf = e.currentTarget
  if (Date.now() - sicher > 4000) {
    sicher = Date.now()
    knopf.textContent = 'Wirklich alles löschen?'
    setTimeout(() => (knopf.textContent = 'Verlauf löschen'), 4000)
    return
  }
  sicher = 0
  knopf.textContent = 'Verlauf löschen'
  await Promise.all(['verlauf', 'staende'].map((name) => lager(name, 'readwrite', (l) => l.clear()))).catch(() => sage('Löschen hat nicht geklappt.'))
  await zeigeVerlauf()
})

navigator.serviceWorker?.addEventListener('message', () => void zeigeVerlauf())
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) void zeigeVerlauf()
})

void pruefe()
