import { T } from "../../tokens/theme";
import { SideContent } from "./SideContent";

export function DesktopSide({ page, go }) {
  return (
    <aside style={{ width: 210, background: T.surf, borderRight: `1px solid ${T.border}`, display: "flex", flexDirection: "column", height: "100%", flexShrink: 0 }}>
      <SideContent page={page} go={go} />
    </aside>
  );
}
