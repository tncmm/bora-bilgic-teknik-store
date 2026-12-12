const paths = {
  overview: 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
  orders: 'M5 7h14l2 14H3L5 7zM9 9V6a3 3 0 0 1 6 0v3',
  support: 'M4 5h16a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H9l-5 4v-4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1zM8 9h8m-8 4h5',
  products: 'm3 7 9-4 9 4v10l-9 4-9-4zM3 7l9 4 9-4m-9 4v10M7.5 5l9 4',
  categories: 'M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z',
  brands: 'M3 4h8l10 10-7 7L3 10zM7.5 8h.01',
  campaigns: 'm3 10 16-5v14L3 14zm5 6 2 5h3l-2-4M22 9v6',
  image: 'M3 4h18v16H3zM3 16l5-5 4 4 3-3 6 6M16 8h.01',
  users: 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2m20 0v-2a4 4 0 0 0-3-3.9M16 3a4 4 0 0 1 0 8M13 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0z',
  settings: 'M4 6h16M4 12h16M4 18h16M8 3v6m8 0v6m-6 0v6',
  external: 'M13 4h7v7m0-7-9 9m7 1v6H4V6h6',
  menu: 'M4 6h16M4 12h16M4 18h16',
  close: 'm6 6 12 12M6 18 18 6',
  plus: 'M12 5v14M5 12h14',
  arrow: 'M4 12h16m-6-6 6 6-6 6',
  back: 'M20 12H4m6-6-6 6 6 6',
  chevron: 'm9 6 6 6-6 6',
  sales: 'M3 19h18M5 15l5-5 4 3 6-7m-5 0h5v5',
  check: 'M3 5h18v14H3zM3 9h18m-12 5 2 2 4-4',
  clock: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0zM12 7v5l3 2',
  refund: 'M9 9H4V4m0 5a9 9 0 1 1 1 9',
  alert: 'M12 3 2 20h20L12 3zm0 6v4m0 3h.01',
  search: 'M16 16l5 5m-3-10a7 7 0 1 1-14 0 7 7 0 0 1 14 0z',
} as const;

export type AdminIconName = keyof typeof paths;

export function AdminIcon({ name }: { name: AdminIconName }) {
  return (
    <svg aria-hidden="true" className="admin-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round">
      <path d={paths[name]} />
    </svg>
  );
}
