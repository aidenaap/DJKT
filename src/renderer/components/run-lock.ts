/** A run that changes the project's tracks. */
export type RunName = 'Import' | 'Matching' | 'Downloads' | 'Analysis' | 'Export' | 'DJ set export';

/**
 * One run per project at a time. While one runs, the other steps' actions and the track panel's actions are disabled,
 * so two runs never change the same tracks at once.
 */
export function createRunLock() {
  let owner: RunName | null = null;
  const listeners = new Set<() => void>();
  return {
    /** The run in progress, or null. */
    owner: (): RunName | null => owner,
    /** True while a run other than `name` is in progress. */
    blocks: (name?: RunName): boolean => owner !== null && owner !== name,
    set(name: RunName, running: boolean): void {
      const next = running ? name : owner === name ? null : owner;
      if (next === owner) return;
      owner = next;
      for (const listener of listeners) listener();
    },
    onChange(listener: () => void): () => void {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

export type RunLock = ReturnType<typeof createRunLock>;

export const lockMessage = (owner: RunName) => `${owner} is running. Other steps and track changes are available when it finishes.`;
