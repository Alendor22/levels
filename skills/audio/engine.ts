/** Reusable experimental presets; not validated medical entrainment. */
export const focusNames = [
  "Orientation",
  "Initial Relaxation",
  "Attentional Coherence",
  "Quieting",
  "Sensory Softening",
  "Body Release",
  "Breath Synchrony",
  "Inner Observation",
  "Threshold State",
  "Mind Awake / Body Asleep",
  "Access Channel",
  "Expanded Awareness",
  "Stabilized Expansion",
  "Detachment",
  "No-Time Drift",
  "Deep Stillness",
  "Imagery Field",
  "Heart-Centered Calm",
  "Intuitive Receptivity",
  "Transition Edge",
  "Bridge",
  "Reentry Drift",
  "Recent Transition Zone",
  "Belief-System Field I",
  "Belief-System Field II",
  "Recovery / Reframing",
  "Rest / Reception",
  "Integration Field",
  "Contemplative Depth",
  "Symbolic Cognition",
  "Expanded Interior Space",
  "Transpersonal Quiet",
  "Nonlocal Perspective",
  "Unity Drift",
  "Open-Field Awareness",
];
export function beatHz(level: number) {
  const n = Math.max(1, Math.min(35, Math.round(level)));
  return n <= 3
    ? 14 - (n - 1)
    : n <= 10
      ? 11.5 - (n - 4) * 0.5
      : n <= 15
        ? 7.5 - (n - 11) * 0.5
        : n <= 21
          ? 5 - (n - 16) * 0.35
          : n <= 27
            ? 3 - (n - 22) * 0.22
            : Math.max(0.7, 1.7 - (n - 28) * 0.12);
}
export function preset(level: number) {
  return {
    level,
    displayName: focusNames[level - 1],
    beatStartHz: beatHz(level),
    beatEndHz: Math.max(0.65, beatHz(level) * 0.92),
    carrierHz: 90,
  };
}
