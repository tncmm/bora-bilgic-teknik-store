import type { Product } from '@bora/types';
import { useLayoutEffect, useRef, type ComponentProps, type ReactNode } from 'react';

import { AdminIcon } from '../../shared/components/AdminIcon';

export function AdminSearch({ className, ...props }: ComponentProps<'input'>) {
  return (
    <div className={['admin-search-field', className].filter(Boolean).join(' ')}>
      <AdminIcon name="search" />
      <input {...props} className="ui-input" type="search" />
    </div>
  );
}

export function ProductThumbnail({ product }: { product: Product }) {
  const primary = product.images.find((image) => image.isPrimary);
  const image = primary ?? product.images.find((item) => item.kind === 'image');
  const source = image?.kind === 'video' ? image.thumbnailUrl : image?.url;

  return (
    <span aria-hidden="true" className="admin-thumbnail">
      <AdminIcon name="products" />
      {source ? (
        <img alt="" loading="lazy" onError={(event) => { event.currentTarget.hidden = true; }} src={source} />
      ) : null}
    </span>
  );
}

export function AdminDialog({ children, className = '', labelledBy, onDismiss, busy = false }: {
  children: ReactNode;
  className?: string;
  labelledBy: string;
  onDismiss: () => void;
  busy?: boolean;
}) {
  const dialog = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const opener = document.activeElement;
    dialog.current?.focus();
    return () => { if (opener instanceof HTMLElement && opener.isConnected) opener.focus(); };
  }, []);

  return (
    <div className="admin-modal-backdrop">
      <div
        aria-labelledby={labelledBy}
        aria-modal="true"
        className={`admin-modal ${className}`}
        onKeyDown={(event) => {
          if (event.key === 'Escape' && !busy) {
            event.preventDefault();
            onDismiss();
          }
          if (event.key !== 'Tab') return;
          const focusable = Array.from(event.currentTarget.querySelectorAll<HTMLElement>(
            'button, input, select, textarea, a[href], [tabindex]',
          )).filter((element) => element.tabIndex >= 0 && !element.matches(':disabled') && element.getClientRects().length > 0);
          const first = focusable[0];
          const last = focusable.at(-1);
          const focused = document.activeElement;
          if (!first || !last) {
            event.preventDefault();
          } else if (event.shiftKey && (focused === first || focused === dialog.current)) {
            event.preventDefault();
            last.focus();
          } else if (!event.shiftKey && focused === last) {
            event.preventDefault();
            first.focus();
          }
        }}
        ref={dialog}
        role="dialog"
        tabIndex={-1}
      >
        {children}
      </div>
    </div>
  );
}
