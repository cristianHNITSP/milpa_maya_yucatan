"use client";;
import { motion, useInView, useMotionValue, useReducedMotion, useSpring, useTransform } from "motion/react";
import { useEffect, useRef } from "react";
import { cn } from "@/lib/utils";
import { resortes } from "@/lib/resortes";

// SIMDES: la cera toma los colores de la milpa (hoja, oro, agua, maíz, tierra).
const palette = ["--chart-1", "--oro", "--agua", "--chart-3", "--chart-4"];
const c = (n) => `var(${palette[n - 1]})`;

// SIMDES (pedido del usuario): la cera se mueve SIEMPRE, pero con menos efectos: 4 manchas en vez de 7, más
// lentas, y sin el filtro goo (desenfoque + umbral que se repintaba cada cuadro: sin GPU costaba la mitad de los
// cuadros de Mi resumen). Cada mancha es un degradado radial de orilla suave: solo se mueve con transform.
const defaultBlobs = [
  { size: 46, color: c(2), x: [16, 40, 28, 10], y: [30, 58, 80, 52], duration: 25 },
  { size: 40, color: c(1), x: [82, 60, 72, 92], y: [24, 50, 78, 50], duration: 21 },
  { size: 30, color: c(3), x: [50, 66, 38, 30], y: [12, 38, 44, 18], duration: 17 },
  { size: 36, color: c(4), x: [36, 20, 54, 62], y: [88, 62, 52, 80], duration: 27 },
];
const blanda = (color) => `radial-gradient(circle closest-side, ${color} 0 55%, color-mix(in srgb, ${color} 55%, transparent) 78%, transparent)`;

const LEG = "cubic-bezier(0.37, 0, 0.63, 1)";

function Blob({
  blob,
  running
}) {
  const ref = useRef(null);
  const anim = useRef(null);
  const reduce = useReducedMotion();
  const { x, y, duration } = blob;
  const path = x.map((v, i) => `${v},${y[i] ?? y[0]}`).join(" ");

  useEffect(() => {
    const el = ref.current;
    if (!el || reduce) return;
    const points = path.split(" ").map((p) => p.split(",").map(Number));
    const frames = [...points, points[0]].map(([px, py]) => ({ transform: `translate(${px}%, ${py}%)`, easing: LEG }));
    anim.current = el.animate(frames, { duration: duration * 1000, iterations: Number.POSITIVE_INFINITY });
    return () => {
      anim.current?.cancel();
      anim.current = null;
    };
  }, [path, duration, reduce]);

  useEffect(() => {
    if (running) anim.current?.play();
    else anim.current?.pause();
  }, [running]);

  return (
    <div className="absolute inset-0" ref={ref} style={{ transform: `translate(${x[0]}%, ${y[0]}%)` }}>
      <motion.div
        animate={{ scale: 1 }}
        className="absolute top-0 left-0 aspect-square -translate-x-1/2 -translate-y-1/2 rounded-full"
        initial={reduce ? false : { scale: 0 }}
        style={{ width: `${blob.size}%`, background: blanda(blob.color) }}
        transition={resortes.gota}
      />
    </div>
  );
}

export function LavaLamp({
  blobs = defaultBlobs,
  followPointer = true,
  pointerColor = c(3),
  intensity = 0.85,
  className,
  children,
  onPointerMove,
  onPointerLeave,
  ...props
}) {
  const ref = useRef(null);
  const inView = useInView(ref);
  const reduce = useReducedMotion();

  const px = useMotionValue(0);
  const py = useMotionValue(0);
  const present = useMotionValue(0);
  const sx = useSpring(px, { stiffness: 38, damping: 14, mass: 1.2 });
  const sy = useSpring(py, { stiffness: 38, damping: 14, mass: 1.2 });
  const swell = useSpring(present, { stiffness: 120, damping: 20 });
  const scale = useTransform(swell, [0, 1], [0.3, 1]);
  const opacity = useTransform(swell, [0, 0.25], [0, 1]);

  const handleMove = (e) => {
    onPointerMove?.(e);
    if (!followPointer || reduce || e.pointerType === "touch") return;
    const r = e.currentTarget.getBoundingClientRect();
    if (present.get() === 0) {
      sx.jump(e.clientX - r.left);
      sy.jump(e.clientY - r.top);
    }
    px.set(e.clientX - r.left);
    py.set(e.clientY - r.top);
    present.set(1);
  };

  const handleLeave = (e) => {
    onPointerLeave?.(e);
    present.set(0);
  };

  return (
    <div
      className={cn("relative isolate overflow-hidden", className)}
      onPointerLeave={handleLeave}
      onPointerMove={handleMove}
      ref={ref}
      {...props}
    >
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 -z-10"
        style={{ opacity: intensity }}
      >
        {blobs.map((b, i) => (
          <Blob blob={b} key={i} running={inView} />
        ))}
        {followPointer && (
          <motion.div
            className="absolute top-0 left-0 -mt-[8%] -ml-[8%] aspect-square w-[16%] rounded-full"
            style={{ x: sx, y: sy, scale, opacity, background: blanda(pointerColor) }}
          />
        )}
      </div>
      {children}
    </div>
  );
}
