import { useEffect } from "react";
import { Check } from "lucide-react";
import { T } from "../../tokens/theme";

export function Toast({ msg, icon, onDone }) {
  useEffect(() => {
    const t = setTimeout(onDone, 2600);
    return () => clearTimeout(t);
  }, []);

  return (
    <div className="toast">
      {icon || <Check size={16} color={T.success} />}
      {msg}
    </div>
  );
}
