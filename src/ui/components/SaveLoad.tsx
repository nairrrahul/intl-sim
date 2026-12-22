import { useRef, useState } from "react";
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
    if (!result) return;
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

export function LoadGameButton(props: { className?: string; label?: string; confirmReplace?: boolean; onLoaded?: () => void }) {
  const loadSave = useGameStore(s => s.loadSave);
  const input = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState<SaveFile | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = (file: SaveFile) => {
    const problem = loadSave(file);
    if (problem) setError(problem);
    setPending(null);
    if (!problem) props.onLoaded?.();
  };

  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    try {
      const parsed = parseSaveText(await readSaveText(new Uint8Array(await file.arrayBuffer())));
      if (props.confirmReplace) setPending(parsed);
      else load(parsed);
    } catch (e) {
      setError((e as Error).message);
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
      <button className={props.className ?? "btn-ghost"} onClick={() => input.current?.click()}>
        {props.label ?? "Load game"}
      </button>

      {pending && (
        <ConfirmDialog
          title="Load saved game"
          confirmLabel="Load game"
          message={
            <div className="space-y-2">
              <p>
                Load the world saved at season <b>{pending.meta.season}</b>{pending.meta.window ? `, window ${pending.meta.window}` : ""}?
              </p>
              <p className="text-navy-300 text-xs">
                Saved {new Date(pending.meta.savedAt).toLocaleString()}. Your current game will be replaced — save it first if you want to keep it.
              </p>
            </div>
          }
          onCancel={() => setPending(null)}
          onConfirm={() => load(pending)}
        />
      )}
      {error && (
        <Modal title="Could not load game" onClose={() => setError(null)}>
          <p className="text-sm">{error}</p>
          <div className="mt-5 text-right">
            <button className="btn-yellow" onClick={() => setError(null)}>OK</button>
          </div>
        </Modal>
      )}
    </>
  );
}
