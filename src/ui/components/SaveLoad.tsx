import { useEffect, useRef, useState } from "react";
import { useGameStore } from "../../store/gameStore";
import { compressText, readSaveText } from "../../engine/save/compression";
import { parseSaveText } from "../../engine/save/saveFile";
import type { SaveFile } from "../../engine/save/saveFile";
import { ConfirmDialog, Modal } from "./common";
import { downloadFile } from "../download";

export function SaveGameButton(props: { className?: string }) {
  const exportSave = useGameStore(s => s.exportSave);
  const notify = useGameStore(s => s.notify);

  const save = async () => {
    const result = exportSave();
    if (!result.ok) return;
    try {
      const filename = `${result.filename}.gz`;
      const blob = new Blob([await compressText(result.json) as unknown as BlobPart], { type: "application/gzip" });
      downloadFile(blob, filename);
      notify("success", `Game saved as ${filename} (${(blob.size / 1048576).toFixed(2)} MB).`);
    } catch (error) {
      notify("error", `The save could not be downloaded. ${error instanceof Error ? error.message : String(error)}`);
    }
  };

  return (
    <button className={props.className ?? "btn-ghost"} onClick={save}>
      Save game
    </button>
  );
}

type LoadState =
  | { kind: "idle" | "reading" }
  | { kind: "confirming"; file: SaveFile; gameId: number }
  | { kind: "failed"; error: string };

export function LoadGameButton(props: { className?: string; label?: string; confirmReplace?: boolean; onLoaded?: () => void }) {
  const loadSave = useGameStore(s => s.loadSave);
  const input = useRef<HTMLInputElement>(null);
  const [state, setState] = useState<LoadState>({ kind: "idle" });
  const read = useRef<AbortController | null>(null);
  useEffect(() => () => read.current?.abort(), []);

  const reset = () => setState({ kind: "idle" });
  const load = (file: SaveFile, gameId: number) => {
    if (useGameStore.getState().gameId !== gameId) {
      setState({ kind: "failed", error: "The current game changed while this save was open. Choose the file again." });
      return;
    }
    const result = loadSave(file);
    if (result.ok) {
      reset();
      props.onLoaded?.();
    } else {
      setState({ kind: "failed", error: result.error });
    }
  };

  const handleFile = async (file: File | undefined) => {
    if (!file || read.current || state.kind !== "idle") return;
    const gameId = useGameStore.getState().gameId;
    const request = new AbortController();
    read.current = request;
    setState({ kind: "reading" });
    try {
      const parsed = parseSaveText(await readSaveText(new Uint8Array(await file.arrayBuffer())));
      if (request.signal.aborted) return;
      if (props.confirmReplace) setState({ kind: "confirming", file: parsed, gameId });
      else load(parsed, gameId);
    } catch (error) {
      if (!request.signal.aborted) {
        setState({ kind: "failed", error: error instanceof Error ? error.message : String(error) });
      }
    } finally {
      read.current = null;
    }
  };

  return (
    <>
      <input
        ref={input}
        type="file"
        accept=".gz,.json,application/gzip,application/json"
        className="hidden"
        onChange={event => {
          const file = event.target.files?.[0];
          event.target.value = "";
          void handleFile(file);
        }}
      />
      <button className={props.className ?? "btn-ghost"} disabled={state.kind !== "idle"} onClick={() => input.current?.click()}>
        {state.kind === "reading" ? "Reading save…" : props.label ?? "Load game"}
      </button>

      {state.kind === "confirming" && (
        <ConfirmDialog
          title="Load saved game"
          confirmLabel="Load game"
          message={
            <div className="space-y-2">
              <p>
                Load the world saved at season <b>{state.file.meta.season}</b>{state.file.meta.window ? `, window ${state.file.meta.window}` : ""}?
              </p>
              <p className="text-navy-300 text-xs">
                Saved {new Date(state.file.meta.savedAt).toLocaleString()}. Your current game will be replaced — save it first if you want to keep it.
              </p>
            </div>
          }
          onCancel={reset}
          onConfirm={() => load(state.file, state.gameId)}
        />
      )}
      {state.kind === "failed" && (
        <Modal title="Could not load game" onClose={reset}>
          <p className="text-sm" role="alert">{state.error}</p>
          <div className="mt-5 text-right">
            <button className="btn-yellow" onClick={reset}>OK</button>
          </div>
        </Modal>
      )}
    </>
  );
}
