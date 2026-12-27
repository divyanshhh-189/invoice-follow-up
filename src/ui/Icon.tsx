const paths = {
  plus: 'M8 3v10M3 8h10',
  back: 'M9.500 3.500 5 8l4.500 4.500',
  close: 'M4 4l8 8M12 4l-8 8',
  more: 'M3.500 8h.01M8 8h.01M12.500 8h.01',
  search: 'M7 11.500a4.500 4.500 0 1 0 0-9 4.500 4.500 0 0 0 0 9ZM10.300 10.300 13.500 13.500',
  lock: 'M4 7.500h8v6H4zM5.500 7.500V5a2.500 2.500 0 0 1 5 0v2.500',
  logout: 'M7 2.500H3v11h4M10.500 5 13.500 8l-3 3M13.500 8H6.500',
  copy: 'M6 6h7v7.500H6zM10 6V2.500H3V10h3',
  external: 'M9 3h4v4M13 3 7.500 8.500M11 9.500V13H3V5h3.500',
  edit: 'M3 13l.700-3L11 2.700 13.300 5 6 12.300z',
  trash: 'M3 4.500h10M6 4.500V3h4v1.500M4.500 4.500l.500 9h6l.500-9',
  archive: 'M2.500 3.500h11v3h-11zM3.500 6.500v7h9v-7M6.500 9.500h3',
  download: 'M8 2.500v7.500M4.800 7 8 10.200 11.200 7M3 13.500h10',
  upload: 'M8 10.500V3M4.800 6 8 2.800 11.200 6M3 13.500h10',
  check: 'M3 8.500 6.500 12 13 4.500',
  info: 'M8 14A6 6 0 1 0 8 2a6 6 0 0 0 0 12ZM8 7.500V11M8 5h.01',
  warn: 'M8 2.500 14 13H2zM8 6.500V9.500M8 11.300h.01',
  sort: 'M5 3v10M2.500 10.500 5 13l2.500-2.500M11 13V3M8.500 5.500 11 3l2.500 2.500',
  down: 'M4 6l4 4 4-4',
  overview: 'M3 3.500h10M3 8h6M3 12.500h8',
  invoices: 'M4 2.500h8v11l-2-1.200-2 1.200-2-1.200-2 1.200zM6.300 5.800h3.400M6.300 8.300h2',
  customers: 'M8 8a2.500 2.500 0 1 0 0-5 2.500 2.500 0 0 0 0 5ZM3 13.500c0-2.500 2.200-4 5-4s5 1.500 5 4',
  reports: 'M2.500 13.500h11M4 11V8M8 11V3M12 11V6',
  repeat: 'M3 7a5 5 0 0 1 9-2.500M12.500 2v3h-3M13 9a5 5 0 0 1-9 2.500M3.500 14v-3h3',
  print: 'M4.500 6V2.500h7V6M4.500 11.500h-2V6h11v5.500h-2M4.500 9.500h7v4h-7z',
  file: 'M4 2.500h5l3 3v8H4zM9 2.500v3h3',
  settings: 'M2.500 5h6M11.500 5h2M10 3.500v3M2.500 11h2M7.500 11h6M6 9.500v3',
  call: 'M4 2.500h2.200l1 3-1.500 1a7 7 0 0 0 3.800 3.800l1-1.500 3 1V12a1.500 1.500 0 0 1-1.500 1.500A10 10 0 0 1 2.500 4 1.500 1.500 0 0 1 4 2.500Z',
  note: 'M3 2.500h10v8L9.500 13.500H3zM5.500 6h5M5.500 8.500h3',
} as const;

export type IconName = keyof typeof paths;

/** Decorative. Give the control that holds it a text label. */
export function Icon({ name, size = 16 }: { name: IconName; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      <path d={paths[name]} fill="none" stroke="currentColor" strokeWidth={name === 'more' ? 2.2 : 1.5} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
