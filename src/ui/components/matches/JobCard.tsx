import type { ScoredJob } from "../../../shared/api.ts";
import { useFeedback } from "../../hooks/useFeedback.ts";

/** The part of the text that matched the search, marked, first occurrence. */
function Highlight({ text, query }: { text: string; query: string }) {
  if (!query) return <>{text}</>;
  const at = text.toLowerCase().indexOf(query.toLowerCase());
  if (at === -1) return <>{text}</>;
  return (
    <>
      {text.slice(0, at)}
      <mark>{text.slice(at, at + query.length)}</mark>
      {text.slice(at + query.length)}
    </>
  );
}

export function JobCard({ job, query = "" }: { job: ScoredJob; query?: string }) {
  const feedback = useFeedback();

  // The feed repeats one city in several spellings; the card shows one and
  // keeps the rest in the tooltip.
  const places = [...new Set(job.locations ?? [])];
  const where = job.remote ? "Remote" : places[0] || "location n/a";

  return (
    <article className="job">
      <div className="job-top">
        <div className={"score" + (job.score < 80 ? " mid" : "")}>{job.score}%</div>
        <div>
          <div className="job-title">
            <Highlight text={job.title} query={query} />
          </div>
          <div className="job-meta" title={places.length > 1 ? places.join(" · ") : undefined}>
            <Highlight text={job.company} query={query} /> · {where}
          </div>
        </div>
      </div>

      {job.reasons?.length ? <div className="reasons">{job.reasons.join(" · ")}</div> : null}

      {job.flags?.length ? (
        <div className="flags">
          {/* Flags arrive as machine tokens; the page shows words. */}
          {job.flags.map((flag, index) => (
            <span className="flag" key={`${flag}-${index}`}>
              {flag.replace(/_/g, " ")}
            </span>
          ))}
        </div>
      ) : null}

      <div className="job-actions">
        {job.url ? (
          <a className="ghost apply" href={job.url} target="_blank" rel="noreferrer noopener">
            Apply ↗
          </a>
        ) : null}
        <button
          type="button"
          className="ghost applied"
          onClick={() => feedback.mutate({ job, label: "applied" })}
        >
          ✓ Applied
        </button>
        <button
          type="button"
          className="ghost skipped"
          onClick={() => feedback.mutate({ job, label: "skipped" })}
        >
          ✕ Skip
        </button>
      </div>
    </article>
  );
}
