import { Button, InputField, TextareaField } from '@bora/ui';
import { useState } from 'react';
import type { FormEvent } from 'react';
import { Link } from 'react-router-dom';

import { useSession } from '../../app/providers/SessionProvider';
import { api } from '../../shared/api/client';

export function ProductQuoteForm({ productId }: { productId: string }) {
  const { token, user } = useSession();
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<{ ticketNumber: string; trackingToken: string } | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;

    const fields = new FormData(event.currentTarget);
    setSubmitting(true);
    setError(null);
    try {
      const result = await api.createSupportTicket({
        category: 'teklif',
        productId,
        name: String(fields.get('name') ?? '').trim(),
        email: String(fields.get('email') ?? '').trim(),
        quantity: Number(fields.get('quantity')),
        message: String(fields.get('message') ?? '').trim(),
      }, token ?? undefined);
      setCreated({ ticketNumber: result.ticketNumber, trackingToken: result.trackingToken });
    } catch (nextError) {
      setError((nextError as Error).message);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section aria-labelledby="teklif-baslik" className="dji-quote-form" id="teklif">
      <h2 id="teklif-baslik">Teklif talebi</h2>
      {created ? (
        <div role="status">
          <p>Talebiniz alındı. Talep numaranız <strong>{created.ticketNumber}</strong>.</p>
          <Link className="ui-button ui-button--secondary" to={`/destek-takip/${created.trackingToken}`}>Talebimi Takip Et</Link>
        </div>
      ) : (
        <form aria-labelledby="teklif-baslik" onSubmit={(event) => void submit(event)}>
          <InputField autoComplete="name" defaultValue={user ? `${user.firstName} ${user.lastName}`.trim() : ''} label="Ad soyad" maxLength={80} minLength={2} name="name" required />
          <InputField autoComplete="email" defaultValue={user?.email} label="E-posta" name="email" required type="email" />
          <InputField defaultValue="1" label="Adet" max={9999} min={1} name="quantity" required step={1} type="number" />
          <TextareaField label="İhtiyaç notu (isteğe bağlı)" maxLength={2000} name="message" rows={3} />
          {error ? <p role="alert">{error}</p> : null}
          <Button disabled={submitting} type="submit">{submitting ? 'Gönderiliyor...' : 'Talebi Gönder'}</Button>
        </form>
      )}
    </section>
  );
}
