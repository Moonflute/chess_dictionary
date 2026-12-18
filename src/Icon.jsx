const paths = {
  cube: 'M12 2 2.8 7v10L12 22l9.2-5V7zM3 7l9 5 9-5M12 12v10M7.4 4.5l9.2 5',
  gate: 'M3 21h18M5 21V10a7 7 0 1 1 14 0v11M8 21V10a4 4 0 1 1 8 0v11M12 12v4m-2-2h4',
  maze: 'M3 8V3h18v12h-5V8H8v8H3v5h10M3 12h1m8 0v5m5 4h4v-2',
  film: 'M3 4h18v16H3zM7 4v16M17 4v16M3 9h4m-4 6h4m10-6h4m-4 6h4',
  moon: 'M21 13A9 9 0 1 1 11 3a8 8 0 0 0 10 10ZM17 2v6m-3-3h6',
  music: 'M8 18V6l12-3v12M8 9l12-3M8 18a3 2.5 0 1 1-6 0 3 2.5 0 1 1 6 0m12-3a3 2.5 0 1 1-6 0 3 2.5 0 1 1 6 0',
  sound: 'M3 17v-5a9 9 0 0 1 18 0v5M3 13h4v7H5q-2 0-2-2zm18 0h-4v7h2q2 0 2-2z',
  play: 'M7 4l13 8-13 8z',
  pause: 'M7 5v14M17 5v14',
  eye: 'M2 12Q12-3 22 12 12 27 2 12ZM15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
  hide: 'M3 3l18 18M9 5.5Q16 3 22 12l-3 4M15 18.5Q8 21 2 12l3-4',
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
