/** DC Energy lockup. `clear` uses the mark with no background. */
import { publicAssetUrl } from "@/lib/config";

const SRC = publicAssetUrl("dc-energy-logo.png");
const SRC_CLEAR = publicAssetUrl("dc-energy-logo-clear.png");

export function BrandLogo({ height = 52, clear = false, className = "" }: { height?: number; clear?: boolean; className?: string }) {
  return (
    <span className="logo-live" style={{ height }}>
      <img
        className={`brand-lockup ${clear ? "clear" : ""} ${className}`.trim()}
        src={clear ? SRC_CLEAR : SRC}
        alt="DC Energy"
        style={{ height }}
      />
    </span>
  );
}
