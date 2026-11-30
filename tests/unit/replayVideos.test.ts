import { describe, expect, it } from 'vitest';
import { toThumbnailUrl } from '@/lib/replayVideos';

describe('toThumbnailUrl', () => {
  it('builds a Google Drive thumbnail from file/d and open?id links', () => {
    expect(toThumbnailUrl('https://drive.google.com/file/d/abc_DEF-123/view')).toBe(
      'https://drive.google.com/thumbnail?id=abc_DEF-123&sz=w480'
    );
    expect(toThumbnailUrl('https://drive.google.com/open?id=abc_DEF-123')).toBe(
      'https://drive.google.com/thumbnail?id=abc_DEF-123&sz=w480'
    );
  });

  it('builds a YouTube thumbnail from watch, short and live links', () => {
    const thumb = 'https://i.ytimg.com/vi/dQw4w9WgXcQ/mqdefault.jpg';
    expect(toThumbnailUrl('https://www.youtube.com/watch?v=dQw4w9WgXcQ')).toBe(thumb);
    expect(toThumbnailUrl('https://youtu.be/dQw4w9WgXcQ')).toBe(thumb);
    expect(toThumbnailUrl('https://www.youtube.com/live/dQw4w9WgXcQ')).toBe(thumb);
  });

  it('returns null for Vimeo and links that cannot be embedded', () => {
    expect(toThumbnailUrl('https://vimeo.com/123456')).toBeNull();
    expect(toThumbnailUrl('https://example.com/video.mp4')).toBeNull();
    expect(toThumbnailUrl('not a url')).toBeNull();
  });
});
