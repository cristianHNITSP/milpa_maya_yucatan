import { Component, Fragment } from 'react'
import { Hojita } from '@/simdes/Hojita'
import { DropletButton } from '@/components/devl/droplet-button'
import { resumenEquipo } from '@/lib/equipo'
import { VERSION_APP, idSesion } from '@/lib/telemetriaPura'

// Cada fallo distinto se avisa UNA vez al servidor (como el asistente viejo, utils/reportarFallo.js).
const vistos = new Set()
export function reportar(donde, error) {
  const mensaje = String(error?.message ?? error ?? '').slice(0, 500)
  const clave = `${donde}|${mensaje}`
  if (!mensaje || vistos.has(clave) || vistos.size >= 20) return
  vistos.add(clave)
  try {
    fetch('/api/diagnostico/fallos', { method: 'POST', credentials: 'include', keepalive: true, headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ donde, mensaje, pila: String(error?.stack ?? '').slice(0, 4000), url: location.pathname + location.search, equipo: resumenEquipo(), version: VERSION_APP, sesion: idSesion() }) }).catch(() => {})
  } catch { /* sin red: nada que hacer */ }
}

// El mapa necesita WebGL: con la aceleración gráfica apagada el navegador no lo da (MapLibre:
// «Failed to initialize WebGL»). No es un fallo de la app: se explica cómo arreglarlo y no se reporta.
const sinWebGL = (e) => /webgl/i.test(String(e?.message ?? e ?? ''))

/**
 * Si una sección falla al dibujarse, se cae SOLO esa sección (antes la app entera quedaba en blanco,
 * reportado en Administración › Usuarios). Hojita dice qué pasó y cómo seguir; el fallo se avisa.
 * `llave` cambia con la sección: al ir a otra, se intenta de nuevo sola.
 */
export class LimiteDeError extends Component {
  // `intento` cambia la llave del contenido: «Intentar de nuevo» DESMONTA y vuelve a montar la sección desde cero
  // (antes solo la volvía a pintar y el mismo estado roto la tumbaba otra vez). Si vuelve a caer en menos de 20 s,
  // el botón recarga la página entera.
  state = { error: null, intento: 0, reintentoEn: 0 }
  static getDerivedStateFromError(error) { return { error } }
  componentDidCatch(error) { if (!sinWebGL(error)) reportar(this.props.donde ?? 'app', error) }
  componentDidUpdate(prev) { if (prev.llave !== this.props.llave && this.state.error) this.setState({ error: null }) }
  render() {
    if (!this.state.error) return <Fragment key={this.state.intento}>{this.props.children}</Fragment>
    const recargar = this.state.reintentoEn && performance.now() - this.state.reintentoEn < 20000
    const reintentar = () => (recargar ? location.reload() : this.setState((s) => ({ error: null, intento: s.intento + 1, reintentoEn: performance.now() })))
    if (sinWebGL(this.state.error)) return (
      <div role="alert" className="mx-auto grid max-w-md justify-items-center gap-4 p-8 text-center">
        <Hojita animo="pensativo" tam={72} />
        <div className="grid gap-2">
          <h2 className="font-semibold text-lg">Tu navegador no puede dibujar el mapa</h2>
          <p className="text-pretty text-muted-foreground text-sm">El mapa necesita la aceleración gráfica del navegador, y está apagada. Enciéndela en la configuración del navegador, en Sistema, «Usar aceleración gráfica cuando esté disponible», y reinicia el navegador.</p>
          <p className="text-pretty text-muted-foreground text-sm">Mientras, puedes seguir en Mis parcelas o en Mi resumen.</p>
        </div>
        <DropletButton onClick={() => this.setState({ error: null })}>Ya la encendí, intentar de nuevo</DropletButton>
      </div>
    )
    return (
      <div role="alert" className="mx-auto grid max-w-md justify-items-center gap-4 p-8 text-center">
        <Hojita animo="triste" tam={72} />
        <div className="grid gap-1">
          <h2 className="font-semibold text-lg">Esta parte no se pudo mostrar</h2>
          <p className="text-pretty text-muted-foreground text-sm">Algo falló al dibujarla. Ya nos llegó el aviso; mientras, puedes intentarlo otra vez o seguir en otra sección.</p>
        </div>
        <div className="flex flex-wrap justify-center gap-2">
          <DropletButton onClick={reintentar}>{recargar ? 'Recargar la página' : 'Intentar de nuevo'}</DropletButton>
          {this.props.onSalir && <DropletButton tone="neutral" onClick={this.props.onSalir}>Ir al mapa</DropletButton>}
        </div>
      </div>
    )
  }
}
