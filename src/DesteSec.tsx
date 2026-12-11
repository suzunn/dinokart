// Deste seçici: "Genel" + o dilin desteleri + yeni deste açma. '' = Genel.
import { useState } from 'react'
import { GENEL_DESTE } from './kart'

export default function DesteSec({
  desteler,
  deger,
  sec,
  yeniAc,
}: {
  desteler: string[]
  deger: string
  sec: (ad: string) => void
  yeniAc: (ad: string) => void
}) {
  const [yaziyor, setYaziyor] = useState(false)
  const [ad, setAd] = useState('')

  const ac = () => {
    const t = ad.trim().slice(0, 40)
    if (!t) return setYaziyor(false)
    const var_ = desteler.find(d => d.toLocaleLowerCase('tr') === t.toLocaleLowerCase('tr'))
    if (!var_ && t.toLocaleLowerCase('tr') !== GENEL_DESTE.toLocaleLowerCase('tr')) yeniAc(t)
    sec(t.toLocaleLowerCase('tr') === GENEL_DESTE.toLocaleLowerCase('tr') ? '' : (var_ ?? t))
    setAd('')
    setYaziyor(false)
  }

  return (
    <div className="deste-sec" role="radiogroup" aria-label="Deste">
      {['', ...desteler].map(d => (
        <button type="button" key={d || '_genel'} role="radio" aria-checked={deger === d} className={'deste-hap' + (deger === d ? ' secili' : '')} onClick={() => sec(d)}>
          {d || GENEL_DESTE}
        </button>
      ))}
      {yaziyor ? (
        <span className="deste-yeni">
          <input
            autoFocus
            value={ad}
            onChange={e => setAd(e.target.value)}
            onKeyDown={e => {
              if (e.key === 'Enter') {
                e.preventDefault()
                ac()
              } else if (e.key === 'Escape') setYaziyor(false)
            }}
            placeholder="ör. YDS kelimelerim"
            enterKeyHint="done"
          />
          <button type="button" className="deste-hap secili" onClick={ac}>
            Aç
          </button>
        </span>
      ) : (
        <button type="button" className="deste-hap yeni" onClick={() => setYaziyor(true)}>
          + Yeni deste
        </button>
      )}
    </div>
  )
}
