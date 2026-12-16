/** Look up a required element and verify its HTML tag at runtime. */
export function element<K extends keyof HTMLElementTagNameMap>(
  id: string,
  tag: K,
): HTMLElementTagNameMap[K] {
  const node = document.getElementById(id);
  if (!node || node.tagName.toLowerCase() !== tag) {
    throw new Error(`Expected <${tag}> for #${id}`);
  }
  return node as HTMLElementTagNameMap[K];
}

export function elements<
  K extends keyof HTMLElementTagNameMap,
  I extends string,
>(tag: K, ids: readonly I[]): { [P in I]: HTMLElementTagNameMap[K] } {
  return Object.fromEntries(ids.map((id) => [id, element(id, tag)])) as {
    [P in I]: HTMLElementTagNameMap[K];
  };
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
