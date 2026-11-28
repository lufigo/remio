export type Job = { name: string; everyMs: number; run: () => Promise<void> };

/** In-process scheduler: runs each job now and then every `everyMs`, never overlapping itself. Returns stop(). */
export function startJobs(jobs: Job[], log: { warn: (o: object, m: string) => void }) {
  const timers = jobs.map((j) => {
    let running = false;
    const tick = async () => {
      if (running) return;
      running = true;
      try { await j.run(); } catch (e) { log.warn({ job: j.name, err: (e as Error).message }, "job failed"); } finally { running = false; }
    };
    void tick();
    return setInterval(tick, j.everyMs).unref();
  });
  return () => timers.forEach(clearInterval);
}
