import { Button, EmptyState, InputField, TextareaField } from '@bora/ui';
import { PRODUCT_MEDIA_IMAGE_MIME_TYPES, type Campaign } from '@bora/types';
import { useEffect, useState } from 'react';

import { useSession } from '../../app/providers/SessionProvider';
import { useToast } from '../../app/providers/ToastProvider';
import { api } from '../../shared/api/client';
import { AdminIcon } from '../../shared/components/AdminIcon';
import { AdminDialog } from './admin-ui';

interface CampaignDraft {
  title: string;
  badge: string;
  description: string;
  linkUrl: string;
  imageUrl: string;
  sortOrder: string;
}

const emptyDraft: CampaignDraft = { title: '', badge: '', description: '', linkUrl: '', imageUrl: '', sortOrder: '0' };

export function AdminCampaignsPage() {
  const { token } = useSession();
  const { showToast } = useToast();
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [draft, setDraft] = useState<CampaignDraft>(emptyDraft);
  const [editorOpen, setEditorOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [imageUploading, setImageUploading] = useState(false);

  async function handleImageUpload(file: File) {
    if (!token) return;

    try {
      setImageUploading(true);
      const base64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
        reader.onerror = () => reject(new Error('Dosya okunamadı.'));
        reader.readAsDataURL(file);
      });
      const uploaded = await api.uploadAdminMedia(token, { kind: 'image', fileName: file.name, mimeType: file.type, base64 });
      setDraft((v) => ({ ...v, imageUrl: uploaded.url }));
      showToast({ tone: 'success', title: 'Görsel yüklendi' });
    } catch (error) {
      showToast({ tone: 'error', title: 'Yükleme başarısız', description: (error as Error).message });
    } finally {
      setImageUploading(false);
    }
  }

  async function loadCampaigns() {
    if (!token) return;
    try {
      const items = await api.listAdminCampaigns(token);
      setCampaigns(items);
      setLoadError(null);
    } catch (error) {
      setLoadError((error as Error).message);
      showToast({ tone: 'error', title: 'Kampanyalar yüklenemedi', description: (error as Error).message });
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void Promise.resolve().then(() => loadCampaigns());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  function closeEditor() {
    setEditorOpen(false);
    setEditingId(null);
    setDraft(emptyDraft);
  }

  function startEdit(campaign: Campaign) {
    setEditingId(campaign.id);
    setEditorOpen(true);
    setDraft({
      title: campaign.title,
      badge: campaign.badge ?? '',
      description: campaign.description ?? '',
      linkUrl: campaign.linkUrl ?? '',
      imageUrl: campaign.imageUrl ?? '',
      sortOrder: String(campaign.sortOrder),
    });
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!token || busy || imageUploading || !draft.title.trim()) return;

    setBusy(true);
    try {
      const payload = {
        title: draft.title.trim(),
        badge: draft.badge.trim() || null,
        description: draft.description.trim() || null,
        linkUrl: draft.linkUrl.trim() || null,
        imageUrl: draft.imageUrl.trim() || null,
        sortOrder: Number(draft.sortOrder) || 0,
      };

      if (editingId) {
        await api.updateAdminCampaign(token, editingId, payload);
      } else {
        await api.createAdminCampaign(token, payload);
      }

      closeEditor();
      await loadCampaigns();
      showToast({ tone: 'success', title: editingId ? 'Kampanya güncellendi' : 'Kampanya eklendi' });
    } catch (error) {
      showToast({ tone: 'error', title: 'Kaydedilemedi', description: (error as Error).message });
    } finally {
      setBusy(false);
    }
  }

  async function toggleActive(campaign: Campaign) {
    if (!token) return;
    try {
      await api.updateAdminCampaign(token, campaign.id, { isActive: !campaign.isActive });
      await loadCampaigns();
    } catch (error) {
      showToast({ tone: 'error', title: 'Yayın durumu güncellenemedi', description: (error as Error).message });
    }
  }

  async function handleDelete(campaign: Campaign) {
    if (!token) return;
    if (!window.confirm(`"${campaign.title}" kampanyasını silmek istediğinize emin misiniz?`)) return;
    try {
      await api.deleteAdminCampaign(token, campaign.id);
      await loadCampaigns();
      showToast({ tone: 'success', title: 'Kampanya silindi' });
    } catch (error) {
      showToast({ tone: 'error', title: 'Kampanya silinemedi', description: (error as Error).message });
    }
  }

  return (
    <div className="admin-page">
      <header className="admin-headline">
        <div>
          <h1>Kampanyalar</h1>
          <p>Mağaza vitrininin kampanyalarını ve yayın durumunu yönetin.</p>
        </div>
        <Button onClick={() => setEditorOpen(true)} type="button"><AdminIcon name="plus" /> Yeni kampanya</Button>
      </header>

      <div className="admin-card admin-card--flush">
        <div className="admin-card__head">
          <h2>Kampanya Listesi</h2>
        </div>
        {loading ? (
          <p className="admin-loading" role="status">Kampanyalar yükleniyor…</p>
        ) : loadError ? (
          <>
            <EmptyState description={loadError} title="Veriler yüklenemedi" />
            <div style={{ paddingBottom: '1.5rem', textAlign: 'center' }}>
              <Button onClick={() => void loadCampaigns()}>Tekrar Dene</Button>
            </div>
          </>
        ) : campaigns.length === 0 ? (
          <EmptyState description="Henüz kampanya eklenmemiş." title="Kampanya yok" />
        ) : (
          <div aria-label="Kampanyalar tablosu" className="admin-table admin-table--flat" role="region" tabIndex={0}>
            <table>
              <thead>
                <tr>
                  <th>Başlık</th>
                  <th>Rozet</th>
                  <th style={{ textAlign: 'center' }}>Aktif</th>
                  <th style={{ textAlign: 'right' }}>İşlemler</th>
                </tr>
              </thead>
              <tbody>
                {campaigns.map((campaign) => (
                  <tr key={campaign.id}>
                    <td>
                      <div className="admin-content-identity">
                        {campaign.imageUrl ? <img alt="" className="admin-content-preview" loading="lazy" src={campaign.imageUrl} /> : null}
                        <strong>{campaign.title}</strong>
                      </div>
                      {campaign.description ? <div className="text-muted">{campaign.description}</div> : null}
                    </td>
                    <td>{campaign.badge ?? '—'}</td>
                    <td style={{ textAlign: 'center' }}>
                      <button className="admin-switch-wrap" onClick={() => void toggleActive(campaign)} type="button" aria-label={`${campaign.title} yayın durumu`} aria-pressed={campaign.isActive}>
                        <span className={campaign.isActive ? 'order-badge order-badge--payment-paid' : 'order-badge'}>{campaign.isActive ? 'Aktif' : 'Pasif'}</span>
                      </button>
                    </td>
                    <td style={{ textAlign: 'right' }}>
                      <div className="admin-table__actions" style={{ justifyContent: 'flex-end' }}>
                        <Button onClick={() => startEdit(campaign)} variant="secondary">Düzenle</Button>
                        <Button onClick={() => void handleDelete(campaign)} variant="ghost">Sil</Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      {editorOpen ? (
        <AdminDialog busy={busy || imageUploading} labelledBy="admin-campaign-title" onDismiss={closeEditor}>
          <div className="admin-card__head">
            <h2 id="admin-campaign-title">{editingId ? 'Kampanyayı düzenle' : 'Yeni kampanya'}</h2>
          </div>
          <form className="admin-form-grid" onSubmit={handleSubmit}>
            <InputField label="Başlık" required onChange={(e) => setDraft((v) => ({ ...v, title: e.target.value }))} value={draft.title} />
            <InputField label="Rozet (örn: %20'ye varan)" onChange={(e) => setDraft((v) => ({ ...v, badge: e.target.value }))} value={draft.badge} />
            <InputField label="Link (opsiyonel, /kategori/...)" onChange={(e) => setDraft((v) => ({ ...v, linkUrl: e.target.value }))} value={draft.linkUrl} />
            <div className="full">
              <InputField label="Arka plan görseli URL (opsiyonel)" onChange={(e) => setDraft((v) => ({ ...v, imageUrl: e.target.value }))} value={draft.imageUrl} />
              <label className="media-tile__upload admin-media-picker">
                {imageUploading ? 'Yükleniyor...' : 'Görsel yükle'}
                <input
                  accept={PRODUCT_MEDIA_IMAGE_MIME_TYPES.join(',')}
                  className="visually-hidden"
                  disabled={imageUploading || busy}
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    if (!file) return;
                    void handleImageUpload(file);
                    event.currentTarget.value = '';
                  }}
                  type="file"
                />
              </label>
              {draft.imageUrl ? <img alt="Önizleme" src={draft.imageUrl} className="admin-media-preview" /> : null}
            </div>
            <InputField label="Sıra" onChange={(e) => setDraft((v) => ({ ...v, sortOrder: e.target.value }))} type="number" value={draft.sortOrder} />
            <div className="full">
              <TextareaField label="Açıklama (opsiyonel)" onChange={(e) => setDraft((v) => ({ ...v, description: e.target.value }))} value={draft.description} />
            </div>
            <div className="full admin-modal-actions">
              <Button disabled={busy || imageUploading} onClick={closeEditor} type="button" variant="secondary">Vazgeç</Button>
              <Button disabled={busy || imageUploading} type="submit">{busy ? 'Kaydediliyor…' : 'Kaydet'}</Button>
            </div>
          </form>
        </AdminDialog>
      ) : null}
    </div>
  );
}
