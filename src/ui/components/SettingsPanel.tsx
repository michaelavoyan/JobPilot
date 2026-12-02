import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../api/client.ts";
import { parseEnv } from "../env.ts";
import { keys } from "../state/queries.ts";

/**
 * Keys belong to the person using the page. They are stored in this browser
 * and sent only to the provider the user chooses; no JobPilot server sees them.
 */
export function SettingsPanel() {
  const queryClient = useQueryClient();
  const settings = useQuery({ queryKey: ["settings"], queryFn: api.getSettings });
  const save = useMutation({
    mutationFn: api.saveSettings,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["settings"] });
      void queryClient.invalidateQueries({ queryKey: keys.state });
    },
  });

  const current = settings.data;
  const [open, setOpen] = useState(true);
  const importInput = useRef<HTMLInputElement>(null);
  const envInput = useRef<HTMLInputElement>(null);
  const [envNote, setEnvNote] = useState<{ text: string; bad?: boolean } | null>(null);
  const [provider, setProvider] = useState<string>(current?.provider ?? "deepseek");
  const [model, setModel] = useState(current?.model ?? "");
  const [llmKey, setLlmKey] = useState("");
  const [searchProvider, setSearchProvider] = useState<string>(current?.searchProvider ?? "serper");
  const [searchKey, setSearchKey] = useState("");
  const [googleCx, setGoogleCx] = useState(current?.googleCx ?? "");
  const initialised = useRef(false);

  // Only seed the fields once. A save invalidates the settings query; resetting
  // on every refetch would overwrite a value the user is still typing.
  useEffect(() => {
    if (!current || initialised.current) return;
    initialised.current = true;
    setProvider(current.provider ?? "deepseek");
    setModel(current.model ?? "");
    setSearchProvider(current.searchProvider ?? "serper");
    setGoogleCx(current.googleCx ?? "");
  }, [current]);

  const exportData = useMutation({
    mutationFn: api.exportData,
    onSuccess: (blob) => {
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = "jobpilot-backup.zip";
      link.click();
      URL.revokeObjectURL(url);
    },
  });

  const importEnv = async (file: File) => {
    const result = parseEnv(await file.text());
    if (!result.used.length) {
      setEnvNote({ text: "No usable keys or model found in that .env file.", bad: true });
      return;
    }
    if (result.settings.provider) setProvider(result.settings.provider);
    if (result.settings.model) setModel(result.settings.model);
    if (result.settings.searchProvider) setSearchProvider(result.settings.searchProvider);
    if (result.settings.googleCx) setGoogleCx(result.settings.googleCx);
    save.mutate(result.settings, {
      onSuccess: () =>
        setEnvNote({
          text:
            `Imported ${result.used.join(", ")}.` +
            (result.warnings.length ? ` ${result.warnings.join(" ")}` : ""),
        }),
    });
  };

  const importData = useMutation({
    mutationFn: api.importData,
    onSuccess: () => window.location.reload(),
  });

  const persist = (overrides: Record<string, string> = {}) => {
    const payload = {
      provider,
      model,
      ...(llmKey ? { llmKey } : {}),
      searchProvider,
      ...(searchKey ? { searchKey } : {}),
      ...(searchProvider === "google" ? { googleCx } : {}),
      ...overrides,
    };
    save.mutate(payload, {
      onSuccess: () => {
        if (payload.llmKey) setLlmKey("");
        if (payload.searchKey) setSearchKey("");
      },
    });
  };

  return (
    <div className="step">
      <details
        className="settings"
        open={open}
        onToggle={(event) => setOpen(event.currentTarget.open)}
      >
        <summary>Settings</summary>
        <div className="inline">
          <label className="tiny-label" htmlFor="provider">
            AI provider
          </label>
          <select
            id="provider"
            value={provider}
            onChange={(event) => {
              setProvider(event.target.value);
              persist({ provider: event.target.value });
            }}
          >
            <option value="deepseek">DeepSeek</option>
            <option value="openai">OpenAI</option>
            <option value="anthropic">Anthropic</option>
            <option value="opencode">OpenCode Go</option>
          </select>
        </div>
        <input
          type="text"
          aria-label="Model"
          placeholder="model id, e.g. deepseek-chat"
          value={model}
          onChange={(event) => setModel(event.target.value)}
          onBlur={(event) => persist({ model: event.target.value })}
        />
        <input
          type="password"
          aria-label="AI key"
          placeholder={current?.hasLlmKey ? "key saved — leave blank to keep it" : "API key"}
          value={llmKey}
          onChange={(event) => setLlmKey(event.target.value)}
          onBlur={(event) => {
            if (event.target.value) persist({ llmKey: event.target.value });
          }}
        />

        <div className="inline">
          <label className="tiny-label" htmlFor="searchProvider">
            Search
          </label>
          <select
            id="searchProvider"
            value={searchProvider}
            onChange={(event) => {
              setSearchProvider(event.target.value);
              persist({ searchProvider: event.target.value });
            }}
          >
            <option value="serper">Serper</option>
            <option value="google">Google CSE</option>
          </select>
        </div>
        <input
          type="password"
          aria-label="Search key"
          placeholder={current?.hasSearchKey ? "search key saved — leave blank to keep it" : "search key"}
          value={searchKey}
          onChange={(event) => setSearchKey(event.target.value)}
          onBlur={(event) => {
            if (event.target.value) persist({ searchKey: event.target.value });
          }}
        />
        {searchProvider === "google" && (
          <input
            type="text"
            aria-label="Google CSE id"
            placeholder="search engine id (cx)"
            value={googleCx}
            onChange={(event) => setGoogleCx(event.target.value)}
            onBlur={(event) => persist({ googleCx: event.target.value })}
          />
        )}

        <div className="inline">
          <button
            type="button"
            className="ghost"
            disabled={exportData.isPending}
            onClick={() => exportData.mutate()}
          >
            Export data
          </button>
          <button
            type="button"
            className="ghost"
            disabled={importData.isPending}
            onClick={() => importInput.current?.click()}
          >
            Import data
          </button>
          <button type="button" className="ghost" onClick={() => envInput.current?.click()}>
            Import .env
          </button>
          <input
            ref={envInput}
            type="file"
            aria-label="Import .env file"
            hidden
            onChange={async (event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              if (file) await importEnv(file);
            }}
          />
          <input
            ref={importInput}
            type="file"
            accept=".zip,application/zip"
            hidden
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              if (!file) return;
              const agreed = window.confirm(
                "Replace all local JobPilot data with this export? The current database will be overwritten.",
              );
              if (agreed) importData.mutate(file);
            }}
          />
        </div>
        {(save.isPending || save.isSuccess) && (
          <p className="note settings-status">{save.isPending ? "Saving…" : "Saved"}</p>
        )}
        {envNote && <p className={"note" + (envNote.bad ? " bad" : "")}>{envNote.text}</p>}
        <p className="note">
          Keys stay in this browser and go only to the provider you choose. Clearing site data
          removes them.
        </p>
        <p className="note">
          Export before clearing site data. The export contains jobs, decisions and preferences;
          API keys are not included.
        </p>
        {save.isError && <p className="note bad">{(save.error as Error).message}</p>}
        {exportData.isError && (
          <p className="note bad">{(exportData.error as Error).message}</p>
        )}
        {importData.isError && (
          <p className="note bad">{(importData.error as Error).message}</p>
        )}
      </details>
    </div>
  );
}
