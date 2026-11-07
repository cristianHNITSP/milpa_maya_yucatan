import { useRef, useState } from 'react'
import { Hojita } from '@/simdes/Hojita'

const ANIMOS = ['contento', 'feliz', 'saludo', 'pensativo', 'preocupado', 'triste', 'sorprendido', 'dormida', 'enamorada', 'festejando', 'acalorada', 'mareada', 'timida']

/** Hoja de muestra de Hojita: sus caras, sus posturas y sus tamaños (para revisarla). */
export default function MuestraHojita() {
  const [tapada, setTapada] = useState(false)
  const ref = useRef(null)
  return (
    <div className="grid gap-8 p-6">
      <section className="flex flex-wrap items-end gap-8">
        {ANIMOS.map((a) => <figure key={a} className="grid justify-items-center gap-3"><Hojita animo={a} tam={110} /><figcaption className="text-muted-foreground text-sm">{a}</figcaption></figure>)}
      </section>
      <section className="flex flex-wrap items-end gap-8">
        {['reposo', 'derecha', 'izquierda', 'arriba', 'abajo'].map((s) => <figure key={s} className="grid justify-items-center gap-3"><Hojita tam={110} animo="contento" señala={s === 'reposo' ? null : s} /><figcaption className="text-muted-foreground text-sm">señala {s}</figcaption></figure>)}
        <figure className="grid justify-items-center gap-3"><Hojita ref={ref} tam={110} tapada={tapada} onClick={() => setTapada((t) => !t)} /><figcaption className="text-muted-foreground text-sm">tápate (tócala)</figcaption></figure>
      </section>
      <section className="flex flex-wrap items-end gap-6">
        {[24, 32, 44, 64].map((t) => <Hojita key={t} tam={t} animo="feliz" />)}
      </section>
    </div>
  )
}
