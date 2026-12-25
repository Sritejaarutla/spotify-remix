const paths = {
  play: 'M7 4.500v15l13-7.500z',
  pause: 'M6 4.500h4.200v15H6zM13.800 4.500H18v15h-4.200z',
  next: 'M5 5v14l10-7zM16 5h3v14h-3z',
  previous: 'M19 5v14L9 12zM5 5h3v14H5z',
  heart: 'M12 20.500C5 15.500 3 12 3 8.800 3 6 5.200 4 7.700 4 9.500 4 11 5 12 6.500 13 5 14.500 4 16.300 4 18.800 4 21 6 21 8.800c0 3.200-2 6.700-9 11.700z',
  up: 'M12 7l7 9H5z',
  down: 'M12 17L5 8h14z',
  more: 'M4 10h4v4H4zM10 10h4v4h-4zM16 10h4v4h-4z',
};
const lines = {
  shuffle: 'M3 7h4l10 10h4M3 17h4l3-3M14 10l3-3h4M18 4l3 3-3 3M18 14l3 3-3 3',
  repeat: 'M4 11V9a2 2 0 0 1 2-2h14M17 4l3 3-3 3M20 13v2a2 2 0 0 1-2 2H4M7 20l-3-3 3-3',
  volume: 'M4 9.500h3.500L12 6v12l-4.500-3.500H4zM15.500 9.500a4 4 0 0 1 0 5M18 7a8 8 0 0 1 0 10',
  close: 'M6 6l12 12M18 6L6 18',
};
export const Icon = ({ name, size = 22, outline }) => (
  <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true"
    fill={lines[name] || outline ? 'none' : 'currentColor'} stroke={lines[name] || outline ? 'currentColor' : 'none'}
    strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d={paths[name] ?? lines[name]} /></svg>
);
