export function folderCapacity(width: number) {
  return Math.max(1, Math.floor((width + 16) / 186));
}

export function rangeSelection(ids: string[], anchor: string, target: string) {
  const start = ids.indexOf(anchor);
  const end = ids.indexOf(target);
  if (start < 0 || end < 0) return [target];
  return ids.slice(Math.min(start, end), Math.max(start, end) + 1);
}

export function reorderItems<T extends { id: string }>(items: T[], from: string, to: string, placeAfter?: boolean) {
  const movingIndex = items.findIndex((item) => item.id === from);
  const targetIndex = items.findIndex((item) => item.id === to);
  if (movingIndex < 0 || targetIndex < 0 || from === to) return items;
  const moving = items[movingIndex];
  if (!moving) return items;
  const result = items.filter((item) => item.id !== from);
  const at = result.findIndex((item) => item.id === to);
  // Move forward: land after the target. Move backward: land before it.
  // Either way the dragged card takes the target's place in one drop.
  const after = placeAfter ?? movingIndex < targetIndex;
  const index = at < 0 ? result.length : at + (after ? 1 : 0);
  result.splice(index, 0, moving);
  return result;
}

/** Rebuild a full list so the given visible items fill their old slots in the new order.
    This keeps a sorted view stable when the drive switches to custom order. */
export function applyVisibleOrder<T extends { id: string }>(full: T[], visible: T[]): T[] {
  if (!visible.length) return full;
  const visibleIds = new Set(visible.map((item) => item.id));
  const slots: number[] = [];
  full.forEach((item, index) => { if (visibleIds.has(item.id)) slots.push(index); });
  if (slots.length !== visible.length) return full;
  const next = full.slice();
  slots.forEach((slot, index) => {
    const item = visible[index];
    if (item) next[slot] = item;
  });
  return next;
}