export function NavIco({ children, bg }) {
  return (
    <div style={{
      width: 36, height: 36, borderRadius: 10, background: bg,
      display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0,
    }}>
      {children}
    </div>
  );
}
