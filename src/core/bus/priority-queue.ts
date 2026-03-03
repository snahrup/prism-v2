/**
 * Priority queue with O(log n) insertion via binary search.
 * Items are dequeued in ascending priority order (0 = critical = first out).
 */
export class PriorityQueue<T extends { priority: number }> {
  private _items: T[] = [];

  /** Insert an item in priority-sorted position using binary search */
  enqueue(item: T): void {
    const idx = this._findInsertIndex(item.priority);
    this._items.splice(idx, 0, item);
  }

  /** Remove and return the highest-priority (lowest number) item */
  dequeue(): T | undefined {
    return this._items.shift();
  }

  /** Peek at the highest-priority item without removing it */
  peek(): T | undefined {
    return this._items[0];
  }

  /** Number of items in the queue */
  get size(): number {
    return this._items.length;
  }

  /** Whether the queue is empty */
  get isEmpty(): boolean {
    return this._items.length === 0;
  }

  /** Remove all items */
  clear(): void {
    this._items = [];
  }

  /**
   * Binary search to find the correct insertion index.
   * Maintains ascending order by priority value.
   * Equal priorities are inserted at the end of their group (FIFO within same priority).
   */
  private _findInsertIndex(priority: number): number {
    let lo = 0;
    let hi = this._items.length;

    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (this._items[mid].priority <= priority) {
        lo = mid + 1;
      } else {
        hi = mid;
      }
    }

    return lo;
  }
}
