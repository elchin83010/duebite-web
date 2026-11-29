import React from 'react';

export interface SnackbarMessage {
  id: number;
  message: string;
  actionLabel?: string;
  onAction?: () => void;
}

interface SnackbarProps {
  item: SnackbarMessage | null;
  onDismiss: () => void;
}

export const Snackbar: React.FC<SnackbarProps> = ({ item, onDismiss }) => {
  if (!item) return null;

  return (
    <div className="snackbar-container" role="status" aria-live="polite">
      <div className="snackbar">
        <span>{item.message}</span>
        {item.actionLabel && item.onAction ? (
          <button
            type="button"
            className="snackbar-action"
            onClick={() => {
              item.onAction?.();
              onDismiss();
            }}
          >
            {item.actionLabel}
          </button>
        ) : null}
      </div>
    </div>
  );
};
