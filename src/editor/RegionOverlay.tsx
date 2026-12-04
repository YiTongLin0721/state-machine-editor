import { useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { ViewportPortal } from '@xyflow/react';
import type { Point, Region } from '../model/types';
import type { DisplayRegion } from '../region/contracts';

interface RegionBoundariesProps {
  regions: readonly DisplayRegion[];
  definitions: readonly Region[];
}

export function RegionBoundaries({ regions, definitions }: RegionBoundariesProps) {
  const labels = new Map(definitions.map(({ id, label }) => [id, label]));
  return (
    <ViewportPortal>
      {regions.map(({ regionId, bounds: { x, y, width, height } }) => (
        <div
          key={regionId}
          data-region-id={regionId}
          style={{
            position: 'absolute', left: x, top: y, width, height,
            boxSizing: 'border-box', pointerEvents: 'none',
            border: '2px dashed #64748b', color: '#334155',
          }}
        >
          <span style={{
            position: 'absolute', left: 6, bottom: '100%', fontSize: 12,
            background: '#fff', padding: '0 3px', whiteSpace: 'nowrap',
          }}>{labels.get(regionId) ?? regionId}</span>
        </div>
      ))}
    </ViewportPortal>
  );
}

export function regionAtBoundary(
  regions: readonly DisplayRegion[],
  point: Point,
  tolerance: number,
): DisplayRegion | undefined {
  const byId = new Map(regions.map((region) => [region.regionId, region]));
  function depth(region: DisplayRegion): number {
    let level = 0;
    let parent = region.parentId;
    while (parent !== undefined) {
      level += 1;
      parent = byId.get(parent)?.parentId;
    }
    return level;
  }

  return regions.filter(({ bounds: { x, y, width, height } }) => {
    const right = x + width;
    const bottom = y + height;
    return point.x >= x - tolerance && point.x <= right + tolerance &&
      point.y >= y - tolerance && point.y <= bottom + tolerance &&
      Math.min(
        Math.abs(point.x - x), Math.abs(point.x - right),
        Math.abs(point.y - y), Math.abs(point.y - bottom),
      ) <= tolerance;
  }).sort((a, b) => depth(b) - depth(a))[0];
}

interface RegionMenuProps {
  client: Point;
  collapse: boolean;
  close: () => void;
  apply: () => void;
}

export function RegionMenu({ client, collapse, close, apply }: RegionMenuProps) {
  const button = useRef<HTMLButtonElement>(null);

  useLayoutEffect(() => {
    const element = button.current!;
    const place = () => {
      const edge = 4;
      element.style.left = `${Math.max(edge, Math.min(client.x, window.innerWidth - element.offsetWidth - edge))}px`;
      element.style.top = `${Math.max(edge, Math.min(client.y, window.innerHeight - element.offsetHeight - edge))}px`;
    };
    const outside = (event: PointerEvent) => {
      if (!event.composedPath().includes(element)) close();
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close();
    };
    place();
    element.focus({ preventScroll: true });
    window.addEventListener('resize', place);
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('keydown', escape);
    return () => {
      window.removeEventListener('resize', place);
      document.removeEventListener('pointerdown', outside, true);
      document.removeEventListener('keydown', escape);
    };
  }, [client, close]);

  return createPortal(
    <button
      ref={button}
      type="button"
      onContextMenu={(event) => event.preventDefault()}
      onClick={apply}
      style={{
        position: 'fixed', zIndex: 100, padding: '7px 12px',
        maxWidth: 'calc(100vw - 8px)', background: '#fff', color: '#172033',
        border: '1px solid #64748b', borderRadius: 4,
      }}
    >{collapse ? 'Collapse Region' : 'Expand Region'}</button>,
    document.body,
  );
}
