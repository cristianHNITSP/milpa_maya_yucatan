import { SideContent } from "./SideContent";

export function MobDrawer({ open, close, page, go }) {
  return (
    <>
      {open && <div className="ion-overlay" onClick={close} />}
      <nav className={`nav-drawer${open ? " open" : ""}`}>
        <SideContent page={page} go={go} />
      </nav>
    </>
  );
}
