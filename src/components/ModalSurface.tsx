import { useEffect, useRef, type HTMLAttributes } from 'react';

type Props = HTMLAttributes<HTMLDivElement> & { onDismiss: () => void };

export function ModalSurface({ onDismiss, children, ...props }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const previous = document.activeElement;
    ref.current?.focus();
    return () => {
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus();
    };
  }, []);

  return <div {...props} role="dialog" aria-modal="true" tabIndex={-1} ref={ref} onKeyDown={event => {
    if (event.defaultPrevented) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      onDismiss();
    } else if (event.key === 'Tab') {
      const controls = Array.from(event.currentTarget.querySelectorAll<HTMLElement>(
        'button:not(:disabled), a[href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]'
      )).filter(el => el.tabIndex >= 0 && el.getClientRects().length);
      const first = controls[0], last = controls[controls.length - 1];
      if (!first) event.preventDefault();
      else if (event.shiftKey && (event.target === first || event.target === ref.current)) {
        event.preventDefault(); last.focus();
      } else if (!event.shiftKey && event.target === last) {
        event.preventDefault(); first.focus();
      }
    }
  }}>{children}</div>;
}
