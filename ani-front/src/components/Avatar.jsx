import { assetUrl } from "../api";
import { statusOf } from "../status";

// Круглий аватар; якщо передано status — з кольоровою точкою статусу
export default function Avatar({ url, size = 40, status, name = "" }) {
  const src = assetUrl(url);
  return (
    <span className="av" style={{ width: size, height: size, flex: `0 0 ${size}px` }}>
      {src ? <img src={src} alt={name} /> : <span className="av-ph">{(name || "?").slice(0, 1).toUpperCase()}</span>}
      {status && <i className="av-dot" style={{ background: statusOf(status).color, width: Math.max(10, size / 5), height: Math.max(10, size / 5) }} />}
    </span>
  );
}
