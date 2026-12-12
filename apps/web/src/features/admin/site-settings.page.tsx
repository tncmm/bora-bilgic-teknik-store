import { Button, InputField } from '@bora/ui';
import type { SiteSettings } from '@bora/types';
import { useCallback, useEffect, useState } from 'react';
import { useOutletContext } from 'react-router-dom';

import { useSession } from '../../app/providers/SessionProvider';
import { useToast } from '../../app/providers/ToastProvider';
import { api } from '../../shared/api/client';
import type { AdminOutletContext } from '../../shared/components/AdminChrome';

/** Formda düzenlenen alanlar; boş string "kartı gizle" anlamına gelir. */
const EMPTY_SETTINGS: SiteSettings = {
  maintenanceMode: false,
  maintenanceMessage: '',
  contactHeroTitle: '',
  contactHeroDescription: '',
  contactAddress: '',
  contactPhone: '',
  contactEmail: '',
  contactWhatsapp: '',
  contactMapUrl: '',
  contactHoursDays: '',
  contactHoursTime: '',
  contactRemoteNote: '',
  contactCorporateNote: '',
};

const FIELDS: Array<{ key: keyof SiteSettings; label: string; hint?: string; type?: 'text' | 'textarea' }> = [
  { key: 'contactHeroTitle', label: 'Sayfa Başlığı' },
  { key: 'contactHeroDescription', label: 'Sayfa Açıklaması', type: 'textarea' },
  { key: 'contactAddress', label: 'Adres', type: 'textarea' },
  { key: 'contactPhone', label: 'Telefon' },
  { key: 'contactEmail', label: 'E-posta' },
  { key: 'contactWhatsapp', label: 'WhatsApp Numarası', hint: 'Boşsa WhatsApp bağlantısı gizlenir (örn. +90 5xx...)' },
  { key: 'contactMapUrl', label: 'Harita Embed URL', hint: 'Google Maps iframe adresi; boşsa harita gizlenir' },
  { key: 'contactHoursDays', label: 'Çalışma Günleri' },
  { key: 'contactHoursTime', label: 'Çalışma Saatleri' },
  { key: 'contactRemoteNote', label: 'Uzaktan Destek Notu' },
  { key: 'contactCorporateNote', label: 'Kurumsal Satış Metni', type: 'textarea' },
];

export function AdminSiteSettingsPage() {
  const { token } = useSession();
  const { showToast } = useToast();
  const { setMaintenanceOn } = useOutletContext<AdminOutletContext>();
  const [form, setForm] = useState<SiteSettings>(EMPTY_SETTINGS);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(true);

  const loadSettings = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    setLoadError(null);
    try {
      const settings = await api.getAdminSiteSettings(token);
      setForm({ ...EMPTY_SETTINGS, ...settings });
    } catch (error) {
      setLoadError((error as Error).message);
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    void Promise.resolve().then(loadSettings);
  }, [loadSettings]);

  function updateField(key: keyof SiteSettings, value: string) {
    setForm((current) => ({ ...current, [key]: value }));
  }

  async function handleSubmit() {
    if (!token || loading || saving) return;

    setSaving(true);
    try {
      const saved = await api.updateAdminSiteSettings(token, form);
      setForm({ ...EMPTY_SETTINGS, ...saved });
      setMaintenanceOn(Boolean(saved.maintenanceMode));
      showToast({ tone: 'success', title: 'İletişim bilgileri kaydedildi', description: 'Değişiklikler /iletisim sayfasında yayında.' });
    } catch (error) {
      showToast({ tone: 'error', title: 'Kaydedilemedi', description: (error as Error).message });
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="admin-page">
      <div className="admin-headline">
        <div>
          <h1>Site ayarları</h1>
          <p>Mağazanın iletişim bilgilerini ve bakım modunu yönetin.</p>
        </div>
      </div>

      {loading ? (
        <p className="admin-loading" role="status">Site ayarları yükleniyor…</p>
      ) : loadError ? (
        <div className="admin-card admin-alert-error admin-alert-error--actions" role="alert">
          <span>{loadError}</span>
          <Button onClick={() => void loadSettings()} type="button" variant="secondary">Tekrar dene</Button>
        </div>
      ) : (
        <form className="admin-form-stack admin-settings-form" onSubmit={(event) => { event.preventDefault(); void handleSubmit(); }}>
          <section className="admin-card">
            <header className="admin-card__head">
              <h2>Bakım modu</h2>
              <p>Bakım modu etkinleştirildiğinde ziyaretçiler mağaza yerine bakım mesajını görür.</p>
            </header>
            <label className="admin-switch-row">
              <input
                checked={Boolean(form.maintenanceMode)}
                onChange={(event) => setForm((current) => ({ ...current, maintenanceMode: event.target.checked }))}
                type="checkbox"
              />
              <span aria-hidden="true" className="admin-switch" />
              <strong>{form.maintenanceMode ? 'Bakım modu açık' : 'Bakım modu kapalı'}</strong>
            </label>
            <label className="admin-field">
              <span>Bakım mesajı</span>
              <textarea
                className="ui-textarea"
                onChange={(event) => setForm((current) => ({ ...current, maintenanceMessage: event.target.value }))}
                rows={2}
                value={form.maintenanceMessage ?? ''}
              />
            </label>
          </section>
          <section className="admin-card">
            <header className="admin-card__head">
              <h2>İletişim bilgileri</h2>
              <p>Boş alanlar mağazanın iletişim sayfasında gizlenir.</p>
            </header>
            <div className="admin-form-grid">
              {FIELDS.map((field) =>
                field.type === 'textarea' ? (
                  <div className={field.key === 'contactAddress' ? 'full' : ''} key={field.key}>
                    <label className="admin-field">
                      <span>{field.label}</span>
                      <textarea
                        className="ui-textarea"
                        onChange={(event) => updateField(field.key, event.target.value)}
                        rows={field.key === 'contactAddress' ? 3 : 2}
                        value={String(form[field.key] ?? '')}
                      />
                      {field.hint ? <small>{field.hint}</small> : null}
                    </label>
                  </div>
                ) : (
                  <InputField
                    key={field.key}
                    label={field.label}
                    onChange={(event) => updateField(field.key, event.target.value)}
                    value={String(form[field.key] ?? '')}
                  />
                ),
              )}
            </div>
          </section>
          <div className="admin-settings-actions">
            <Button disabled={saving} type="submit">
              {saving ? 'Kaydediliyor…' : 'Ayarları kaydet'}
            </Button>
          </div>
        </form>
      )}
    </div>
  );
}
