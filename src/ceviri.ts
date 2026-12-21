// Türkçe öneri. Kelimeler önce sözlükten gelir (Netlify'daki /api/sozluk: İngilizce Wiktionary, Almanca Netzverb,
// Fransızca Wiktionnaire); sözlükte yoksa Google Çeviri'den (sözlük alternatifleriyle).
// Google telefonun IP'sine ara sıra "çok fazla istek" (429) der: o zaman 10 dakika sorulmaz, sırayla Google'ın ikinci
// adresi, bizim /api/cevir sunucumuz (başka IP'den çıkar) ve MyMemory denenir. Hiçbir istek ZAMAN_SINIRI'ndan uzun
// beklemez; telefonda "Çevriliyor…" takılı kalmasın.
// MyMemory tek kelimede kullanılmaz: yazılım menülerinden öğrenmiş, "window"a "açar" diyor.
import { DILLER, kok, type Dil } from './kart'

export interface Ceviri {
  ana: string
  secenekler: string[] // ana dışındaki kısa alternatifler
  kaynak?: string
}

export const SOZLUK_URL = 'https://dinokart-sozluk.netlify.app/api/sozluk'
const CEVIR_URL = 'https://dinokart-sozluk.netlify.app/api/cevir'
const ZAMAN_SINIRI = 6000
const GOOGLE_DINLENME = 10 * 60 * 1000

// Çağıranın iptaliyle zaman sınırından hangisi önce gelirse
export function zamanli(sinyal?: AbortSignal, ms = ZAMAN_SINIRI): AbortSignal {
  const sure = AbortSignal.timeout(ms)
  if (!sinyal) return sure
  return typeof AbortSignal.any === 'function' ? AbortSignal.any([sinyal, sure]) : sinyal
}

let googleDinleniyorKadar = 0
const googleDinleniyor = () => Date.now() < googleDinleniyorKadar

const SECENEK_TAVAN = 4

const kucult = (s: string) => s.trim().replace(/[.!]+$/, '').toLocaleLowerCase('tr')

/* ---------- Google ---------- */

// Yanıt: [ [[çeviri, kaynak, ...], ...], [[türKodu, [kelimeler], ...], ...] | null, ... ]
type GoogleYanit = [([string, string] | unknown[])[] | null, ([string, string[]] | unknown[])[] | null, ...unknown[]]

export function googleAyikla(y: unknown, kelimeMi: boolean): Ceviri | null {
  if (!Array.isArray(y)) return null
  const [parcalar, sozluk] = y as GoogleYanit
  const ham = (parcalar ?? [])
    .map(p => (Array.isArray(p) && typeof p[0] === 'string' ? p[0] : ''))
    .join('')
    .trim()
  if (!ham) return null
  if (!kelimeMi) return { ana: ham, secenekler: [] }
  const ana = kucult(ham)
  return { ana, secenekler: sozlukSecenekleri(sozluk, ana) }
}

// İsim, fiil, sıfat gruplarından sırayla birer tane alınır: "run" için önce "koşmak", sonra "çalıştırmak"...
function sozlukSecenekleri(sozluk: unknown, ana: string): string[] {
  if (!Array.isArray(sozluk)) return []
  const gruplar = sozluk.map(g => (Array.isArray(g) && Array.isArray(g[1]) ? (g[1] as unknown[]).filter(k => typeof k === 'string') as string[] : []))
  const gorulen = new Set([ana])
  const sonuc: string[] = []
  for (let i = 0; sonuc.length < SECENEK_TAVAN && gruplar.some(g => i < g.length); i++) {
    for (const g of gruplar) {
      const t = g[i] ? kucult(g[i]) : ''
      if (!t || gorulen.has(t) || t.split(/\s+/).length > 3) continue
      gorulen.add(t)
      sonuc.push(t)
      if (sonuc.length === SECENEK_TAVAN) break
    }
  }
  return sonuc
}

async function google(q: string, dil: Dil, kelimeMi: boolean, sinyal?: AbortSignal): Promise<Ceviri | null> {
  const p = new URLSearchParams({ client: 'gtx', sl: DILLER[dil].ses.slice(0, 2), tl: 'tr', q })
  p.append('dt', 't')
  if (kelimeMi) p.append('dt', 'bd')
  if (googleDinleniyor()) return null
  try {
    const res = await fetch(`https://translate.googleapis.com/translate_a/single?${p}`, { signal: zamanli(sinyal) })
    if (res.status === 429) googleDinleniyorKadar = Date.now() + GOOGLE_DINLENME
    return res.ok ? googleAyikla(JSON.parse(await res.text()), kelimeMi) : null
  } catch (e) {
    if (sinyal?.aborted) throw e
    return null
  }
}

// translate_a/t yanıtı: ["çeviri"] ya da [["çeviri","de"]]
export function clientsAyikla(y: unknown): string | null {
  const ilk = Array.isArray(y) ? y[0] : null
  const t = typeof ilk === 'string' ? ilk : Array.isArray(ilk) && typeof ilk[0] === 'string' ? ilk[0] : ''
  return t.trim() || null
}

// Google'ın ikinci adresi: sözlük alternatifi vermez ama 429 yemiyor
async function googleIkinci(q: string, dil: Dil, sinyal?: AbortSignal): Promise<string | null> {
  try {
    const p = new URLSearchParams({ client: 'dict-chrome-ex', sl: DILLER[dil].ses.slice(0, 2), tl: 'tr', q })
    const res = await fetch(`https://clients5.google.com/translate_a/t?${p}`, { signal: zamanli(sinyal) })
    return res.ok ? clientsAyikla(await res.json()) : null
  } catch (e) {
    if (sinyal?.aborted) throw e
    return null
  }
}

async function sunucudan(q: string, dil: Dil, sinyal?: AbortSignal): Promise<string | null> {
  try {
    const res = await fetch(`${CEVIR_URL}?${new URLSearchParams({ dil, q })}`, { signal: zamanli(sinyal, 9000) })
    const c = res.ok ? ((await res.json()) as { ceviri?: unknown }).ceviri : null
    return typeof c === 'string' && c.trim() ? c.trim() : null
  } catch (e) {
    if (sinyal?.aborted) throw e
    return null
  }
}

/* ---------- sözlük (Netlify) ---------- */

export function sozlukAyikla(y: unknown): Ceviri | null {
  const g = y as { kaynak?: string; anlamlar?: unknown }
  const anlamlar = Array.isArray(g?.anlamlar) ? g.anlamlar.filter((a): a is string => typeof a === 'string' && !!a.trim()) : []
  if (!anlamlar.length) return null
  return { ana: anlamlar[0].trim(), secenekler: anlamlar.slice(1, 1 + SECENEK_TAVAN).map(a => a.trim()), kaynak: g.kaynak }
}

// Anlam ve artikel aynı kelime için aynı cevabı kullanır: tek istek gider, ikisi de onu bekler.
// Başarısız cevap tutulmaz, sonraki denemede yeniden sorulur.
const sozlukCevaplari = new Map<string, Promise<unknown>>()
function sozlukGetir(q: string, dil: Dil): Promise<unknown> {
  const anahtar = dil + ':' + q
  let p = sozlukCevaplari.get(anahtar)
  if (!p) {
    p = fetch(`${SOZLUK_URL}?${new URLSearchParams({ dil, q })}`, { signal: zamanli(undefined, 8000) })
      .then(res => (res.ok ? res.json() : null))
      .catch(() => null)
      .then(y => {
        if (!y) sozlukCevaplari.delete(anahtar)
        return y
      })
    sozlukCevaplari.set(anahtar, p)
  }
  return p
}

async function sozluk(q: string, dil: Dil): Promise<Ceviri | null> {
  return sozlukAyikla(await sozlukGetir(q, dil))
}

// Almanca/Fransızca isimde sözlüğün bulduğu artikel (der/die/das, le/la, un/une); bulunamazsa null
export async function artikelBul(kelime: string, dil: Dil): Promise<string | null> {
  const a = ((await sozlukGetir(kelime.trim(), dil)) as { artikel?: unknown } | null)?.artikel
  return typeof a === 'string' && /^(der|die|das|le|la|un|une)$/.test(a) ? a : null
}

// Almanca isimler büyük harfle yazılır: "fenster" -> "das Fenster"
export function artikelEkle(kelime: string, dil: Dil, artikel: string): string {
  const t = kelime.trim()
  const govde = dil === 'de' ? t.charAt(0).toLocaleUpperCase('de') + t.slice(1) : t
  return `${artikel} ${govde}`
}

/* ---------- MyMemory (yalnızca cümle yedeği) ---------- */

interface MyMemoryYanit {
  responseStatus?: number | string
  responseData?: { translatedText?: string }
}

export function myMemoryAyikla(y: MyMemoryYanit): Ceviri | null {
  if (Number(y.responseStatus) !== 200) return null
  const ham = y.responseData?.translatedText?.trim()
  if (!ham || /MYMEMORY WARNING|INVALID/i.test(ham)) return null
  return { ana: ham, secenekler: [] }
}

async function myMemory(q: string, dil: Dil, sinyal?: AbortSignal): Promise<Ceviri | null> {
  const p = new URLSearchParams({ q, langpair: `${DILLER[dil].ses.slice(0, 2)}|tr` })
  try {
    const res = await fetch(`https://api.mymemory.translated.net/get?${p}`, { signal: zamanli(sinyal) })
    return res.ok ? myMemoryAyikla((await res.json()) as MyMemoryYanit) : null
  } catch (e) {
    if (sinyal?.aborted) throw e
    return null
  }
}

// Google sözlüğü yoksa: Google'ın ikinci adresi, sonra bizim sunucu (başka IP)
async function yedekCeviri(q: string, dil: Dil, sinyal?: AbortSignal): Promise<string | null> {
  return (await googleIkinci(q, dil, sinyal)) ?? (await sunucudan(q, dil, sinyal))
}

/* ---------- dışarıya açık ---------- */

export async function cevir(metin: string, dil: Dil, kelimeMi: boolean, sinyal?: AbortSignal): Promise<Ceviri | null> {
  const q = metin.trim().slice(0, 450)
  if (!q) return null
  if (!kelimeMi) {
    const g = await google(q, dil, false, sinyal)
    if (g) return g
    const y = await yedekCeviri(q, dil, sinyal)
    return y ? { ana: y, secenekler: [] } : await myMemory(q, dil, sinyal)
  }

  const s = await sozluk(q, dil)
  if (s) return s

  // Ana anlam artikeliyle/"to" ile sorulur (daha doğru), sözlük alternatifleri gerekirse çıplak kökten alınır
  const c = await google(q, dil, true, sinyal)
  if (!c) {
    const y = await yedekCeviri(q, dil, sinyal)
    return y ? { ana: kucult(y), secenekler: [], kaynak: 'Google Çeviri' } : null
  }
  c.kaynak = 'Google Çeviri'
  const k = kok(q, dil)
  if (c && !c.secenekler.length && k && k !== q) {
    const kokten = await google(k, dil, true, sinyal)
    if (kokten) c.secenekler = sozlukSecenekleri([[null, [kokten.ana, ...kokten.secenekler]]], c.ana)
  }
  return c
}
