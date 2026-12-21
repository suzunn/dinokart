// Örnek cümleleri Tatoeba'dan (tatoeba.org, CC BY lisanslı ücretsiz cümle veritabanı) çeker.
import { zamanli } from './ceviri'
import { DILLER, cumleSec, kok, type CumleAdayi, type Dil } from './kart'

interface TatoebaCumle {
  text: string
  translations?: (TatoebaCeviri | TatoebaCeviri[])[]
}
interface TatoebaCeviri {
  text: string
  lang: string
}

async function ara(q: string, dil: Dil, turkceli: boolean, sinyal?: AbortSignal): Promise<CumleAdayi[]> {
  const p = new URLSearchParams({ lang: DILLER[dil].tatoeba, q, limit: '40', sort: 'relevance' })
  if (turkceli) p.set('trans:lang', 'tur')
  const res = await fetch(`https://api.tatoeba.org/unstable/sentences?${p}`, { signal: zamanli(sinyal, 8000) })
  if (!res.ok) throw new Error('tatoeba ' + res.status)
  const govde = (await res.json()) as { data?: TatoebaCumle[] }
  return (govde.data ?? []).map(c => ({
    cumle: c.text,
    ceviri: (c.translations ?? []).flat().find(t => t.lang === 'tur')?.text,
  }))
}

// Önce Türkçe çevirisi olan cümleler; azsa çevirisizlerle tamamlanır. İki arama aynı anda başlar; Türkçeli
// arama (genelde yarım saniye) yeterliyse çevirisiz aramayı (2-3 saniye sürebiliyor) beklemeden dönülür.
export async function cumleBul(kelime: string, dil: Dil, sinyal?: AbortSignal): Promise<CumleAdayi[]> {
  const q = kok(kelime, dil)
  if (!q) return []
  const sorgu = /\s/.test(q) ? `"${q}"` : q
  const hepsiSozu = ara(sorgu, dil, false, sinyal)
  hepsiSozu.catch(() => {}) // beklenmezse yakalanmamış hata olmasın
  let turkceli: CumleAdayi[] = []
  let turkceliHata: unknown
  try {
    turkceli = cumleSec(await ara(sorgu, dil, true, sinyal), kelime, dil)
  } catch (e) {
    turkceliHata = e
  }
  if (turkceli.length >= 3) return turkceli.slice(0, 12)
  try {
    return cumleSec([...turkceli, ...(await hepsiSozu)], kelime, dil).slice(0, 12)
  } catch (e) {
    if (turkceliHata) throw turkceliHata
    return turkceli
  }
}
