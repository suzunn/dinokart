// Çeviri yedeği: GET /api/cevir?dil=en|de|fr&q=metin -> { ceviri, kaynak } | { ceviri: null }
// Telefonun IP'si Google'dan "çok fazla istek" (429) yiyince ya da MyMemory'nin günlük kotası dolunca uygulama
// buraya sorar: istek başka bir IP'den çıkar. Sırayla Google (iki adres) ve MyMemory denenir.
// Sonuç bir gün CDN'de tutulur.

const BASLIKLAR = {
  'Content-Type': 'application/json; charset=utf-8',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
}

const json = (durum, govde, onbellek) =>
  new Response(JSON.stringify(govde), {
    status: durum,
    headers: { ...BASLIKLAR, 'Cache-Control': 'no-store', ...(onbellek ? { 'Netlify-CDN-Cache-Control': 'public, s-maxage=86400' } : {}) },
  })

const DIL = { en: 'en', de: 'de', fr: 'fr' }

async function getirJson(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(5000) })
  if (!res.ok) throw new Error(`${new URL(url).host} ${res.status}`)
  return res.json()
}

// translate_a/t yanıtı: ["çeviri"] ya da [["çeviri","de"]]
export function clientsAyikla(y) {
  const ilk = Array.isArray(y) ? y[0] : null
  const t = typeof ilk === 'string' ? ilk : Array.isArray(ilk) && typeof ilk[0] === 'string' ? ilk[0] : ''
  return t.trim() || null
}

const KAYNAKLAR = [
  {
    ad: 'Google Çeviri',
    bul: async (q, sl) =>
      clientsAyikla(await getirJson(`https://clients5.google.com/translate_a/t?${new URLSearchParams({ client: 'dict-chrome-ex', sl, tl: 'tr', q })}`)),
  },
  {
    ad: 'Google Çeviri',
    bul: async (q, sl) => {
      const p = new URLSearchParams({ client: 'gtx', sl, tl: 'tr', dt: 't', q })
      const y = await getirJson(`https://translate.googleapis.com/translate_a/single?${p}`)
      return ((y?.[0] ?? []).map(p => (typeof p?.[0] === 'string' ? p[0] : '')).join('').trim()) || null
    },
  },
  {
    ad: 'MyMemory',
    bul: async (q, sl) => {
      const y = await getirJson(`https://api.mymemory.translated.net/get?${new URLSearchParams({ q, langpair: `${sl}|tr` })}`)
      const t = Number(y?.responseStatus) === 200 ? y?.responseData?.translatedText?.trim() : ''
      return t && !/MYMEMORY WARNING|INVALID/i.test(t) ? t : null
    },
  },
]

export default async req => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: BASLIKLAR })
  const url = new URL(req.url)
  const sl = DIL[url.searchParams.get('dil')]
  const q = (url.searchParams.get('q') ?? '').trim().slice(0, 450)
  if (!sl || !q) return json(400, { error: 'dil ve q gerekli' })
  for (const k of KAYNAKLAR) {
    try {
      const ceviri = await k.bul(q, sl)
      if (ceviri) return json(200, { ceviri, kaynak: k.ad }, true)
    } catch {
      // sıradakine geç
    }
  }
  return json(200, { ceviri: null })
}

export const config = { path: '/api/cevir' }
