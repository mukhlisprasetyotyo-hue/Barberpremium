import { create } from 'zustand';

export type DialogTone = 'danger' | 'warning' | 'brand';

export interface ConfirmOptions {
  title: string;
  /** Short explanation of the consequences. */
  message?: string;
  /** Optional key/value summary rows shown in a box (e.g. amount, tenant). */
  details?: Array<{ label: string; value: string }>;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: DialogTone;
}

export interface PromptOptions extends ConfirmOptions {
  label?: string;
  placeholder?: string;
  /** Minimum trimmed length; 0 means optional. */
  minLength?: number;
  /** Quick-pick chips that fill the field. */
  presets?: string[];
  multiline?: boolean;
  defaultValue?: string;
}

type DialogRequest =
  | { kind: 'confirm'; options: ConfirmOptions; resolve: (ok: boolean) => void }
  | { kind: 'prompt'; options: PromptOptions; resolve: (value: string | null) => void };

interface DialogState {
  current: DialogRequest | null;
  open: (req: DialogRequest) => void;
  close: () => void;
}

export const useDialogStore = create<DialogState>((set, get) => ({
  current: null,
  open: (req) => {
    // Resolve any dialog that is still open as cancelled before replacing it.
    const prev = get().current;
    if (prev) {
      if (prev.kind === 'confirm') prev.resolve(false);
      else prev.resolve(null);
    }
    set({ current: req });
  },
  close: () => set({ current: null }),
}));

/**
 * Promise-based replacement for `window.confirm`.
 * `if (!(await confirmDialog({ title: 'Hapus?' }))) return;`
 */
export function confirmDialog(options: ConfirmOptions): Promise<boolean> {
  return new Promise((resolve) => {
    useDialogStore.getState().open({ kind: 'confirm', options, resolve });
  });
}

/**
 * Promise-based replacement for `window.prompt`. Resolves `null` when cancelled
 * (never submits on cancel), otherwise the trimmed value.
 */
export function promptDialog(options: PromptOptions): Promise<string | null> {
  return new Promise((resolve) => {
    useDialogStore.getState().open({ kind: 'prompt', options, resolve });
  });
}
