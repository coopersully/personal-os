export function LogoMark({ compact = false }: { compact?: boolean }) {
  return (
    <img alt="" className={`logo-mark${compact ? " logo-mark--compact" : ""}`} src="/icon.svg" />
  );
}
