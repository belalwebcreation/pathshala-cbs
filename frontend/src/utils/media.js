/**
 * Cloudinary delivery transforms for feed photos.
 * Inserts/merges `f_auto,q_auto,w_<width>,c_limit` into the /upload/
 * segment so browsers get a right-sized modern format instead of the
 * original upload. Non-Cloudinary URLs pass through untouched.
 */

export function isCloudinaryUrl(url) {
  return typeof url === 'string' && url.includes('res.cloudinary.com') && url.includes('/upload/');
}

export function cloudinaryUrl(url, width = 800) {
  if (!isCloudinaryUrl(url)) return url;
  const marker = '/upload/';
  const idx = url.indexOf(marker);
  const head = url.slice(0, idx + marker.length);
  const rest = url.slice(idx + marker.length);
  const segments = rest.split('/');
  const first = segments[0] || '';
  // An existing transform segment looks like "w_400,c_fill" / "f_auto" —
  // but a version segment ("v1234567") or filename is not a transform.
  const TRANSFORM_KEYS = new Set([
    'w', 'h', 'c', 'f', 'q', 'e', 'g', 'r', 'a', 'b', 'o', 'l', 'u', 'x', 'y',
    'z', 'ar', 'dpr', 'fl', 'pg', 'so', 'eo', 'du', 'vc', 'ac', 'br', 'fps',
    'ki', 'sp', 't', 'dn', 'cs', 'co', 'bo', 'bg',
  ]);
  const isTransform =
    !/^v\d+$/.test(first) &&
    first.split(',').every((part) => TRANSFORM_KEYS.has(part.split('_')[0]) && part.includes('_'));
  const ours = ['f_auto', 'q_auto', `w_${width}`, 'c_limit'];
  if (isTransform) {
    const kept = first
      .split(',')
      .filter((part) => !/^(f|q|w|c)_/.test(part));
    segments[0] = [...ours, ...kept].join(',');
    return head + segments.join('/');
  }
  return `${head}${ours.join(',')}/${rest}`;
}

export function cloudinarySrcSet(url, widths = [400, 800, 1200]) {
  if (!isCloudinaryUrl(url)) return undefined;
  return widths.map((w) => `${cloudinaryUrl(url, w)} ${w}w`).join(', ');
}
