export interface DisplayWorkArea {
  id: number;
  workArea: {
    x: number;
    y: number;
    width: number;
    height: number;
  };
  isPrimary?: boolean;
}

export interface MascotPlacement {
  x: number;
  y: number;
  displayId: number;
}

/**
 * Picks the best matching display for a requested position / remembered displayId
 * and clamps the window strictly inside that display's visible workArea so the
 * Genie can never be dragged off-screen or trapped in a dead multi-monitor void.
 */
export function resolveSafeMascotPlacement(
  requested: { x: number; y: number; displayId?: number } | null,
  windowWidth: number,
  windowHeight: number,
  displays: DisplayWorkArea[],
  margin = 8
): MascotPlacement {
  if (displays.length === 0) {
    return { x: Math.max(0, requested?.x ?? 100), y: Math.max(0, requested?.y ?? 100), displayId: 0 };
  }

  const primary = displays.find((d) => d.isPrimary) ?? displays[0];

  // Default placement: bottom-right of primary monitor
  if (!requested) {
    const wa = primary.workArea;
    return {
      x: Math.max(wa.x + margin, wa.x + wa.width - windowWidth - 28),
      y: Math.max(wa.y + margin, wa.y + wa.height - windowHeight - 20),
      displayId: primary.id,
    };
  }

  // 1. Prefer display containing the window's center point (handles cross-monitor dragging smoothly)
  const centerX = requested.x + windowWidth / 2;
  const centerY = requested.y + windowHeight / 2;

  let target = displays.find(
    (d) =>
      centerX >= d.workArea.x &&
      centerX <= d.workArea.x + d.workArea.width &&
      centerY >= d.workArea.y &&
      centerY <= d.workArea.y + d.workArea.height
  );

  // 2. Otherwise prefer the remembered displayId if that monitor is still connected
  if (!target && requested.displayId !== undefined) {
    target = displays.find((d) => d.id === requested.displayId);
  }

  // 3. Otherwise pick the closest connected display by Manhattan distance to workArea
  if (!target) {
    let bestDist = Infinity;
    for (const d of displays) {
      const clampedCx = Math.max(d.workArea.x, Math.min(d.workArea.x + d.workArea.width, centerX));
      const clampedCy = Math.max(d.workArea.y, Math.min(d.workArea.y + d.workArea.height, centerY));
      const dist = Math.hypot(centerX - clampedCx, centerY - clampedCy);
      if (dist < bestDist) {
        bestDist = dist;
        target = d;
      }
    }
  }

  const chosen = target ?? primary;
  const wa = chosen.workArea;

  // Keep mascot 100% accessible inside the chosen display's workArea
  const minX = wa.x;
  const maxX = Math.max(wa.x, wa.x + wa.width - windowWidth);
  const minY = wa.y;
  const maxY = Math.max(wa.y, wa.y + wa.height - windowHeight);

  return {
    x: Math.round(Math.max(minX, Math.min(maxX, requested.x))),
    y: Math.round(Math.max(minY, Math.min(maxY, requested.y))),
    displayId: chosen.id,
  };
}
