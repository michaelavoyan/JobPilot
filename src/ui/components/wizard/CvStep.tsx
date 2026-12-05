import { useState, type DragEvent, type ChangeEvent, type ReactNode } from "react";
import { useIsMutating, useQuery } from "@tanstack/react-query";
import { api } from "../../api/client.ts";
import { useCvUpload } from "../../hooks/useProfileMutations.ts";
import { usePrivacyStore } from "../../state/privacy.ts";
import { keys } from "../../state/queries.ts";
import { useDebugStore } from "../../state/debug.ts";
import { ProgressPanel } from "../ProgressPanel.tsx";

const ACCEPT = ".pdf,.docx,.md,.markdown";

/** The upload runs three model calls; say which one is running. */
const CV_STEPS = [
  "Reading the file and its text",
  "Extracting titles, years, management scope and stack",
  "Planning the target, tracks and exclusions from the CV",
  "Saving the plan and refreshing the page",
];

export function CvStep() {
  const state = useQuery({ queryKey: keys.state, queryFn: api.getState });
  const upload = useCvUpload();
  const busy = useIsMutating({ mutationKey: ["profile"] }) > 0;
  const openPrivacy = usePrivacyStore((store) => store.open);
  const [over, setOver] = useState(false);
  const debug = useDebugStore((store) => store.debug);

  const profile = state.data?.profile;
  const dropTitle = upload.isPending
    ? "Reading your CV…"
    : profile
      ? (profile.cvFile ?? "CV loaded")
      : "Drop your CV here, or click to choose";

  const send = (file: File | undefined) => {
    if (!file || upload.isPending) return;
    upload.mutate(file);
  };

  const onDrop = (event: DragEvent) => {
    event.preventDefault();
    setOver(false);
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
    status = (upload.error as Error).message || "could not read that file";
  } else if (upload.data) {
    status = `CV read · ${upload.data.profile.years} years, ${upload.data.profile.managementYears} in management`;
  } else if (profile) {
    status = `${profile.years} years experience · ${profile.managementYears} in management · ${profile.stack} technologies`;
  }

  return (
    <div className="step">
      <h2>Your CV</h2>
      <label
        id="drop"
        className={`drop${profile ? " done" : ""}${over ? " over" : ""}${upload.isPending ? " busy" : ""}`}
        htmlFor="cv"
        onDragEnter={(event) => {
          event.preventDefault();
          setOver(true);
        }}
        onDragOver={(event) => {
          event.preventDefault();
          setOver(true);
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
      ) : null}
      <ProgressPanel
        open={upload.isPending}
        title="AI is reading your CV"
        steps={CV_STEPS}
        note={upload.variables?.name}
        foot="This usually takes less than a minute."
        intervalMs={9_000}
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
