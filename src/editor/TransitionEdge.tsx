import { createContext, useContext, useRef, type PointerEvent } from 'react';
import { BaseEdge, EdgeLabelRenderer, type EdgeProps } from '@xyflow/react';
import type { Point } from '../model/types';
import type { CanvasEdge } from './flowAdapter';

export const WaypointControls = createContext<{
  displayId: string;
  selectedIndex?: number;
  select: (index: number) => void;
  begin: (index: number, pointerId: number, client: Point) => boolean;
  move: (pointerId: number, client: Point) => void;
  finish: (pointerId: number, client?: Point) => void;
} | null>(null);

export function TransitionEdge({ id, data, markerEnd, style }: EdgeProps<CanvasEdge>) {
  const controls = useContext(WaypointControls);
  if (!data) return null;

  return (
    <>
      <BaseEdge id={id} path={data.path} markerEnd={markerEnd} style={style} interactionWidth={14} />
      {controls?.displayId === id && data.route.waypoints.length > 0 &&
        (data.route.mode === 'manual' || !data.route.stale) && (
        <EdgeLabelRenderer>
          {data.points.slice(1, -1).map((point, index) => (
            <WaypointButton key={index} point={point} index={index} controls={controls} />
          ))}
        </EdgeLabelRenderer>
      )}
    </>
  );
}

function WaypointButton({ point, index, controls }: {
  point: Point;
  index: number;
  controls: NonNullable<React.ContextType<typeof WaypointControls>>;
}) {
  const pointer = useRef<number | null>(null);

  function stop(event: PointerEvent<HTMLButtonElement>, commit: boolean) {
    if (pointer.current !== event.pointerId) return;
    event.stopPropagation();
    pointer.current = null;
    controls.finish(event.pointerId, commit ? { x: event.clientX, y: event.clientY } : undefined);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  }

  return (
    <button
      type="button"
      className="nopan nodrag nowheel"
      aria-label={`Waypoint ${index + 1}`}
      aria-pressed={controls.selectedIndex === index}
      onClick={(event) => {
        event.stopPropagation();
        if (event.detail === 0) controls.select(index);
      }}
      onDoubleClick={(event) => event.stopPropagation()}
      onPointerDown={(event) => {
        event.stopPropagation();
        if (event.button !== 0 || pointer.current !== null) return;
        if (!controls.begin(index, event.pointerId, { x: event.clientX, y: event.clientY })) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        pointer.current = event.pointerId;
      }}
      onPointerMove={(event) => {
        if (pointer.current !== event.pointerId) return;
        event.stopPropagation();
        controls.move(event.pointerId, { x: event.clientX, y: event.clientY });
      }}
      onPointerUp={(event) => stop(event, true)}
      onPointerCancel={(event) => stop(event, false)}
      onLostPointerCapture={(event) => stop(event, false)}
      style={{
        position: 'absolute',
        left: point.x,
        top: point.y,
        transform: 'translate(-50%, -50%)',
        pointerEvents: 'all',
        touchAction: 'none',
        cursor: 'grab',
        width: 12,
        height: 12,
        padding: 0,
        border: '2px solid #1d4ed8',
        borderRadius: '50%',
        background: controls.selectedIndex === index ? '#2563eb' : '#fff',
      }}
    />
  );
}
