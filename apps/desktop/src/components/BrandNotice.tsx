// Snapvere by Brendigo
import type { ReactNode } from "react";
import BrandMark from "./BrandMark";

/** Zajednički brendirani prikaz statusa i pogrešaka bez sistemskih popupova. */
export default function BrandNotice({ children, severity = "info", className = "" }: {
  children: ReactNode;
  severity?: "info" | "error";
  className?: string;
}) {
  return (
    <div role={severity === "error" ? "alert" : "status"} aria-atomic="true"
      className={`snapvere-brand-notice snapvere-brand-notice--${severity} ${className}`}>
      <BrandMark className="snapvere-brand-notice__mark" />
      <div className="snapvere-brand-notice__content">{children}</div>
    </div>
  );
}
