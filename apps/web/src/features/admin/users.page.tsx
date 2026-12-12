import { Button, EmptyState } from '@bora/ui';
import type { User } from '@bora/types';
import { useCallback, useEffect, useState } from 'react';

import { useSession } from '../../app/providers/SessionProvider';
import { api } from '../../shared/api/client';
import { AdminSearch } from './admin-ui';
import { normalizeAdminSearch } from './search';

export function AdminUsersPage() {
  const { token } = useSession();
  const [users, setUsers] = useState<User[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');

  const loadUsers = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    setError(null);
    try {
      setUsers(await api.getAdminUsers(token));
    } catch (nextError) {
      setError((nextError as Error).message);
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    void Promise.resolve().then(loadUsers);
  }, [loadUsers]);

  const query = normalizeAdminSearch(search);
  const visibleUsers = users.filter((user) => normalizeAdminSearch(`${user.firstName} ${user.lastName} ${user.email}`).includes(query));

  return (
    <div className="admin-page">
      <header className="admin-headline">
        <div>
          <h1>Kullanıcılar</h1>
          <p>Kayıtlı müşteri ve yönetici hesaplarını görüntüleyin.</p>
        </div>
      </header>

      <section aria-busy={loading} aria-label="Kullanıcı listesi" className="admin-card admin-card--flush">
        <div className="admin-toolbar">
          <AdminSearch aria-label="Kullanıcı ara" onChange={(event) => setSearch(event.target.value)} placeholder="Ad, soyad veya e-posta" value={search} />
          {!loading && !error ? <span aria-live="polite" className="text-muted">{visibleUsers.length} hesap</span> : null}
        </div>
        {loading ? (
          <p className="admin-loading" role="status">Kullanıcılar yükleniyor…</p>
        ) : error ? (
          <div className="admin-list-message" role="alert">
            <EmptyState description={error} title="Kullanıcılar yüklenemedi" />
            <Button onClick={() => void loadUsers()} variant="secondary">Tekrar dene</Button>
          </div>
        ) : visibleUsers.length === 0 ? (
          <EmptyState
            description={query ? 'Adı veya e-posta adresini kontrol edip tekrar arayın.' : 'Kayıtlı hesaplar burada görünecek.'}
            title={query ? 'Sonuç bulunamadı' : 'Henüz kayıtlı hesap yok'}
          />
        ) : (
          <div className="admin-table admin-table--flat admin-users-table">
            <table aria-label="Kullanıcı hesapları">
              <thead>
                <tr>
                  <th scope="col">Kullanıcı</th>
                  <th scope="col">Rol</th>
                </tr>
              </thead>
              <tbody>
                {visibleUsers.map((user) => (
                  <tr key={user.id}>
                    <td>
                      <div className="admin-user-cell">
                        <span aria-hidden="true" className="admin-avatar">{`${user.firstName.charAt(0)}${user.lastName.charAt(0)}`.toLocaleUpperCase('tr')}</span>
                        <span className="admin-row-title"><strong>{user.firstName} {user.lastName}</strong><small>{user.email}</small></span>
                      </div>
                    </td>
                    <td>
                      <span className={user.role === 'admin' ? 'order-badge order-badge--payment-paid' : 'order-badge'}>
                        {user.role === 'admin' ? 'Yönetici' : 'Müşteri'}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
