import { useCallback, useEffect, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import type { RunDone } from "../../shared/api.ts";
import { afterRun } from "../state/queries.ts";
import { useResultsStore } from "../state/results.ts";
import { useRunStore } from "../state/run.ts";

/**
 * Starts a run and follows it to the end.
 *
 * The stream is not modelled as a query: it is a child process with one
 * consumer, no cache and a result that arrives once. Every finished run
 * invalidates the same four reads.
 */
export function useRunStream() {
  const queryClient = useQueryClient();
  const start = useRunStore((state) => state.start);
  const log = useRunStore((state) => state.log);
  const finish = useRunStore((state) => state.finish);
  const fail = useRunStore((state) => state.fail);
  const status = useRunStore((state) => state.status);
  const active = useRef<EventSource | null>(null);

  useEffect(
    () => () => {
      active.current?.close();
      active.current = null;
    },
    [],
  );

  const run = useCallback(
    (url: string, label: string, describe: (done: RunDone) => string) => {
      // A second run is refused by the server; do not open a stream for it.
      if (useRunStore.getState().status === "running") return;
      start(label);

      const source = new EventSource(url);
      active.current = source;
      let finished = false;

      let stopping = false;
      const stopped = (done: RunDone) => stopping && done.code !== 0;

      source.addEventListener("log", (event) => {
        const { text } = JSON.parse((event as MessageEvent).data) as { text: string };
        const last = text.trim().split("\n").filter(Boolean).pop();
        if (last) log(last.replace(/^\s*/, ""));
      });

      source.addEventListener("done", (event) => {
        finished = true;
        source.close();
        active.current = null;
        const done = JSON.parse((event as MessageEvent).data) as RunDone;
        finish(describe(done), done.summary ?? null, done.code !== 0 && !stopped(done));
        useResultsStore.getState().clear();
        for (const key of afterRun) {
          void queryClient.invalidateQueries({ queryKey: key });
        }
      });

      source.onerror = () => {
        if (finished) return;
        source.close();
        active.current = null;
        fail("Connection lost — try again.");
      };
    },
    [start, log, finish, fail, queryClient],
  );

  /**
   * Stops the run. The engine aborts at its next checkpoint, so the stream is
   * closed now and the partial writes are read back shortly after.
   */
  const cancel = useCallback(() => {
    const source = active.current as
      | (EventSource & { stop?: () => void })
      | null;
    if (!source) return;
    // Ask the engine to stop and keep listening: the run ends when its abort
    // lands, and the page must not be free to start another run before then.
    source.stop?.();
    useRunStore.setState({ label: "Stopping…" });
  }, []);

  return { run, status, cancel };
}
