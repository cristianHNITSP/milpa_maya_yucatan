import { useRef, useState } from 'react'
import { ArrowLeftIcon, BotIcon, ClipboardListIcon, CookieIcon, DatabaseIcon, FileWarningIcon, LockKeyholeIcon, MapIcon, RefreshCwIcon, ScaleIcon, ScrollTextIcon, ShareIcon, ShieldCheckIcon, SproutIcon, TargetIcon, TimerIcon, UserRoundIcon, UserRoundXIcon } from 'lucide-react'
import { DripTabs } from '@/components/devl/drip-tabs'
import { LiquidSwitch } from '@/components/devl/liquid-switch'
import { VersusTable } from '@/components/devl/versus-table'
import { Hojita } from '@/simdes/Hojita'
import { Marcado } from '@/simdes/Marcado'
import { Mata } from '@/simdes/Marca'
import { Milpa } from '@/vistas/Acceso'
import { navegar } from '@/lib/ruta'
import { usePreferencias } from '@/lib/preferencias'

/**
 * Términos de uso y aviso de privacidad integral, en su propia página (/terminos, /privacidad), con o
 * sin sesión. Cada hecho sale del código (modelos, cookies, telemetría, purgas, nginx), no de una
 * plantilla: si cambia algo de eso, cambia el texto, y con él VERSION y `AVISO_DATOS_VERSION`
 * (backend/app/auth/routes.py), que es lo que queda guardado como constancia de lo aceptado.
 * Lo importante va con rotulador (`Marcado`): aviso = obligatorio, bien = a tu favor, info = opcional.
 */
export const VERSION = '2.0'
const FECHA = '26 de noviembre de 2026'
export const TITULO = { terminos: 'Términos de uso', privacidad: 'Aviso de privacidad integral' }

/** Un apartado: icono en chip tintado, título y su texto. */
function Apartado({ icono: Icono, color = 'var(--chart-1)', titulo, children }) {
  return (
    <section className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 border-t py-5 first:border-t-0">
      <span className="grid size-9 place-items-center rounded-xl" style={{ background: `color-mix(in srgb, ${color} 16%, var(--card))`, color: `color-mix(in srgb, ${color} 75%, var(--foreground))` }}><Icono className="size-4.5" /></span>
      <div className="min-w-0">
        <h2 className="pt-1.5 font-semibold text-base tracking-tight">{titulo}</h2>
        <div className="grid gap-2 pt-1.5 text-foreground/85 text-sm leading-relaxed">{children}</div>
      </div>
    </section>
  )
}
/** Un párrafo; lo que va entre `**` se marca con rotulador. */
const P = ({ children, tono }) => <p className="text-pretty">{typeof children === 'string' ? <Marcado texto={children} tono={tono} /> : children}</p>
const L = ({ items, tono }) => <ul className="grid list-disc gap-1.5 ps-5 marker:text-muted-foreground">{items.map((t) => <li key={t} className="text-pretty"><Marcado texto={t} tono={tono} /></li>)}</ul>
const Enlace = ({ a, children }) => (
  <a href={`/${a}`} onClick={(e) => { e.preventDefault(); navegar(`/${a}`, { reemplazar: true }) }} className="font-medium text-foreground underline underline-offset-4">{children}</a>
)

/** Hojita lo dice en corto antes del texto largo. */
function EnCorto({ animo = 'feliz', children }) {
  return (
    <div className="flex items-start gap-4 rounded-2xl border bg-[color-mix(in_srgb,var(--chart-1)_7%,var(--card))] p-4 sm:p-5">
      <Hojita tam={56} animo={animo} sombra={false} onClick={() => {}} />
      <div className="grid min-w-0 gap-1.5 text-sm leading-relaxed">
        <b className="font-semibold">En corto</b>
        {children}
      </div>
    </div>
  )
}

/** Lo opcional se decide aquí mismo: es la misma preferencia que Preferencias, Privacidad. */
function TuDecides() {
  const [pref, fijar] = usePreferencias()
  return (
    <div className="rounded-2xl border bg-card p-4 sm:p-5">
      <LiquidSwitch checked={pref.diagnosticoRendimiento !== false} onCheckedChange={(v) => fijar('diagnosticoRendimiento', v)}
        label="Enviar datos de rendimiento de este equipo"
        description="Opcional. Modelo del equipo y qué tan fluido va el mapa, para mejorar SIMDES. Nunca tu cuenta ni dónde estás. Al apagarlo se deja de enviar al instante." />
    </div>
  )
}

const RESUMEN = [
  {
    name: 'Obligatorio para usar SIMDES',
    rows: [
      { key: 'nombre', label: 'Nombre y correo', values: { cuenta: true, invitado: false } },
      { key: 'clave', label: 'Contraseña', hint: 'guardada de forma que nadie puede leerla', values: { cuenta: true, invitado: false } },
      { key: 'cookies', label: 'Cookies de sesión', values: { cuenta: '90 días, o 1 día sin «Mantener sesión»', invitado: '5 horas sin uso' } },
      { key: 'parcelas', label: 'Tus parcelas y cálculos', values: { cuenta: 'mientras tengas tu cuenta', invitado: '30 días' } },
      { key: 'ip', label: 'Dirección IP y navegador', hint: 'al entrar y en cada acción importante', values: { cuenta: true, invitado: true } },
      { key: 'acepto', label: 'Fecha en que aceptaste este aviso', values: { cuenta: true, invitado: true } },
    ],
  },
  {
    name: 'Opcional, tú decides',
    rows: [
      { key: 'contacto', label: 'Teléfono, organización y municipio', values: { cuenta: 'si los das', invitado: false } },
      { key: 'ubicacion', label: 'Tu ubicación', hint: 'para llenar tu municipio; la app te pregunta antes', values: { cuenta: 'si la compartes', invitado: false } },
      { key: 'rendimiento', label: 'Datos de rendimiento del equipo', hint: 'se apaga en Preferencias', values: { cuenta: 'si lo dejas encendido', invitado: 'si lo dejas encendido' } },
    ],
  },
]

function Privacidad() {
  return (
    <>
      <EnCorto>
        <P tono="bien">Usamos tus datos **solo para que SIMDES funcione, analizarlo y mejorarlo**. **No los vendemos** ni los usamos para publicidad.</P>
        <P>Las cookies de sesión son **obligatorias**: sin ellas no puedes entrar. Los datos de rendimiento son **opcionales** y los apagas cuando quieras.</P>
      </EnCorto>

      <div className="mt-5">
        <VersusTable encabezado="Qué guardamos" className="max-w-none"
          us={{ id: 'cuenta', name: 'Con cuenta' }}
          them={[{ id: 'invitado', name: 'Sin cuenta' }]}
          groups={RESUMEN} />
      </div>
      <div className="mt-4"><TuDecides /></div>

      <div className="mt-4">
        <Apartado icono={UserRoundIcon} titulo="Quién es responsable de tus datos">
          <P>El **Centro de Investigación Científica de Yucatán, A.C. (CICY)**, con domicilio en calle 43 número 130 por 32 y 34, colonia Chuburná de Hidalgo, C.P. 97205, Mérida, Yucatán. Los trata conforme a la Ley General de Protección de Datos Personales en Posesión de Sujetos Obligados.</P>
        </Apartado>

        <Apartado icono={TargetIcon} color="var(--chart-2)" titulo="Para qué los usamos">
          <P>Para que la plataforma funcione:</P>
          <L items={['Abrir y mantener tu sesión, con cuenta o sin ella.', 'Guardar tus parcelas y calcular su sistema de riego.', 'Preparar tus documentos PDF y avisarte en la app cuando estén listos.', 'Proteger tu cuenta: detectar intentos de entrar con tu contraseña y dejar registro de quién hizo qué.']} />
          <P tono="bien">Y para **analizar y mejorar la plataforma**: qué secciones se usan, qué falla y cómo funciona el mapa en cada tipo de equipo. Nada más. **No hacemos perfiles para ofrecerte productos.**</P>
        </Apartado>

        <Apartado icono={DatabaseIcon} color="var(--agua)" titulo="Qué datos guardamos">
          <P>**Si tienes cuenta:** nombre y apellidos, correo, contraseña, y si los das, teléfono, organización, estado y municipio. También cuándo aceptaste este aviso y qué versión.</P>
          <P>**Si entras sin cuenta:** no te pedimos nombre ni correo. Creamos un usuario temporal con un nombre al azar y guardamos cuándo aceptaste este aviso.</P>
          <P>En los dos casos:</P>
          <L items={['Tus parcelas: el contorno que dibujas, sus cultivos, el pozo y los cálculos.', 'Con cuenta, tu ubicación, **solo si aceptas compartirla** cuando la app te lo pregunta (sirve para saber tu municipio). El botón de tu ubicación en el mapa solo mueve el mapa: **ese punto no se envía**.', 'Al iniciar sesión, la dirección IP y el tipo de navegador, para mostrarte tus sesiones abiertas y poder cerrarlas.', 'Una bitácora de acciones (entró, creó una parcela, abrió el mapa) con la fecha y la dirección IP.', 'Los registros del servidor web, con la dirección IP y el navegador de cada visita.']} />
          <P tono="bien">**No pedimos datos sensibles**: salud, religión, origen étnico, opiniones políticas ni datos bancarios.</P>
        </Apartado>

        <Apartado icono={FileWarningIcon} color="var(--oro)" titulo="Datos de rendimiento y fallos">
          <P tono="info">La app manda datos técnicos de tu equipo: modelo y capacidad (procesador, memoria, tarjeta gráfica, pantalla), navegador, tipo de conexión, nivel de batería y qué tan fluido va el mapa. **No llevan tu cuenta, tu correo, el lugar del mapa que ves ni los nombres de tus parcelas.** Son **opcionales**: se apagan arriba o en Preferencias, Privacidad.</P>
          <P>Cuando una pantalla falla, la app manda el error y un resumen del equipo para poder arreglarlo. Este reporte tampoco lleva tu cuenta.</P>
        </Apartado>

        <Apartado icono={CookieIcon} color="var(--tierra)" titulo="Cookies y lo que se guarda en tu equipo">
          <P>Usamos **cookies de sesión, obligatorias** para poder entrar:</P>
          <L items={['**Sesión:** le dicen al servidor que eres tú. Otras páginas y programas no pueden leerlas. Con «Mantener sesión iniciada» duran hasta 90 días; sin marcarlo, 1 día; sin cuenta, 5 horas.', '**Protección:** una clave que acompaña cada acción, para que otra página no pueda hacer cosas en tu nombre.', '**Sesión sin cuenta:** deja volver a lo que trazaste sin cuenta durante 30 días.']} />
          <P tono="bien">**No usamos cookies de publicidad ni de rastreo de otras empresas.** En el navegador también se guardan tus preferencias, tus búsquedas y lugares recientes, y copias del mapa para que cargue más rápido; eso se queda en tu equipo. Puedes borrarlo desde la configuración del navegador, aunque al borrar las cookies se cierra tu sesión.</P>
        </Apartado>

        <Apartado icono={ShareIcon} color="var(--chart-4)" titulo="Con quién se comparten">
          <P tono="bien">**No transferimos tus datos personales** a otras personas o empresas, salvo que una autoridad competente lo pida de forma fundada y motivada. Dentro del CICY, los técnicos y administradores de SIMDES pueden ver las parcelas y los cálculos para dar soporte y revisar los resultados.</P>
          <P>Para que la app funcione, tu navegador se conecta directamente a servicios externos que reciben tu dirección IP:</P>
          <L items={['Imágenes de satélite y mapas: Esri, OpenFreeMap y OpenStreetMap.', 'Buscador de lugares: Photon (Komoot) recibe **el texto que escribes en el buscador**.', 'Tipografías: Google Fonts.']} />
          <P>Cuando abres tus sesiones en Mi perfil, el servidor consulta en ip-api.com la ciudad aproximada de cada dirección IP para mostrártela. El clima se descarga por municipio: **tu parcela no se envía a nadie**. Los correos de la cuenta (por ejemplo, al registrarte) salen por un servicio de correo electrónico.</P>
        </Apartado>

        <Apartado icono={TimerIcon} color="var(--chart-3)" titulo="Cuánto tiempo los guardamos">
          <L items={['Cuenta y parcelas: mientras tengas tu cuenta.', 'Sin cuenta: si no trazaste nada, **se borra al día siguiente**; si trazaste, se desactiva a los 30 días.', 'Datos de rendimiento: 90 días. Reportes de fallos: 180 días. Después solo queda un resumen por día, sin datos de nadie.', 'Registros del servidor web: 90 días.']} />
        </Apartado>

        <Apartado icono={LockKeyholeIcon} color="var(--chart-1)" titulo="Cómo los protegemos">
          <L tono="bien" items={['Todo lo que viaja entre tu equipo y SIMDES va **cifrado (HTTPS)**: nadie en el camino puede leerlo.', 'Tu contraseña no se guarda tal cual, sino convertida en un código que no se puede revertir. **Nadie del equipo puede verla.**', 'Si alguien falla 5 veces tu contraseña, la cuenta **se bloquea 15 minutos**.', 'Hay un límite de peticiones por equipo para frenar ataques automáticos.', 'Cada persona solo ve lo que su papel le permite (agricultor, técnico, administrador).', 'Cada acción importante queda anotada en una bitácora con fecha y dirección IP.', 'Puedes ver tus sesiones abiertas y cerrarlas desde Mi perfil.']} />
        </Apartado>

        <Apartado icono={ScaleIcon} color="var(--chart-2)" titulo="Tus derechos (ARCO)">
          <P>Puedes pedir en cualquier momento **acceder** a tus datos, **corregirlos**, **cancelarlos** (que se borren) u **oponerte** a su uso, y retirar tu consentimiento.</P>
          <P>Corregir tus datos lo haces en Mi perfil, y apagar los datos de rendimiento, en Preferencias. Para lo demás, como borrar tu cuenta, escribe a soporte@simdes.mx desde el correo de tu cuenta, acude a la Unidad de Transparencia del CICY en el domicilio de arriba o presenta tu solicitud en la Plataforma Nacional de Transparencia (plataformadetransparencia.org.mx). Te responderemos en los plazos que marca la ley.</P>
        </Apartado>

        <Apartado icono={RefreshCwIcon} color="var(--oro)" titulo="Cambios a este aviso">
          <P>Si este aviso cambia, lo publicaremos aquí con su nueva fecha y versión, y <Marcado texto="**te pediremos aceptarlo de nuevo**" />. Consulta también los <Enlace a="terminos">términos de uso</Enlace>.</P>
        </Apartado>
      </div>
    </>
  )
}

function Terminos() {
  return (
    <>
      <EnCorto animo="saludo">
        <P>SIMDES te ayuda a **planear** el riego solar de tu milpa. Los resultados son **una estimación**: antes de comprar o instalar, que lo revise un técnico.</P>
      </EnCorto>
      <div className="mt-4">
        <Apartado icono={SproutIcon} titulo="Qué es SIMDES">
          <P>Una plataforma del Centro de Investigación Científica de Yucatán, A.C. (CICY) para dimensionar sistemas de riego solar en milpas de Yucatán. <Marcado texto="Al entrar, con cuenta o sin ella, **aceptas estos términos**" /> y el <Enlace a="privacidad">aviso de privacidad</Enlace>.</P>
          <P>Puedes marcar tus parcelas, repartir tus cultivos, calcular el agua, la bomba, los paneles y el costo estimado, y descargar la propuesta en PDF.</P>
        </Apartado>

        <Apartado icono={UserRoundXIcon} color="var(--oro)" titulo="Entrar sin cuenta">
          <L items={['Puedes trazar hasta 3 parcelas y calcular su riego, pero **no guardarlas como tuyas**.', 'La sesión sin cuenta dura 5 horas sin uso. Lo que trazaste se conserva **30 días en este navegador**: si creas tu cuenta en ese plazo, pasa a ella.', 'Si no trazaste nada, la sesión se borra al día siguiente.']} />
        </Apartado>

        <Apartado icono={UserRoundIcon} color="var(--agua)" titulo="Tu cuenta">
          <L items={['Usa datos verdaderos y un correo tuyo.', 'Tu contraseña es **personal**. Si crees que alguien más la conoce, cámbiala en Mi perfil; al hacerlo se cierran tus otras sesiones.', 'Puedes ver y cerrar tus sesiones abiertas en Mi perfil.']} />
        </Apartado>

        <Apartado icono={ClipboardListIcon} color="var(--chart-3)" titulo="Los resultados son una estimación">
          <P tono="peligro">Los cálculos usan el clima histórico de tu municipio, tu trazo y los precios del catálogo, que pueden cambiar. Sirven para planear y comparar, pero **no sustituyen la visita de un técnico o instalador** antes de comprar o instalar un equipo. El CICY no responde por decisiones tomadas solo con la propuesta.</P>
        </Apartado>

        <Apartado icono={ShieldCheckIcon} color="var(--chart-4)" titulo="Uso correcto">
          <P tono="peligro">No está permitido **intentar entrar a cuentas ajenas**, **saturar el servicio** con peticiones automáticas ni usar la plataforma para algo distinto a su propósito. Si eso pasa, podemos suspender la cuenta o la sesión.</P>
        </Apartado>

        <Apartado icono={MapIcon} color="var(--tierra)" titulo="Mapas y datos de otros">
          <P>El mapa usa información pública y de terceros (por ejemplo INEGI, OpenStreetMap y Esri). Sus créditos están en el mapa, en Créditos.</P>
        </Apartado>

        <Apartado icono={BotIcon} color="var(--chart-2)" titulo="Equipos y datos de terceros">
          <P>Los equipos que te propone SIMDES y sus datos técnicos los elige un sistema automatizado. Un asistente busca productos en tiendas y en fichas técnicas de los fabricantes, lee sus datos y revisa con reglas físicas que cuadren entre sí; por ejemplo, que la potencia, el caudal y la carga de una bomba sean coherentes. El equipo técnico solo interviene cuando el sistema detecta algo que no cuadra o cuando alguien reporta un error.</P>
          <P>Los precios, las existencias y las especificaciones vienen de tiendas y fabricantes, y pueden cambiar o traer errores. SIMDES no se hace responsable de esa información: antes de comprar, confírmala con el proveedor. Si de un equipo no encontramos el precio, igual puede aparecer en tu propuesta cuando cumple lo que pide el cálculo; lo verás marcado como precio por investigar. Los datos marcados como «estimado» o «por investigar» no estaban publicados y se calcularon con el criterio que se indica en cada uno. Si encuentras un dato equivocado, escríbenos a soporte@simdes.mx para corregirlo.</P>
        </Apartado>

        <Apartado icono={RefreshCwIcon} color="var(--oro)" titulo="Cambios">
          <P>Si estos términos cambian, lo diremos en la plataforma y **te pediremos aceptarlos de nuevo** cuando el cambio te afecte.</P>
        </Apartado>
      </div>
    </>
  )
}

/** /terminos y /privacidad: página completa, la milpa del acceso a un lado; sus goteros se encienden conforme lees. */
export default function PaginaLegal({ doc }) {
  const [leido, setLeido] = useState(0)
  const caja = useRef(null)
  const volver = () => (history.length > 1 ? history.back() : navegar('/'))
  const ir = (d) => { navegar(`/${d}`, { reemplazar: true }); caja.current?.scrollTo({ top: 0 }) }
  const alDesplazar = (e) => { const el = e.currentTarget; setLeido(Math.min(1, el.scrollTop / Math.max(1, el.scrollHeight - el.clientHeight))) }
  return (
    <div ref={caja} onScroll={alDesplazar} className="sd h-full overflow-y-auto overflow-x-hidden overscroll-contain bg-background">
      <div className="grid min-h-full lg:grid-cols-[minmax(0,0.9fr)_minmax(560px,1.1fr)]">
        <div className="max-lg:hidden"><Milpa riego={leido} /></div>
        <article className="mx-auto w-full max-w-3xl px-4 pt-5 pb-16 sm:px-8 lg:pt-10">
          <button type="button" onClick={volver} className="-ms-2 flex h-9 items-center gap-1 rounded-lg px-2 text-muted-foreground text-sm hover:bg-accent hover:text-foreground"><ArrowLeftIcon className="size-4" />Volver</button>
          <header className="mt-4 flex items-center gap-3">
            <Mata className="size-10" />
            <div className="grid">
              <h1 className="text-balance font-semibold text-2xl tracking-tight sm:text-3xl">{TITULO[doc]}</h1>
              <p className="text-muted-foreground text-xs">Versión {VERSION}, actualizada el {FECHA}</p>
            </div>
          </header>
          <DripTabs orientation="horizontal" aria-label="Documentos legales" value={doc} onValueChange={ir}
            className="sticky top-0 z-10 mt-5 rounded-xl bg-background/95"
            items={[
              { value: 'privacidad', icon: <ShieldCheckIcon className="size-4" />, label: 'Aviso de privacidad' },
              { value: 'terminos', icon: <ScrollTextIcon className="size-4" />, label: 'Términos de uso' },
            ]} />
          <div key={doc} className="mt-5">{doc === 'terminos' ? <Terminos /> : <Privacidad />}</div>
        </article>
      </div>
    </div>
  )
}
