export function CompareOverlay({ src, opacity }: { src: string; opacity: number }) {
  return (
    <img
      src={src}
      alt="reference"
      style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', opacity, pointerEvents: 'none', objectFit: 'fill' }}
    />
  );
}
