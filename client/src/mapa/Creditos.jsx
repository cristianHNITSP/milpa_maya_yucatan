import { ExternalLinkIcon } from 'lucide-react'
import { Hoja } from '@/simdes/Ficha'
import { FirmaCicy } from '@/simdes/LogoCicy'

/**
 * Créditos de los datos y el software del mapa: la lista del mapa viejo
 * (frontend/src/components/mapBaseLayers.js, CREDITOS), con lo que usa este. NO es decorativo: la
 * atribución de OSM (ODbL), OpenTopoMap (CC-BY-SA) y Esri es OBLIGATORIA por licencia, así que el
 * botón que abre esta hoja tiene que estar siempre a la vista. `capa`: solo se ven las de la base
 * activa (las que no llevan `capa`, siempre).
 */
const CREDITOS = [
  { grupo: 'Imágenes y mapa base', items: [
    { nombre: 'Esri, Maxar, Earthstar Geographics', detalle: 'Imágenes satelitales y rótulos', url: 'https://www.esri.com/en-us/legal/terms/data-attributions', capa: ['satelite', 'clima'] },
    { nombre: 'OpenStreetMap', detalle: 'Calles, agua, costa, puentes, rótulos, puntos de interés y monumentos. Licencia ODbL', url: 'https://www.openstreetmap.org/copyright' },
    { nombre: 'OpenTopoMap', detalle: 'Mapa topográfico, licencia CC-BY-SA', url: 'https://opentopomap.org/about', capa: ['relieve'] },
    { nombre: 'OpenFreeMap', detalle: 'Tipografía de los rótulos, sin llave', url: 'https://openfreemap.org/' },
  ] },
  { grupo: 'Ciudad en 3D', items: [
    { nombre: 'Overture Maps Foundation', detalle: 'Edificios con altura real. CDLA-Permissive 2.0 / ODbL', url: 'https://overturemaps.org/', capa: ['ciudad'] },
    { nombre: 'Microsoft Global ML Building Footprints y Google Open Buildings', detalle: 'Huellas de edificio incluidas en Overture, ODbL / CC-BY 4.0', url: 'https://docs.overturemaps.org/attribution/', capa: ['ciudad'] },
  ] },
  { grupo: 'Territorio', items: [
    { nombre: 'INEGI, Marco Geoestadístico 2020', detalle: 'Límites y nombres de los municipios de Yucatán', url: 'https://www.inegi.org.mx/temas/mg/' },
    { nombre: 'INEGI, DENUE', detalle: 'Negocios y tiendas (Directorio Estadístico Nacional de Unidades Económicas)', url: 'https://www.inegi.org.mx/app/mapa/denue/' },
    { nombre: 'ESA WorldCover 2021', detalle: 'Manglar, humedales y línea de costa a 10 m. © ESA WorldCover project, datos modificados de Copernicus Sentinel (2021). CC-BY 4.0', url: 'https://esa-worldcover.org/' },
    { nombre: 'Photon (Komoot)', detalle: 'Búsqueda de lugares fuera del catálogo propio, con datos de OpenStreetMap', url: 'https://photon.komoot.io/' },
  ] },
  { grupo: 'Relieve', items: [
    { nombre: 'Terrarium (AWS Terrain Tiles)', detalle: 'Elevación para el sombreado y el 3D', url: 'https://registry.opendata.aws/terrain-tiles/' },
    { nombre: 'SRTM', detalle: 'Misión topográfica de radar (NASA/USGS)', url: 'https://www.earthdata.nasa.gov/sensors/srtm' },
  ] },
  { grupo: 'Clima y agua', items: [
    { nombre: 'NASA POWER', detalle: 'Irradiación solar, temperatura y humedad para la evapotranspiración (Penman-Monteith, FAO-56)', url: 'https://power.larc.nasa.gov/' },
    { nombre: 'ERA5 (ECMWF, Copernicus Climate Change Service)', detalle: 'Viento a 10 m para la evapotranspiración. Contiene información modificada de Copernicus (2015-2024)', url: 'https://cds.climate.copernicus.eu/datasets/reanalysis-era5-single-levels' },
    { nombre: 'Open-Meteo', detalle: 'Consulta del histórico de ERA5, CC-BY 4.0', url: 'https://open-meteo.com/' },
    { nombre: 'CHIRPS v2.0 (Climate Hazards Center, UC Santa Barbara)', detalle: 'Lluvia mensual por municipio, 2015-2024', url: 'https://www.chc.ucsb.edu/data/chirps' },
    { nombre: 'CONAGUA', detalle: 'Nivel freático, interpolado de mediciones de pozos cercanos', url: 'https://www.gob.mx/conagua' },
    { nombre: 'Prototipo de Suministro de Agua para la Milpa Maya', detalle: 'Informe de Tercera Etapa, CICY' },
  ] },
  { grupo: 'Software libre', items: [
    { nombre: 'MapLibre GL JS', detalle: 'Motor de mapas, licencia BSD-3', url: 'https://maplibre.org/' },
    { nombre: 'Leaflet', detalle: 'El mapa básico, para navegadores sin aceleración gráfica. Licencia BSD-2', url: 'https://leafletjs.com/' },
    { nombre: 'PMTiles', detalle: 'Teselas en un solo archivo, para uso sin conexión', url: 'https://docs.protomaps.com/pmtiles/' },
    { nombre: 'three.js', detalle: 'Los puentes en 3D, licencia MIT', url: 'https://threejs.org/' },
  ] },
]

export function Creditos({ abierta, onCerrar, base }) {
  return (
    <Hoja abierta={abierta} onCerrar={onCerrar} titulo="Créditos del mapa" nota="El mapa se construye con datos abiertos y software libre. Gracias a quienes los publican.">
      <div className="grid gap-5 p-4">
        <FirmaCicy className="rounded-2xl border bg-card p-3" texto="SIMDES se desarrolló en la" />
        {CREDITOS.map((g) => {
          const items = g.items.filter((c) => !base || !c.capa || c.capa.includes(base)) // sin base (Acerca de): todos
          if (!items.length) return null
          return (
            <section key={g.grupo} className="grid gap-2">
              <h3 className="px-1 font-medium text-muted-foreground text-xs">{g.grupo}</h3>
              <ul className="divide-y overflow-hidden rounded-2xl border bg-card">
                {items.map((c) => {
                  const cuerpo = (<>
                    <span className="min-w-0 flex-1"><b className="block font-medium text-sm">{c.nombre}</b><small className="block text-pretty text-muted-foreground text-xs">{c.detalle}</small></span>
                    {c.url && <ExternalLinkIcon aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground" />}
                  </>)
                  return (
                    <li key={c.nombre}>
                      {c.url
                        ? <a href={c.url} target="_blank" rel="noopener noreferrer" aria-label={`${c.nombre}, abre su página`} className="flex items-start gap-3 px-3.5 py-3 transition-colors hover:bg-accent active:bg-accent">{cuerpo}</a>
                        : <div className="flex items-start gap-3 px-3.5 py-3">{cuerpo}</div>}
                    </li>
                  )
                })}
              </ul>
            </section>
          )
        })}
      </div>
    </Hoja>
  )
}
