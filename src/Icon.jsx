const paths = {
  compass: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M16.5 7.5l-3 6-6 3 3-6z',
  book: 'M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14',
  arrow: 'M4 12h16m-6-6 6 6-6 6',
  right: 'm9 5 7 7-7 7',
  left: 'm15 5-7 7 7 7',
  first: 'm17 5-7 7 7 7M5 5v14',
  last: 'm7 5 7 7-7 7M19 5v14',
  reset: 'M3 11a9 9 0 1 1 2 7M3 4v7h7',
  flip: 'M4 8h16l-4-4M20 16H4l4 4',
  help: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M9 9a3 3 0 1 1 5 2.2C12.5 12 12 12.8 12 14m0 3h.01',
  close: 'M5 5l14 14M19 5 5 19',
  search: 'M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 1 1 15 0m-2 5.5 5 5',
  down: 'm5 9 7 7 7-7',
  external: 'M14 3h7v7M21 3 10 14M9 5H4v15h15v-5',
  copy: 'M9 9h11v12H9zM5 15H3V3h12v2',
}

export default function Icon({ name, size = 18 }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none"
    stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={paths[name]} />
  </svg>
}
