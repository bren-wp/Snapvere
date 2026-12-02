// Snapvere by Brendigo
import BrandMark from "./BrandMark";

/** Obavijest je neinteraktivna kako ne bi presretala odabir područja snimanja. */
export default function BrandToast({ message, placement = "bottom" }: {
  message: string; placement?: "top" | "bottom";
}) {
  return (
    <div role="status" aria-live="polite" aria-atomic="true"
      className={`snapvere-brand-toast snapvere-brand-toast--${placement}`}>
      <BrandMark /><span className="min-w-0">{message}</span>
    </div>
  );
}
