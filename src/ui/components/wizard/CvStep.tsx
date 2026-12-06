import { useState, type DragEvent, type ChangeEvent, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "../../api/client.ts";
import { useBusy } from "../../hooks/useBusy.ts";
import { useCvUpload } from "../../hooks/useProfileMutations.ts";
import { usePrivacyStore } from "../../state/privacy.ts";
import { keys } from "../../state/queries.ts";
import { useDebugStore } from "../../state/debug.ts";
import { ProgressPanel } from "../ProgressPanel.tsx";

const ACCEPT = ".pdf,.docx,.md,.markdown";

/** One model call, so the panel ends when the profile is saved. */
const CV_STEPS = [
  "Analyzing your file",
  "Understanding your experience",
  "Saving your profile",
];

export function CvStep() {
  const state = useQuery({ queryKey: keys.state, queryFn: api.getState });
  const { mutation: upload, cancel } = useCvUpload();
  const busy = useBusy();
  const openPrivacy = usePrivacyStore((store) => store.open);
  const [over, setOver] = useState(false);
  const debug = useDebugStore((store) => store.debug);

  const profile = state.data?.profile;
  const dropTitle = upload.isPending
    ? "Analyzing your CV…"
    : profile
      ? (profile.cvFile ?? "CV loaded")
      : "Drop your CV here, or click to choose";

  // A run or another profile write is in flight: the file input is disabled,
  // and a drop must be ignored too, or the server answers "a run is in progress".
  const locked = busy && !upload.isPending;

  const send = (file: File | undefined) => {
    if (!file || busy) return;
    upload.mutate(file);
  };

  const onDrop = (event: DragEvent) => {
    event.preventDefault();
    setOver(false);
    if (locked) return;
    send(event.dataTransfer.files[0]);
  };

  const onChoose = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    // Let the same file be chosen again after a failed read.
    event.target.value = "";
    send(file);
  };

  let status: ReactNode = null;
  if (upload.isPending) {
    status = (
      <>
        <span className="spinner" /> <span className="note-text">{upload.variables?.name}</span>
      </>
    );
  } else if (upload.isError) {
    status =
      (upload.error as Error).name === "AbortError"
        ? "Stopped. Your previous CV and plan are unchanged."
        : (upload.error as Error).message || "could not read that file";
  } else if (upload.data) {
    status = `CV analyzed · ${upload.data.profile.years} years, ${upload.data.profile.managementYears} in management`;
  } else if (profile) {
    status = `${profile.years} years experience · ${profile.managementYears} in management · ${profile.stack} technologies`;
  }

  return (
    <div className="step">
      <h2>Your CV</h2>
      <label
        id="drop"
        className={`drop${profile ? " done" : ""}${over ? " over" : ""}${
          upload.isPending ? " busy" : locked ? " locked" : ""
        }`}
        htmlFor="cv"
        aria-disabled={locked}
        onDragEnter={(event) => {
          event.preventDefault();
          if (!locked) setOver(true);
        }}
        onDragOver={(event) => {
          event.preventDefault();
          if (!locked) setOver(true);
        }}
        onDragLeave={(event) => {
          event.preventDefault();
          setOver(false);
        }}
        onDrop={onDrop}
      >
        <input
          id="cv"
          type="file"
          accept={ACCEPT}
          disabled={busy}
          onChange={onChoose}
        />
        <strong id="dropTitle">{dropTitle}</strong>
        <span className="muted">PDF, DOCX or Markdown</span>
      </label>
      {upload.isError ? (
        <p id="cvStatus" className="note bad">
          {status}
        </p>
      ) : debug ? (
        <p id="cvStatus" className="note">
          {status}
        </p>
      ) : upload.data ? (
        <p id="cvStatus" className="note">
          CV ready
        </p>
      ) : null}
      <ProgressPanel
        open={upload.isPending}
        title="AI is analyzing your CV"
        steps={CV_STEPS}
        note={upload.variables?.name}
        foot="This usually takes less than a minute. Stop leaves your current CV in place."
        intervalMs={9_000}
        onStop={cancel}
      />
      <p className="note privacy-note">
        Your CV stays in this browser. Reading it sends the text to the model
        provider.{" "}
        <button type="button" className="text-button" onClick={openPrivacy}>
          Privacy
        </button>
      </p>
    </div>
  );
}
