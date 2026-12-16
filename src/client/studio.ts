import { elements, errorMessage } from "./dom.js";
import { scripts } from "./narration-scripts.js";

const ui = {
  ...elements("form", ["form"] as const),
  ...elements("input", ["password"] as const),
  ...elements("textarea", ["script"] as const),
  ...elements("select", [
    "voice",
    "batchLevel",
    "reviewLevel",
    "reviewClip",
  ] as const),
  ...elements("button", [
    "generate",
    "batch",
    "all",
    "halt",
    "transfer",
    "stopTransfer",
    "loadDrafts",
    "audition",
    "approveClip",
    "approveLevel",
    "approveAll",
  ] as const),
  ...elements("audio", ["audio", "reviewAudio"] as const),
  ...elements("p", [
    "status",
    "progress",
    "transferStatus",
    "reviewStatus",
  ] as const),
};

let previewUrl: string | undefined;
ui.form.addEventListener("submit", async (event) => {
  event.preventDefault();
  ui.generate.disabled = true;
  ui.status.textContent = "Generating one recording…";
  try {
    const response = await fetch("/api/generate-narration", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer " + ui.password.value,
      },
      body: JSON.stringify({ voice: ui.voice.value, text: ui.script.value }),
    });
    if (!response.ok) {
      const result = (await response.json()) as { error?: string };
      throw new Error(result.error || "Request failed");
    }
    const blob = await response.blob();
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    previewUrl = URL.createObjectURL(blob);
    ui.audio.src = previewUrl;
    ui.audio.hidden = false;
    ui.status.textContent = "Recording ready. Play to audition.";
  } catch (error) {
    ui.status.textContent = errorMessage(error);
  } finally {
    ui.generate.disabled = false;
  }
});

const database = new Promise<IDBDatabase>((resolve, reject) => {
  const request = indexedDB.open("levels-narration-v1", 1);
  request.onupgradeneeded = () => {
    request.result.createObjectStore("clips");
  };
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error);
});

async function transaction<T>(
  mode: IDBTransactionMode,
  operation: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const db = await database;
  return new Promise((resolve, reject) => {
    const tx = db.transaction("clips", mode);
    const request = operation(tx.objectStore("clips"));
    tx.oncomplete = () => resolve(request.result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

function clipName(index: number): string {
  return (
    "focus-" +
    String(Math.floor(index / 9) + 1).padStart(2, "0") +
    "-" +
    String((index % 9) + 1).padStart(2, "0") +
    ".mp3"
  );
}
function localClip(name: string): Promise<Blob | undefined> {
  return transaction(
    "readonly",
    (store) => store.get(name) as IDBRequest<Blob | undefined>,
  );
}
function setBatchDisabled(disabled: boolean): void {
  ui.batch.disabled = disabled;
  ui.all.disabled = disabled;
}

for (let level = 1; level <= 35; level++) {
  ui.batchLevel.add(new Option("Focus " + level, String(level)));
  ui.reviewLevel.add(new Option("Focus " + level, String(level)));
}

let busy = false;
let halt = false;
async function progress(): Promise<void> {
  const keys = await transaction("readonly", (store) => store.getAllKeys());
  ui.progress.textContent =
    keys.length + " / 315 recordings saved on this device.";
}
ui.halt.onclick = () => {
  halt = true;
};

async function generate(all: boolean): Promise<void> {
  if (busy || transferring) return;
  if (!ui.password.value) {
    ui.progress.textContent = "Enter administrator password first.";
    return;
  }
  if (
    !confirm(
      all
        ? "Generate all missing recordings (up to 315 paid API requests)?"
        : "Generate up to nine paid Onyx recordings?",
    )
  )
    return;
  busy = true;
  halt = false;
  setBatchDisabled(true);
  try {
    const start = all ? 0 : (Number(ui.batchLevel.value) - 1) * 9;
    const end = all ? scripts.length : start + 9;
    for (let index = start; index < end && !halt; index++) {
      const name = clipName(index);
      if (await localClip(name)) continue;
      ui.progress.textContent = "Generating " + name;
      const response = await fetch("/api/generate-narration", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer " + ui.password.value,
        },
        body: JSON.stringify({ voice: "onyx", text: scripts[index] }),
      });
      if (!response.ok)
        throw new Error("Generation failed: " + response.status);
      const blob = await response.blob();
      if (!blob.size || !blob.type.includes("audio"))
        throw new Error("Invalid audio");
      await transaction("readwrite", (store) => store.put(blob, name));
    }
    await progress();
  } catch (error) {
    ui.progress.textContent =
      errorMessage(error) + "; retry skips saved clips.";
  } finally {
    busy = false;
    setBatchDisabled(false);
  }
}
ui.batch.onclick = () => {
  void generate(false);
};
ui.all.onclick = () => {
  void generate(true);
};
void progress().catch((error: unknown) => {
  ui.progress.textContent = errorMessage(error);
});

function dataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== "string")
        return reject(new Error("Invalid audio data"));
      resolve(reader.result.split(",")[1]);
    };
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

let transferring = false;
let stopTransfer = false;
ui.stopTransfer.onclick = () => {
  stopTransfer = true;
};
ui.transfer.onclick = async () => {
  if (transferring || busy) return;
  if (!ui.password.value) {
    ui.transferStatus.textContent = "Enter administrator password.";
    return;
  }
  transferring = true;
  stopTransfer = false;
  ui.transfer.disabled = true;
  setBatchDisabled(true);
  let count = 0;
  try {
    for (let index = 0; index < scripts.length && !stopTransfer; index++) {
      const name = clipName(index);
      const blob = await localClip(name);
      if (!blob) throw new Error("Missing local recording " + name);
      ui.transferStatus.textContent =
        "Verifying " + (index + 1) + " / " + scripts.length + " — " + name;
      const audio = await dataUrl(blob);
      const digest = await crypto.subtle.digest(
        "SHA-256",
        await blob.arrayBuffer(),
      );
      const sha = Array.from(new Uint8Array(digest))
        .map((value) => value.toString(16).padStart(2, "0"))
        .join("");
      const response = await fetch("/api/migrate-narration", {
        method: "POST",
        cache: "no-store",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer " + ui.password.value,
        },
        body: JSON.stringify({ name, audio }),
      });
      const result = (await response.json()) as {
        verified?: boolean;
        sha256?: string;
        size?: number;
        error?: string;
      };
      if (
        !response.ok ||
        !result.verified ||
        result.sha256 !== sha ||
        result.size !== blob.size
      ) {
        throw new Error(result.error || "Verification failed");
      }
      count++;
      ui.transferStatus.textContent =
        count + " / 315 verified in private Vercel storage.";
    }
    ui.transferStatus.textContent = stopTransfer
      ? count + " verified this run. Resume safely using Transfer All."
      : count +
        " / 315 verified. Local originals retained; recordings are private drafts.";
  } catch (error) {
    ui.transferStatus.textContent =
      count + " verified this run. " + errorMessage(error) + ". Retry safely.";
  } finally {
    transferring = false;
    ui.transfer.disabled = false;
    setBatchDisabled(false);
  }
};

interface Draft {
  path: string;
  size: number;
}
let drafts: Draft[] = [];
let approved = new Set<string>();
let reviewBusy = false;
let reviewUrl: string | undefined;

async function manager(action: string, path?: string): Promise<Response> {
  const response = await fetch("/api/narration-manager", {
    method: "POST",
    cache: "no-store",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer " + ui.password.value,
    },
    body: JSON.stringify({ action, path }),
  });
  if (!response.ok) throw new Error("Request failed: " + response.status);
  return response;
}
function target(path: string): string {
  return path
    .replace("/drafts/", "/approved/")
    .replace(/-[a-f0-9]{64}\.mp3$/, ".mp3");
}
function renderReview(): void {
  const prefix =
    "narration/drafts/focus-" +
    String(ui.reviewLevel.value).padStart(2, "0") +
    "-";
  ui.reviewClip.replaceChildren();
  for (const draft of drafts.filter((item) => item.path.startsWith(prefix))) {
    const label = (draft.path.split("/").pop() || "").slice(0, 11);
    ui.reviewClip.add(
      new Option(
        label +
          (approved.has(target(draft.path)) ? " — approved" : " — draft") +
          " " +
          (draft.path.split("-").pop() || "").slice(0, 8),
        draft.path,
      ),
    );
  }
  ui.reviewStatus.textContent =
    approved.size +
    " approved recordings; " +
    drafts.length +
    " private drafts.";
}
async function loadReview(): Promise<void> {
  const list = (await (await manager("list")).json()) as { items: Draft[] };
  const approvedList = (await (await manager("approved")).json()) as {
    items: string[];
  };
  drafts = list.items.sort((a, b) => a.path.localeCompare(b.path));
  approved = new Set(approvedList.items);
  renderReview();
}
ui.reviewLevel.onchange = renderReview;
ui.loadDrafts.onclick = () => {
  void loadReview().catch((error: unknown) => {
    ui.reviewStatus.textContent = errorMessage(error);
  });
};
ui.audition.onclick = async () => {
  try {
    const blob = await (await manager("audition", ui.reviewClip.value)).blob();
    if (reviewUrl) URL.revokeObjectURL(reviewUrl);
    reviewUrl = URL.createObjectURL(blob);
    ui.reviewAudio.src = reviewUrl;
    await ui.reviewAudio.play();
  } catch (error) {
    ui.reviewStatus.textContent = errorMessage(error);
  }
};

async function approveReview(mode: "clip" | "level" | "all"): Promise<void> {
  if (reviewBusy) return;
  const paths =
    mode === "all"
      ? drafts.map((draft) => draft.path)
      : mode === "level"
        ? Array.from(ui.reviewClip.options, (option) => option.value)
        : [ui.reviewClip.value];
  if (!paths.length || !paths[0]) return;
  if (new Set(paths.map(target)).size !== paths.length) {
    ui.reviewStatus.textContent =
      "Multiple takes exist for a segment. Approve individually.";
    return;
  }
  if (!confirm("Approve " + paths.length + " recordings for production?"))
    return;
  reviewBusy = true;
  try {
    let count = 0;
    for (const path of paths) {
      await manager("approve", path);
      approved.add(target(path));
      ui.reviewStatus.textContent =
        ++count + " / " + paths.length + " approved";
    }
    renderReview();
  } catch (error) {
    ui.reviewStatus.textContent =
      errorMessage(error) + "; completed approvals retained.";
  } finally {
    reviewBusy = false;
  }
}
ui.approveClip.onclick = () => {
  void approveReview("clip");
};
ui.approveLevel.onclick = () => {
  void approveReview("level");
};
ui.approveAll.onclick = () => {
  void approveReview("all");
};
