/** Small photos that open full size in a new tab. */
export const PhotoStrip = ({ photos }: { photos: Array<{ id?: string; url: string; alt?: string }> }) => (
  <div className="flex flex-wrap gap-2">
    {photos.map((p, i) => (
      <a key={p.id ?? p.url} href={p.url} target="_blank" rel="noreferrer">
        <img
          src={p.url}
          alt={p.alt || String(i + 1)}
          loading="lazy"
          className="shadow-borders-base size-16 rounded-md object-cover"
        />
      </a>
    ))}
  </div>
)
