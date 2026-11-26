export class SingleFlightGroup<T> {
  private readonly inflight = new Map<string, Promise<T>>();

  public run(key: string, work: () => Promise<T>): Promise<T> {
    const existing = this.inflight.get(key);
    if (existing !== undefined) {
      return existing;
    }
    const promise = work().finally(() => {
      this.inflight.delete(key);
    });
    this.inflight.set(key, promise);
    return promise;
  }

  public size(): number {
    return this.inflight.size;
  }
}
