export class TaskQueue {
  private readonly concurrency: number;
  private readonly pending: Array<() => void> = [];
  private activeCount = 0;
  private readonly inflight = new Map<string, Promise<unknown>>();

  public constructor(concurrency: number) {
    this.concurrency = Math.max(1, concurrency);
  }

  public async run<T>(key: string, task: () => Promise<T>): Promise<T> {
    const existing = this.inflight.get(key);
    if (existing) {
      return existing as Promise<T>;
    }

    const wrappedTask = this.enqueue(async () => {
      try {
        return await task();
      } finally {
        this.inflight.delete(key);
      }
    });

    this.inflight.set(key, wrappedTask);
    return wrappedTask;
  }

  private async enqueue<T>(task: () => Promise<T>): Promise<T> {
    if (this.activeCount >= this.concurrency) {
      await new Promise<void>((resolve) => this.pending.push(resolve));
    }

    this.activeCount += 1;
    try {
      return await task();
    } finally {
      this.activeCount -= 1;
      const next = this.pending.shift();
      next?.();
    }
  }
}

