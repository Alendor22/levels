import {
  focusNames as labels,
  beatHz as b0,
} from "../../skills/audio/engine.js";
import { element, elements, errorMessage } from "./dom.js";

const e = {
  ...elements("input", [
    "timeAvailableMin",
    "stress",
    "fatigue",
    "sessionMinutes",
    "masterVol",
    "noiseVol",
    "voiceVol",
    "modDepth",
    "harmonicMix",
    "sessionScore",
    "supabaseUrl",
    "supabaseKey",
    "authEmail",
    "authPassword",
  ] as const),
  ...elements("select", ["goal", "focusLevel", "speechMode"] as const),
  ...elements("button", [
    "recommendBtn",
    "installBtn",
    "startBtn",
    "pauseBtn",
    "resumeBtn",
    "stopBtn",
    "exportBtn",
    "saveOutcomeBtn",
    "exportHistoryBtn",
    "clearHistoryBtn",
    "saveSyncConfigBtn",
    "signUpBtn",
    "signInBtn",
    "signOutBtn",
    "pushCloudBtn",
    "pullCloudBtn",
  ] as const),
  ...elements("span", [
    "beatRange",
    "stateLabel",
    "reasonText",
    "authState",
    "avgScore",
    "totalSessions",
  ] as const),
  ...elements("div", ["status", "timer", "downloadArea"] as const),
  ...elements("canvas", ["goalChart", "focusChart"] as const),
  historyTable: element("historyTable", "tbody"),
};

interface Outcome {
  timestamp: string;
  goal: string;
  focus: number;
  durationMin: number;
  score: number;
  reason: string;
}
interface SyncConfig {
  url: string;
  key: string;
}
interface AuthSession {
  access_token?: string;
  refresh_token?: string;
  expires_at?: number;
  user?: { id: string; email?: string };
}
interface InstallPromptEvent extends Event {
  prompt(): Promise<unknown>;
}
interface AudioSession {
  context: AudioContext;
  duration: number;
  osc: (OscillatorNode | AudioBufferSourceNode)[];
  master: GainNode;
  timer: ReturnType<typeof setInterval> | null;
  started: number;
  level: number;
  stopping: boolean;
  duck: GainNode;
  voice: GainNode;
  mode: string;
  played: Set<number>;
  buffers?: Map<number, AudioBuffer>;
  narrationError?: string;
}
type LegacyWindow = Window & { webkitAudioContext?: typeof AudioContext };
(() => {
  "use strict";
  for (let n = 1; n <= 35; n++) {
    const option = document.createElement("option");
    option.value = String(n);
    option.textContent = "Focus " + n + " — " + labels[n - 1];
    e.focusLevel.append(option);
  }
  e.focusLevel.value = "10";
  const clamp = (v: number | string, lo: number, hi: number) =>
    Math.min(hi, Math.max(lo, Number(v) || 0));
  const b1 = (n: number) => Math.max(0.65, b0(n) * 0.92);
  const fmt = (s: number) =>
    String(Math.floor(s / 60)).padStart(2, "0") +
    ":" +
    String(Math.floor(s % 60)).padStart(2, "0");
  const json = <T>(key: string, fallback: T): T => {
    try {
      return JSON.parse(localStorage.getItem(key) || "null") ?? fallback;
    } catch {
      return fallback;
    }
  };
  const getSession = () => json<AuthSession | null>("focus_auth_session", null);
  const key = () => "focus_history:" + (getSession()?.user?.id || "guest");
  const history = () => json<Outcome[]>(key(), []);
  const saveHistory = (rows: Outcome[]) =>
    localStorage.setItem(key(), JSON.stringify(rows.slice(-300)));
  const status = (text: string, error = false) => {
    e.status.textContent = text;
    e.status.style.color = error ? "#ff9393" : "#7ad593";
  };
  let sharedContext: AudioContext | null = null;
  const noiseCache = new Map<string, AudioBuffer>();
  let running: AudioSession | null = null,
    recorder: MediaRecorder | null = null;
  let parts: Blob[] = [],
    lastBlob: Blob | null = null,
    lastMime = "",
    promptEvent: InstallPromptEvent | null = null,
    lastLevel = 10;
  function chart(
    canvas: HTMLCanvasElement,
    title: string,
    counts: Record<string, number>,
  ) {
    const c = canvas.getContext("2d"),
      w = canvas.width,
      h = canvas.height;
    if (!c) return;
    c.clearRect(0, 0, w, h);
    c.fillStyle = "#0d1430";
    c.fillRect(0, 0, w, h);
    c.fillStyle = "#f4f7ff";
    c.font = "14px sans-serif";
    c.fillText(title, 12, 22);
    const rows = Object.entries(counts).slice(0, 6);
    if (!rows.length) {
      c.fillStyle = "#9ba8cc";
      c.fillText("No sessions yet", 12, 52);
      return;
    }
    const mx = Math.max(1, ...rows.map((x) => x[1]));
    rows.forEach(([name, value], i) => {
      const y = 40 + 29 * i,
        bw = (280 * value) / mx;
      c.fillStyle = "#9ba8cc";
      c.fillText(String(name).slice(0, 10), 12, y + 10);
      c.fillStyle = "#8ab4ff";
      c.fillRect(100, y, Math.max(3, bw), 14);
      c.fillStyle = "#f4f7ff";
      c.fillText(String(value), 108 + bw, y + 12);
    });
  }
  function refresh() {
    const n = +e.focusLevel.value,
      min = clamp(e.sessionMinutes.value, 10, 30);
    e.beatRange.textContent =
      b0(n).toFixed(2) + " → " + b1(n).toFixed(2) + " Hz";
    e.stateLabel.textContent = labels[n - 1];
    if (!running) e.timer.textContent = fmt(min * 60);
    const rows = history();
    e.totalSessions.textContent = String(rows.length);
    e.avgScore.textContent = (
      rows.length
        ? rows.reduce((a, r) => a + (+r.score || 0), 0) / rows.length
        : 0
    ).toFixed(2);
    const goals: Record<string, number> = {},
      levels: Record<string, number> = {};
    e.historyTable.replaceChildren();
    rows
      .slice()
      .reverse()
      .slice(0, 20)
      .forEach((r) => {
        goals[r.goal] = (goals[r.goal] || 0) + 1;
        levels["F" + r.focus] = (levels["F" + r.focus] || 0) + 1;
        const tr = document.createElement("tr");
        [
          new Date(r.timestamp).toLocaleString(),
          r.goal,
          r.focus,
          r.durationMin + " min",
          Number(r.score).toFixed(2),
        ].forEach((value) => {
          const td = document.createElement("td");
          td.textContent = String(value);
          tr.append(td);
        });
        e.historyTable.append(tr);
      });
    chart(e.goalChart, "Sessions by goal", goals);
    chart(e.focusChart, "Sessions by focus", levels);
  }
  function recommend() {
    const goal = e.goal.value,
      stress = clamp(e.stress.value, 0, 1),
      fatigue = clamp(e.fatigue.value, 0, 1),
      available = clamp(e.timeAvailableMin.value, 10, 30);
    let n = 10,
      minutes = available,
      reason = "Calm session selected.";
    if (goal === "focus") {
      n = 3 + Math.round((1 - fatigue) * 4);
      minutes = Math.min(15, available);
      reason = "Attentional session selected.";
    }
    if (["sleep", "recovery", "deep_relaxation"].includes(goal)) {
      n = 10 + Math.round(fatigue * 5);
      minutes = Math.max(20, available);
      reason = "Relaxation session selected.";
    }
    if (goal === "insight") {
      n = 12 + Math.round((1 - stress) * 7);
      minutes = Math.max(20, available);
      reason = "Reflective session selected.";
    }
    if (stress > 0.75) {
      n = Math.min(n, 12);
      reason += " Stress-limited depth.";
    }
    if (available < 15) {
      n = Math.min(n, 10);
      minutes = available;
      reason += " Short-session adjustment.";
    }
    e.focusLevel.value = String(n);
    e.sessionMinutes.value = String(clamp(minutes, 10, 30));
    e.speechMode.value = goal === "focus" ? "minimal" : "guided";
    e.modDepth.value = goal === "focus" ? "1.2" : "2.2";
    e.reasonText.textContent = reason;
    refresh();
  }
  function download(blob: Blob, name: string) {
    const url = URL.createObjectURL(blob),
      a = document.createElement("a");
    a.href = url;
    a.download = name;
    a.textContent = "Download " + name;
    e.downloadArea.replaceChildren(a);
    setTimeout(() => URL.revokeObjectURL(url), 600000);
  }
  function saveOutcome() {
    const rows = history();
    rows.push({
      timestamp: new Date().toISOString(),
      goal: e.goal.value,
      focus: +e.focusLevel.value,
      durationMin: +e.sessionMinutes.value,
      score: +e.sessionScore.value,
      reason: e.reasonText.textContent,
    });
    saveHistory(rows);
    refresh();
    status("Outcome saved on this device.");
  }
  function syncCfg() {
    return json<SyncConfig>("focus_auth_cfg", { url: "", key: "" });
  }
  function saveCfg() {
    const url = e.supabaseUrl.value.trim().replace(/\/$/, ""),
      anon = e.supabaseKey.value.trim();
    if (!/^https:\/\//.test(url)) {
      status("Use an HTTPS Supabase project URL.", true);
      return;
    }
    localStorage.setItem("focus_auth_cfg", JSON.stringify({ url, key: anon }));
    status(
      "Public Supabase configuration saved. Never enter a service-role key.",
    );
  }
  async function request<T = unknown>(
    path: string,
    method = "GET",
    data?: unknown,
    authenticated = true,
    attempt = 0,
  ): Promise<T | null> {
    const cfg = syncCfg();
    if (!cfg.url || !cfg.key)
      throw Error("Configure Supabase URL and public anon key.");
    let session = getSession();
    if (
      authenticated &&
      session &&
      session.expires_at &&
      Date.now() / 1000 > session.expires_at - 60
    )
      session = await refreshToken();
    const headers: Record<string, string> = {
      apikey: cfg.key,
      "Content-Type": "application/json",
    };
    if (authenticated) {
      if (!session?.access_token) throw Error("Sign in first.");
      headers.Authorization = "Bearer " + session.access_token;
    }
    if (path.includes("/rest/v1/") && method === "POST")
      headers.Prefer = "resolution=merge-duplicates,return=minimal";
    const resp = await fetch(cfg.url + path, {
      method,
      headers,
      body: data === undefined ? undefined : JSON.stringify(data),
    });
    if (resp.status === 401 && authenticated && attempt === 0) {
      await refreshToken();
      return request<T>(path, method, data, true, 1);
    }
    if (!resp.ok) throw Error((await resp.text()).slice(0, 240));
    const body = await resp.text();
    return body ? (JSON.parse(body) as T) : null;
  }
  async function refreshToken() {
    const s = getSession(),
      cfg = syncCfg();
    if (!s?.refresh_token) throw Error("Session expired. Sign in again.");
    const resp = await fetch(
      cfg.url + "/auth/v1/token?grant_type=refresh_token",
      {
        method: "POST",
        headers: { apikey: cfg.key, "Content-Type": "application/json" },
        body: JSON.stringify({ refresh_token: s.refresh_token }),
      },
    );
    if (!resp.ok) {
      localStorage.removeItem("focus_auth_session");
      authState();
      throw Error("Sign in again.");
    }
    const next = (await resp.json()) as AuthSession;
    localStorage.setItem("focus_auth_session", JSON.stringify(next));
    authState();
    return next;
  }
  function authState() {
    e.authState.textContent = getSession()?.user?.email || "signed out";
  }
  async function authAction(kind: "signup" | "signin") {
    try {
      const email = e.authEmail.value.trim(),
        password = e.authPassword.value;
      if (!email || !password) throw Error("Enter email and password.");
      const path =
        kind === "signup"
          ? "/auth/v1/signup"
          : "/auth/v1/token?grant_type=password";
      const out = await request<AuthSession>(
        path,
        "POST",
        { email, password },
        false,
      );
      if (out?.access_token)
        localStorage.setItem("focus_auth_session", JSON.stringify(out));
      authState();
      refresh();
      status(
        kind === "signup"
          ? "Sign-up requested; confirm your email if required."
          : "Signed in.",
      );
    } catch (err) {
      status(String(errorMessage(err)), true);
    }
  }
  async function signOut() {
    const s = getSession();
    const cfg = syncCfg();
    if (s?.access_token && cfg?.url)
      try {
        await fetch(cfg.url + "/auth/v1/logout", {
          method: "POST",
          headers: {
            apikey: cfg.key,
            Authorization: "Bearer " + s.access_token,
          },
        });
      } catch {}
    localStorage.removeItem("focus_auth_session");
    authState();
    refresh();
    status("Signed out.");
  }
  async function push() {
    try {
      const s = getSession();
      if (!s?.user?.id) throw Error("Sign in first.");
      const userId = s.user.id;
      const rows = history().map((r) => ({ ...r, user_id: userId }));
      if (!rows.length) {
        status("No local sessions to push.");
        return;
      }
      await request(
        "/rest/v1/focus_sessions?on_conflict=user_id,timestamp",
        "POST",
        rows,
      );
      status("Cloud sync: " + rows.length + " local records uploaded.");
    } catch (err) {
      status("Cloud push failed: " + errorMessage(err), true);
    }
  }
  async function pull() {
    try {
      if (!getSession()?.user?.id) throw Error("Sign in first.");
      const remote = await request<Outcome[]>(
        "/rest/v1/focus_sessions?select=timestamp,goal,focus,durationMin,score,reason&order=timestamp.asc&limit=1000",
      );
      const rows = [
        ...new Map(
          [...history(), ...(remote ?? [])].map((r) => [r.timestamp, r]),
        ).values(),
      ].sort((a, b) => a.timestamp.localeCompare(b.timestamp));
      saveHistory(rows);
      refresh();
      status("Cloud records merged with local history.");
    } catch (err) {
      status("Cloud pull failed: " + errorMessage(err), true);
    }
  }
  function preferredMime(): string | null {
    if (!window.MediaRecorder) return null;
    const candidates = [
      "audio/mp4;codecs=mp4a.40.2",
      "audio/mp4",
      "audio/webm;codecs=opus",
      "audio/ogg;codecs=opus",
      "audio/webm",
    ];
    for (const type of candidates)
      if (MediaRecorder.isTypeSupported(type)) return type;
    return "";
  }
  const voiceStatus = document.createElement("div");
  voiceStatus.setAttribute("role", "status");
  e.status.after(voiceStatus);
  const admin = new URLSearchParams(location.search).has("admin")
    ? document.createElement("input")
    : null;
  if (admin) {
    admin.type = "password";
    admin.placeholder = "Administrator password (Onyx preview)";
    admin.autocomplete = "off";
    e.startBtn.before(admin);
  }
  const cueTimes = [0, 0.08, 0.2, 0.34, 0.48, 0.62, 0.76, 0.9, 0.96];
  function isAuthError(value: unknown): boolean {
    return (
      typeof value === "object" &&
      value !== null &&
      "auth" in value &&
      value.auth === true
    );
  }
  async function preloadNarration(session: AudioSession, password: string) {
    const indices =
      session.mode === "guided" ? [0, 1, 2, 3, 4, 5, 6, 7, 8] : [0, 7, 8];
    const load = async (i: number): Promise<[number, AudioBuffer]> => {
      const path =
        "narration/approved/focus-" +
        String(session.level).padStart(2, "0") +
        "-" +
        String(i + 1).padStart(2, "0") +
        ".mp3";
      const r = await fetch("/api/narration-manager", {
        method: "POST",
        cache: "no-store",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer " + password,
        },
        body: JSON.stringify({ action: "playApproved", path }),
      });
      if (r.status === 401 || r.status === 403)
        throw Object.assign(
          Error("Admin password was rejected. Check it and try again."),
          { auth: true },
        );
      if (!r.ok)
        throw Error(
          "Narration track " +
            (i + 1) +
            " unavailable (HTTP " +
            r.status +
            ").",
        );
      return [i, await session.context.decodeAudioData(await r.arrayBuffer())];
    };
    // First clip alone: a wrong password costs one failed attempt, not one per clip.
    const first = await Promise.allSettled([load(indices[0])]);
    const rest =
      first[0].status === "rejected" && isAuthError(first[0].reason)
        ? []
        : await Promise.allSettled(indices.slice(1).map(load));
    const results = [...first, ...rest];
    const buffers = results
        .filter((x) => x.status === "fulfilled")
        .map((x) => x.value),
      issues = results
        .filter((x) => x.status === "rejected")
        .map((x) => x.reason);
    session.buffers = new Map(buffers);
    const issue = issues.find(isAuthError) || issues[0];
    if (issue) session.narrationError = errorMessage(issue);
    else if (!buffers.length)
      session.narrationError =
        "No approved narration tracks are stored for this focus level.";
  }
  function narrativeTick(session: AudioSession, elapsed: number) {
    if (!session.buffers) return;
    for (const [i, buffer] of session.buffers) {
      if (elapsed < cueTimes[i] * session.duration || session.played.has(i))
        continue;
      session.played.add(i);
      const ctx = session.context,
        source = ctx.createBufferSource();
      source.buffer = buffer;
      source.connect(session.voice);
      const now = ctx.currentTime;
      session.duck.gain.cancelScheduledValues(now);
      session.duck.gain.setTargetAtTime(0.3, now, 0.15);
      session.duck.gain.setTargetAtTime(1, now + buffer.duration, 0.35);
      source.start();
      voiceStatus.textContent = "Onyx narration " + (i + 1) + " / 9";
      source.onended = () => {
        source.disconnect();
        voiceStatus.textContent = "Onyx narration ready";
      };
      break;
    }
  }
  function noiseBuffer(context: AudioContext, k: number): AudioBuffer {
    const id = k + ":" + context.sampleRate;
    const cached = noiseCache.get(id);
    if (cached) return cached;
    const buffer = context.createBuffer(
      2,
      context.sampleRate * 8,
      context.sampleRate,
    );
    for (let ch = 0; ch < 2; ch++) {
      const data = buffer.getChannelData(ch);
      let b0p = 0,
        b1p = 0,
        b2p = 0,
        b3p = 0,
        b4p = 0,
        b5p = 0,
        b6p = 0,
        brown = 0,
        prev = 0,
        prev2 = 0;
      for (let i = 0; i < data.length; i++) {
        const w = Math.random() * 2 - 1;
        b0p = 0.99886 * b0p + w * 0.0555179;
        b1p = 0.99332 * b1p + w * 0.0750759;
        b2p = 0.969 * b2p + w * 0.153852;
        b3p = 0.8665 * b3p + w * 0.3104856;
        b4p = 0.55 * b4p + w * 0.5329522;
        b5p = -0.7616 * b5p - w * 0.016898;
        const pink =
          (b0p + b1p + b2p + b3p + b4p + b5p + b6p + w * 0.5362) * 0.11;
        b6p = w * 0.115926;
        brown = (brown + 0.02 * w) / 1.02;
        data[i] =
          k === 1
            ? pink
            : k === 2
              ? brown * 3.5
              : k === 3
                ? pink
                : k === 4
                  ? w * 0.25 + pink * 0.45
                  : k === 5
                    ? (w - prev) * 0.2
                    : k === 6
                      ? (w - 2 * prev + prev2) * 0.12
                      : w * 0.35;
        prev2 = prev;
        prev = w;
      }
      let sq = 0;
      for (let i = 0; i < data.length; i++) sq += data[i] * data[i];
      const rms = Math.sqrt(sq / data.length) || 1;
      for (let i = 0; i < data.length; i++) {
        const edge = Math.min(1, i / 512, (data.length - 1 - i) / 512);
        data[i] = ((data[i] * 0.18) / rms) * edge;
      }
    }
    noiseCache.set(id, buffer);
    return buffer;
  }
  function createAudio() {
    const Audio =
      window.AudioContext || (window as LegacyWindow).webkitAudioContext;
    if (!Audio) throw Error("Web Audio is unavailable.");
    if (!sharedContext || sharedContext.state === "closed")
      sharedContext = new Audio();
    const context = sharedContext,
      duration = clamp(e.sessionMinutes.value, 10, 30) * 60,
      level = +e.focusLevel.value;
    const merge = context.createChannelMerger(2),
      compress = context.createDynamicsCompressor(),
      master = context.createGain();
    compress.threshold.value = -18;
    compress.ratio.value = 3;
    master.gain.setValueAtTime(0, context.currentTime);
    master.gain.linearRampToValueAtTime(
      clamp(e.masterVol.value, 0, 0.7),
      context.currentTime + 2,
    );
    const duck = context.createGain(),
      voice = context.createGain();
    voice.gain.value = clamp(e.voiceVol.value, 0, 1);
    merge.connect(duck).connect(compress).connect(master);
    voice.connect(master);
    master.connect(context.destination);
    const osc: (OscillatorNode | AudioBufferSourceNode)[] = [];
    const profiles: [
      number,
      number,
      number,
      OscillatorType,
      string,
      number,
      number,
      number,
    ][] = [
      [220, 1.5, 2, "sine", "white", 350, 0.018, 0.06],
      [196, 2, 3, "triangle", "white", 523, 0.031, 0.08499999999999999],
      [247, 1.25, 2.5, "sine", "white", 696, 0.044, 0.11],
      [174, 1.333, 4, "sine", "pink", 869, 0.056999999999999995, 0.135],
      [294, 1.618, 3.5, "triangle", "pink", 1042, 0.06999999999999999, 0.16],
      [165, 2.5, 2, "sine", "pink", 1215, 0.083, 0.06],
      [147, 1.75, 3, "triangle", "brown", 1388, 0.096, 0.08499999999999999],
      [185, 1.5, 2.5, "sine", "brown", 1561, 0.109, 0.11],
      [131, 2, 4, "sine", "brown", 1734, 0.122, 0.135],
      [110, 1.25, 3.5, "triangle", "white", 1907, 0.018, 0.16],
      [156, 1.333, 2, "sine", "white", 2080, 0.031, 0.06],
      [208, 1.618, 3, "triangle", "white", 353, 0.044, 0.08499999999999999],
      [139, 2.5, 2.5, "sine", "pink", 526, 0.056999999999999995, 0.11],
      [123, 1.75, 4, "sine", "pink", 699, 0.06999999999999999, 0.135],
      [82, 1.5, 3.5, "triangle", "pink", 872, 0.083, 0.16],
      [98, 2, 2, "sine", "brown", 1045, 0.096, 0.06],
      [117, 1.25, 3, "triangle", "brown", 1218, 0.109, 0.08499999999999999],
      [146, 1.333, 2.5, "sine", "brown", 1391, 0.122, 0.11],
      [175, 1.618, 4, "sine", "white", 1564, 0.018, 0.135],
      [104, 2.5, 3.5, "triangle", "white", 1737, 0.031, 0.16],
      [130, 1.75, 2, "sine", "white", 1910, 0.044, 0.06],
      [
        87,
        1.5,
        3,
        "triangle",
        "pink",
        2083,
        0.056999999999999995,
        0.08499999999999999,
      ],
      [93, 2, 2.5, "sine", "pink", 356, 0.06999999999999999, 0.11],
      [112, 1.25, 4, "sine", "pink", 529, 0.083, 0.135],
      [126, 1.333, 3.5, "triangle", "brown", 702, 0.096, 0.16],
      [76, 1.618, 2, "sine", "brown", 875, 0.109, 0.06],
      [164, 2.5, 3, "triangle", "brown", 1048, 0.122, 0.08499999999999999],
      [108, 1.75, 2.5, "sine", "white", 1221, 0.018, 0.11],
      [144, 1.5, 4, "sine", "white", 1394, 0.031, 0.135],
      [192, 2, 3.5, "triangle", "white", 1567, 0.044, 0.16],
      [128, 1.25, 2, "sine", "pink", 1740, 0.056999999999999995, 0.06],
      [
        96,
        1.333,
        3,
        "triangle",
        "pink",
        1913,
        0.06999999999999999,
        0.08499999999999999,
      ],
      [160, 1.618, 2.5, "sine", "pink", 2086, 0.083, 0.11],
      [120, 2.5, 4, "sine", "brown", 359, 0.096, 0.135],
      [180, 1.75, 3.5, "triangle", "brown", 532, 0.109, 0.16],
    ];
    const [base, r2, r3, wave, color, cutoff, rate, pulse] =
      profiles[level - 1];
    const now = context.currentTime;
    function tone(
      hz: number,
      gain: number,
      scale: number,
      type: OscillatorType,
    ) {
      const left = context.createOscillator(),
        right = context.createOscillator(),
        gl = context.createGain(),
        gr = context.createGain();
      left.type = right.type = type;
      left.frequency.value = hz;
      right.frequency.setValueAtTime(hz + b0(level), now);
      right.frequency.linearRampToValueAtTime(hz + b1(level), now + duration);
      gl.gain.value = gr.gain.value = gain;
      left.connect(gl).connect(merge, 0, 0);
      right.connect(gr).connect(merge, 0, 1);
      const lfo = context.createOscillator(),
        depth = context.createGain();
      lfo.frequency.value = rate * scale;
      depth.gain.value = Math.min(+e.modDepth.value, b1(level) * 0.35) * scale;
      lfo.connect(depth).connect(right.frequency);
      const trem = context.createOscillator(),
        amp = context.createGain();
      trem.frequency.value = rate * (1 + scale);
      amp.gain.value = gain * pulse;
      trem.connect(amp);
      amp.connect(gl.gain);
      amp.connect(gr.gain);
      osc.push(left, right, lfo, trem);
    }
    const harmonic = clamp(e.harmonicMix.value, 0, 1);
    tone(base, 0.025, 1, "sine");
    tone(base * r2, 0.012 * harmonic, 0.65, "sine");
    tone(base * r3, 0.006 * harmonic, 0.4, "sine");
    const palette = [
      "white",
      "pink",
      "brown",
      "green",
      "grey",
      "blue",
      "violet",
    ];
    const primary = [
      3, 1, 4, 0, 3, 1, 2, 3, 4, 2, 1, 3, 4, 2, 2, 3, 1, 4, 3, 2, 4, 2, 2, 3, 1,
      2, 3, 4, 1, 3, 2, 4, 3, 1, 4,
    ][level - 1];
    const weights = palette.map((_, i) =>
      i === primary
        ? 0.55
        : i === (primary + 1) % 5
          ? 0.23
          : i === (primary + 3) % 5
            ? 0.14
            : i < 5
              ? 0.035
              : 0.005,
    );
    const noiseMix = context.createGain();
    noiseMix.gain.value = clamp(e.noiseVol.value, 0, 0.5) * 1.5;
    const split = context.createChannelSplitter(2);
    noiseMix.connect(split);
    split.connect(merge, 0, 0);
    split.connect(merge, 1, 1);
    for (let k = 0; k < palette.length; k++) {
      if (weights[k] < 0.01) continue;
      const buffer = noiseBuffer(context, k);
      const src = context.createBufferSource(),
        filter = context.createBiquadFilter(),
        gain = context.createGain();
      src.buffer = buffer;
      src.loop = true;
      filter.type = k === 3 ? "bandpass" : k === 4 ? "lowshelf" : "lowpass";
      filter.frequency.value =
        k === 3 ? 500 : k === 4 ? 220 : k >= 5 ? 3200 : Math.max(650, cutoff);
      filter.Q.value = 0.55;
      if (k === 4) filter.gain.value = 5;
      gain.gain.value = weights[k];
      src.connect(filter).connect(gain).connect(noiseMix);
      osc.push(src);
      const drift = context.createOscillator(),
        depth = context.createGain();
      drift.frequency.value = 0.025 + k * 0.007;
      depth.gain.value = weights[k] * 0.18;
      drift.connect(depth).connect(gain.gain);
      osc.push(drift);
    }
    const target = clamp(e.masterVol.value, 0, 0.7);
    master.gain.cancelScheduledValues(now);
    master.gain.setValueAtTime(0, now);
    master.gain.linearRampToValueAtTime(target, now + 3);
    master.gain.setValueAtTime(target, now + duration - 8);
    master.gain.linearRampToValueAtTime(0, now + duration);
    const all: AudioSession = {
      context,
      duration,
      osc,
      master,
      timer: null,
      started: 0,
      level,
      stopping: false,
      duck,
      voice,
      mode: e.speechMode.value,
      played: new Set(),
    };
    osc.forEach((x) => x.start());
    return all;
  }
  function updateControls() {
    const active = !!running;
    e.startBtn.disabled = active;
    e.pauseBtn.disabled = !running || running.context.state === "suspended";
    e.resumeBtn.disabled = !running || running.context.state !== "suspended";
    e.stopBtn.disabled = !active;
  }
  async function start() {
    if (running) return;
    try {
      lastBlob = null;
      parts = [];
      lastLevel = +e.focusLevel.value;
      e.downloadArea.replaceChildren();
      const Audio =
        window.AudioContext || (window as LegacyWindow).webkitAudioContext;
      if (!Audio) throw Error("Web Audio is unavailable.");
      if (!sharedContext || sharedContext.state === "closed")
        sharedContext = new Audio();
      const unlock = sharedContext.resume();
      const session = createAudio();
      running = session;
      await unlock;
      if (session.context.state !== "running")
        throw Error(
          "Audio is blocked by the browser. Tap Start again and check the phone media volume.",
        );
      if (session.mode !== "silent" && admin?.value) {
        voiceStatus.textContent = "Loading approved Onyx recordings…";
        try {
          await preloadNarration(session, admin.value);
        } catch (err) {
          session.narrationError = errorMessage(err);
        }
        if (running !== session) return;
        voiceStatus.textContent =
          session.narrationError ||
          "Onyx narration ready (" + (session.buffers?.size ?? 0) + " tracks)";
      } else
        voiceStatus.textContent =
          "Narration is available for administrator testing only.";
      const now = session.context.currentTime,
        target = clamp(e.masterVol.value, 0, 0.7);
      const g = session.master.gain,
        current = g.value;
      g.cancelScheduledValues(now);
      g.setValueAtTime(current, now);
      g.linearRampToValueAtTime(
        target,
        now + Math.max(0.05, 3 * (1 - current / (target || 1))),
      );
      session.master.gain.setValueAtTime(target, now + session.duration - 8);
      session.master.gain.linearRampToValueAtTime(0, now + session.duration);
      const mime = preferredMime();
      lastMime = mime || "";
      recorder = null;
      session.started = session.context.currentTime;
      narrativeTick(session, 0);
      session.timer = setInterval(() => {
        if (running !== session) return;
        const rem = Math.max(
          0,
          session.duration - (session.context.currentTime - session.started),
        );
        e.timer.textContent = fmt(rem);
        if (session.context.state === "running" && rem > 0)
          narrativeTick(session, session.duration - rem);
        if (rem <= 0) stop();
      }, 250);
      updateControls();
      status(
        session.narrationError
          ? "Playing tones; " + session.narrationError
          : "Playing. Audio downloads disabled.",
      );
    } catch (err) {
      status("Audio start failed: " + errorMessage(err), true);
      if (running) await stop();
    }
  }
  async function pause() {
    if (!running) return;
    try {
      if (recorder?.state === "recording") recorder.pause();
      await running.context.suspend();
      if (window.speechSynthesis) speechSynthesis.cancel();
      updateControls();
      status("Paused.");
    } catch (err) {
      status(errorMessage(err), true);
    }
  }
  async function resume() {
    if (!running) return;
    try {
      await running.context.resume();
      if (recorder?.state === "paused") recorder.resume();
      updateControls();
      status("Playing.");
    } catch (err) {
      status(errorMessage(err), true);
    }
  }
  async function finishRecording(
    activeRecorder: MediaRecorder | null,
  ): Promise<void> {
    if (!activeRecorder || activeRecorder.state === "inactive") return;
    try {
      await new Promise<void>((resolve) => {
        const timeout = setTimeout(resolve, 2000);
        activeRecorder.addEventListener(
          "stop",
          () => {
            clearTimeout(timeout);
            resolve();
          },
          { once: true },
        );
        activeRecorder.stop();
      });
    } catch {}
  }
  async function stop() {
    if (!running || running.stopping) return;
    const session = running;
    session.stopping = true;
    if (session.timer !== null) clearInterval(session.timer);
    if (window.speechSynthesis) speechSynthesis.cancel();
    await finishRecording(recorder);
    const type = recorder?.mimeType || lastMime || "audio/webm";
    lastBlob = parts.length ? new Blob(parts, { type }) : null;
    lastMime = type;
    session.osc.forEach((n) => {
      try {
        n.stop();
      } catch {}
    });
    try {
      session.master.disconnect();
    } catch {}
    try {
      await session.context.suspend();
    } catch {}
    running = null;
    recorder = null;
    updateControls();
    refresh();
    status("Stopped.");
  }
  function exportAudio() {
    if (running) {
      status("Stop the current session before exporting.", true);
      return;
    }
    if (!lastBlob) {
      status("No recording available. Start and stop a session first.", true);
      return;
    }
    const ext = lastMime.includes("mp4")
      ? "m4a"
      : lastMime.includes("ogg")
        ? "ogg"
        : lastMime.includes("webm")
          ? "webm"
          : "audio";
    download(
      lastBlob,
      "focus_" + String(lastLevel).padStart(2, "0") + "." + ext,
    );
  }
  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    promptEvent = event as InstallPromptEvent;
  });
  e.installBtn.addEventListener("click", async () => {
    if (promptEvent) {
      await promptEvent.prompt();
      promptEvent = null;
    } else
      status(
        "On iPhone, open in Safari and choose Share → Add to Home Screen.",
      );
  });
  const handlers = {
    recommendBtn: recommend,
    saveOutcomeBtn: saveOutcome,
    exportHistoryBtn: () =>
      download(
        new Blob([JSON.stringify(history(), null, 2)], {
          type: "application/json",
        }),
        "focus-history.json",
      ),
    clearHistoryBtn: () => {
      localStorage.removeItem(key());
      refresh();
      status("Local history cleared.");
    },
    saveSyncConfigBtn: saveCfg,
    signUpBtn: () => authAction("signup"),
    signInBtn: () => authAction("signin"),
    signOutBtn: signOut,
    pushCloudBtn: push,
    pullCloudBtn: pull,
    startBtn: start,
    pauseBtn: pause,
    resumeBtn: resume,
    stopBtn: stop,
    exportBtn: exportAudio,
  };
  Object.entries(handlers).forEach(([id, fn]) =>
    element(id, "button").addEventListener("click", fn),
  );
  e.focusLevel.addEventListener("change", async () => {
    if (running) {
      await stop();
      refresh();
      await start();
    } else refresh();
  });
  e.sessionMinutes.addEventListener("change", () => {
    if (!running) refresh();
  });
  const cfg = syncCfg();
  e.supabaseUrl.value = cfg.url || "";
  e.supabaseKey.value = cfg.key || "";
  e.exportBtn.hidden = true;
  e.exportBtn.disabled = true;
  authState();
  recommend();
  refresh();
  updateControls();
  if ("serviceWorker" in navigator)
    navigator.serviceWorker.register("./sw.js").catch(() => {});
})();
