import { useState, useEffect } from "react";

/**
 * Devuelve flags de breakpoint reactivos al resize de la ventana.
 * @returns {{ mob: boolean, tab: boolean }}
 */
export function useWindowSize() {
  const [width, setWidth] = useState(window.innerWidth);

  useEffect(() => {
    const handler = () => setWidth(window.innerWidth);
    window.addEventListener("resize", handler);
    return () => window.removeEventListener("resize", handler);
  }, []);

  return { mob: width < 768, tab: width < 1100 };
}
