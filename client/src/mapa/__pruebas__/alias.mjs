export async function resolve(spec, ctx, next) {
  if (spec === '@/lib/preferencias') return { url: new URL('./stub-preferencias.mjs', import.meta.url).href, shortCircuit: true }
  return next(spec, ctx)
}
