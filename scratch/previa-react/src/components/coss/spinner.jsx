import { Loader2Icon } from "lucide-react";
import { cn } from "@/lib/utils";

export function Spinner(
  {
    className,
    ...props
  }
) {
  return (
    <Loader2Icon
      aria-label="Cargando"
      className={cn("animate-spin", className)}
      role="status"
      {...props}
    />
  );
}
