// Prueba de mesa del reescalado bilineal de `_superficieDoselSinCache`
// (utils/doselSuperficie.js). Se ejecuta con `node` a secas, sin navegador y
// sin dependencias:
//
//     node src/utils/__pruebas__/reescalado_dosel.check.mjs
//
// Réplica exacta del indexado, no un import: el módulo real depende de
// pmtiles y de APIs del navegador, y lo que hay que blindar aquí es solo la
// aritmética del muestreo.
//
// Existe porque ya cazó un fallo real: escrito como `(px)/factor - 0.5` en
// vez de `(px + 0.5)/factor - 0.5`, el reescalado queda desplazado medio
// pixel y, con `factor = 1` (la mayoría de las teselas, las que NO hay que
// ampliar), deja de ser la identidad — mezcla cada pixel con su vecino al
// 50 %. O sea desenfocaba el dosel entero, no solo el ampliado.
function reescalar(origen, anchoAnc, altoAnc, salida, factor, subX, subY) {
  const muestra = (ax, ay) => {
    const cx = ax < 0 ? 0 : (ax > anchoAnc - 1 ? anchoAnc - 1 : ax);
    const cy = ay < 0 ? 0 : (ay > altoAnc - 1 ? altoAnc - 1 : ay);
    return origen[cy * anchoAnc + cx];
  };
  const out = new Float64Array(salida * salida);
  for (let py = 0; py < salida; py++) {
    const fy = (subY * salida + py + 0.5) / factor - 0.5, y0 = Math.floor(fy), ty = fy - y0;
    for (let px = 0; px < salida; px++) {
      const fx = (subX * salida + px + 0.5) / factor - 0.5, x0 = Math.floor(fx), tx = fx - x0;
      const a = muestra(x0, y0), b = muestra(x0+1, y0), c = muestra(x0, y0+1), d = muestra(x0+1, y0+1);
      out[py*salida+px] = (a*(1-tx)+b*tx)*(1-ty) + (c*(1-tx)+d*tx)*ty;
    }
  }
  return out;
}
// 1) factor 1 debe devolver el original exacto
const N=8, orig=new Float64Array(N*N);
for(let i=0;i<N*N;i++) orig[i]=(i*7)%23;
const id=reescalar(orig,N,N,N,1,0,0);
let maxErr=0; for(let i=0;i<N*N;i++) maxErr=Math.max(maxErr,Math.abs(id[i]-orig[i]));
console.log('factor=1 idéntico al original? maxErr =', maxErr.toFixed(12), maxErr<1e-9?'OK':'FALLA');

// 2) rampa lineal: bilineal debe reproducirla sin escalones ni sesgo
const M=4, rampa=new Float64Array(M*M);
for(let y=0;y<M;y++)for(let x=0;x<M;x++) rampa[y*M+x]=x*10;
const up=reescalar(rampa,M,M,16,4,0,0);
const fila=[...up.slice(0,16)].map(v=>v.toFixed(1));
console.log('rampa 0..30 ampliada x4:', fila.join(' '));
let saltos=0; for(let i=1;i<16;i++) if (Math.abs(up[i]-up[i-1])>3.5) saltos++;
console.log('saltos bruscos (escalones):', saltos, saltos===0?'OK: continua':'FALLA');

// 3) rango: nada fuera de [min,max] del origen
const mn=Math.min(...rampa), mx=Math.max(...rampa);
const fueraRango=[...up].filter(v=>v<mn-1e-9||v>mx+1e-9).length;
console.log('valores fuera del rango del origen:', fueraRango, fueraRango===0?'OK':'FALLA');

// 4) sub-teselas: las 4 sub-teselas de factor 2 deben cubrir todo sin huecos
const vistos=new Set();
for (const [sx,sy] of [[0,0],[1,0],[0,1],[1,1]]) {
  const t=reescalar(rampa,M,M,4,2,sx,sy);
  for(const v of t) vistos.add(v.toFixed(3));
}
console.log('sub-teselas factor=2: valores distintos cubiertos =', vistos.size, vistos.size>=M?'OK':'FALLA');
