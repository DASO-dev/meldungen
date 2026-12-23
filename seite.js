// Holt die Push-Adresse dieses iPhones und zeigt sie als Code. Die Seite selbst sendet nichts.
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
  if (!window.pushManager) return zeige('alt')
  if (!passt(schluessel())) return zeige('link')
  if (Notification.permission === 'denied') return zeige('gesperrt')
  let a
  try {
    a = await abo()
  } catch {
    return zeige('stumm')
  }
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

void pruefe()
