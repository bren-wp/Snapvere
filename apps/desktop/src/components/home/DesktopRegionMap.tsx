// Snapvere by Brendigo
import { useRef, useState, type PointerEvent } from "react";
import { desktopDragRegion, desktopPointer, type DesktopPoint, type DesktopRegion } from "../../lib/desktopRegion";
import type { MonitorInfo } from "../../lib/types";

type Drag = { id: number; start: DesktopPoint };

export default function DesktopRegionMap({ bounds, monitors, selection, label, instruction, disabled, onSelect }: {
  bounds: DesktopRegion;
  monitors: MonitorInfo[];
  selection: DesktopRegion | null;
  label: string;
  instruction: string;
  disabled: boolean;
  onSelect: (region: DesktopRegion) => void;
}) {
  const drag = useRef<Drag | null>(null);
  const [preview, setPreview] = useState<DesktopRegion | null>(null);
  const active = preview ?? selection;
  function point(event: PointerEvent<SVGSVGElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    return desktopPointer(bounds, { x: rect.left, y: rect.top, width: rect.width, height: rect.height },
      { x: event.clientX, y: event.clientY });
  }
  function cancel(id: number) {
    if (drag.current?.id !== id) return;
    drag.current = null;
    setPreview(null);
  }
  return (
    <div className="mt-2">
      <p className="mb-1 text-xs text-muted">{instruction}</p>
      {/* Only monitor geometry, never a captured desktop image. The numeric
          fields remain the accessible keyboard alternative. */}
      <svg role="img" aria-label={label} viewBox={`0 0 ${bounds.width} ${bounds.height}`}
        preserveAspectRatio="xMidYMid meet"
        className="block h-40 w-full touch-none cursor-crosshair rounded-md bg-elevated"
        onPointerDown={event => {
          if (disabled || !event.isPrimary || event.button !== 0 || drag.current) return;
          const start = point(event);
          if (!start) return;
          event.preventDefault();
          event.currentTarget.setPointerCapture(event.pointerId);
          drag.current = { id: event.pointerId, start };
          setPreview(desktopDragRegion(start, start));
        }}
        onPointerMove={event => {
          const current = drag.current;
          if (!current || current.id !== event.pointerId) return;
          const end = point(event);
          if (end) setPreview(desktopDragRegion(current.start, end));
        }}
        onPointerUp={event => {
          const current = drag.current;
          if (!current || current.id !== event.pointerId) return;
          const end = point(event);
          cancel(event.pointerId);
          if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
          if (end && !disabled) {
            const region = desktopDragRegion(current.start, end);
            if (region.width > 0 && region.height > 0) onSelect(region);
          }
        }}
        onPointerCancel={event => cancel(event.pointerId)}
        onLostPointerCapture={event => cancel(event.pointerId)}>
        {monitors.map(monitor => (
          <g key={monitor.id} pointerEvents="none">
            <rect x={monitor.x - bounds.x} y={monitor.y - bounds.y} width={monitor.width} height={monitor.height}
              fill="currentColor" fillOpacity={0.08} stroke="currentColor" strokeOpacity={0.55}
              strokeWidth={1} vectorEffect="non-scaling-stroke" />
          </g>
        ))}
        {active && <rect x={active.x - bounds.x} y={active.y - bounds.y} width={active.width} height={active.height}
          fill="#8b5cf6" fillOpacity={0.24} stroke="#8b5cf6" strokeWidth={2}
          vectorEffect="non-scaling-stroke" pointerEvents="none" />}
      </svg>
    </div>
  );
}
