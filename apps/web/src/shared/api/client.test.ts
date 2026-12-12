import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Sessiz token yenileme davranışı: access token süresi dolduğunda (401)
 * istek, çerezdeki refresh token ile bir kez yenilenip yeni token'la
 * tekrar edilir. Modül state'i (refreshInFlight, listener'lar) her testte
 * taze import ile sıfırlanır.
 */
interface FakeResponse {
  ok: boolean;
  status: number;
  json: () => Promise<unknown>;
}

function jsonResponse(status: number, body: unknown): FakeResponse {
  return { ok: status >= 200 && status < 300, status, json: async () => body };
}

const freshUser = { id: 'user-1', firstName: 'Ada', lastName: 'Yılmaz', email: 'ada@mail.com', role: 'customer' };

describe('api client — access token sessiz yenileme', () => {
  let client: typeof import('./client');
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(async () => {
    vi.resetModules();
    client = await import('./client');
    fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function authOf(init?: RequestInit) {
    return (init?.headers as Record<string, string>)?.Authorization;
  }

  it('401 gördüğünde tokenı yeniler ve isteği yeni token ile bir kez tekrarlar', async () => {
    fetchMock
      .mockResolvedValueOnce(jsonResponse(401, { message: 'Oturum suresi dolmus veya gecersiz.' }))
      .mockResolvedValueOnce(jsonResponse(200, { accessToken: 'fresh-token', user: freshUser }))
      .mockResolvedValueOnce(jsonResponse(200, { id: 'user-1', themeMode: 'dark' }));

    const profile = await client.api.getProfile('stale-token');

    expect(profile).toEqual({ id: 'user-1', themeMode: 'dark' });
    expect(fetchMock).toHaveBeenCalledTimes(3);

    const refreshUrl = String(fetchMock.mock.calls[1][0]);
    expect(refreshUrl).toContain('/auth/refresh');

    const retryAuth = authOf(fetchMock.mock.calls[2][1]);
    expect(retryAuth).toBe('Bearer fresh-token');
  });

  it('eşzamanlı 401 istekler refresh isteğini tek seferlikle paylaşır', async () => {
    let refreshCalls = 0;

    fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);

      if (url.includes('/auth/refresh')) {
        refreshCalls += 1;
        return jsonResponse(200, { accessToken: 'fresh-1', user: freshUser });
      }

      // İlk deneme 401; yeni token'la gelen tekrar başarılı.
      if (authOf(init) === 'Bearer fresh-1') {
        return jsonResponse(200, { id: 'user-1' });
      }

      return jsonResponse(401, { message: 'expired' });
    });

    const [first, second] = await Promise.all([
      client.api.getProfile('stale-token'),
      client.api.getProfile('stale-token'),
    ]);

    expect(first).toEqual({ id: 'user-1' });
    expect(second).toEqual({ id: 'user-1' });
    expect(refreshCalls).toBe(1);
  });

  it('yenileme başarısızsa orijinal 401 yanıtı aynen iletilir', async () => {
    fetchMock
      .mockResolvedValueOnce(jsonResponse(401, { message: 'Oturum suresi dolmus veya gecersiz.' }))
      .mockResolvedValueOnce(jsonResponse(401, { message: 'Oturumunuz sona erdi.' }));

    await expect(client.api.getProfile('stale-token')).rejects.toMatchObject({
      status: 401,
      message: 'Oturum suresi dolmus veya gecersiz.',
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('tekrar eden istek de 401 dönerse refresh tekrar tetiklenmez (döngü koruması)', async () => {
    let refreshCalls = 0;

    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      if (String(input).includes('/auth/refresh')) {
        refreshCalls += 1;
        return jsonResponse(200, { accessToken: 'fresh-token', user: freshUser });
      }

      return jsonResponse(401, { message: 'hâlâ geçersiz' });
    });

    await expect(client.api.getProfile('stale-token')).rejects.toMatchObject({ status: 401 });
    expect(refreshCalls).toBe(1);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('yenilendiğinde abone olunan dinleyici yeni oturumla bildirilir', async () => {
    const listener = vi.fn();
    const unsubscribe = client.onAccessTokenRefreshed(listener);

    fetchMock
      .mockResolvedValueOnce(jsonResponse(401, { message: 'expired' }))
      .mockResolvedValueOnce(jsonResponse(200, { accessToken: 'fresh-token', user: freshUser }))
      .mockResolvedValueOnce(jsonResponse(200, { id: 'user-1' }));

    await client.api.getProfile('stale-token');

    expect(listener).toHaveBeenCalledWith({ accessToken: 'fresh-token', user: freshUser });

    unsubscribe();
  });
});

it('admin siparişlerini inceleme kayıtları dahil oluşturulma tarihine göre sıralar', async () => {
  const review = { id: 'review', createdAt: '2026-12-10T12:00:00Z', isAttemptReview: true };
  const latest = { id: 'latest', createdAt: '2026-12-10T15:30:00+03:00' };
  const earlier = { id: 'earlier', createdAt: '2026-12-10T08:00:00Z' };
  const fetchMock = vi.fn().mockResolvedValue(jsonResponse(200, [review, latest, earlier]));
  vi.stubGlobal('fetch', fetchMock);

  try {
    const { api } = await import('./client');

    await expect(api.getAdminOrders('admin-token')).resolves.toEqual([latest, review, earlier]);
  } finally {
    vi.unstubAllGlobals();
  }
});
