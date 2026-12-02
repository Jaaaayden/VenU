/**
 * @jest-environment node
 *
 * A refresh asks Vercel for the page itself, and the static export saves it as a .html file
 * (/sign-in → sign-in.html, /chat/42 → chat/[id].html). Every screen in src/app needs a rewrite in
 * vercel.json that reaches its file, or refreshing it shows Vercel's 404.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from '@jest/globals';

const ROOT = join(__dirname, '..', '..');
const { rewrites } = JSON.parse(readFileSync(join(ROOT, 'vercel.json'), 'utf8')) as {
  rewrites: { source: string; destination: string }[];
};

/** Screens as the export names them: 'chat/[id].html', 'venue/[venueId]/index.html'. */
function exportedFiles(dir = join(ROOT, 'src', 'app'), prefix = ''): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    if (entry.isDirectory()) {
      const group = /^\(.*\)$/.test(entry.name); // (tabs) isn't part of the URL
      return exportedFiles(join(dir, entry.name), group ? prefix : `${prefix}${entry.name}/`);
    }
    if (!entry.name.endsWith('.tsx') || /^(_layout|\+)/.test(entry.name)) return [];
    return [`${prefix}${entry.name.replace(/\.tsx$/, '.html')}`];
  });
}

/** The URL someone refreshes for that file: 'chat/[id].html' → '/chat/x1'. */
function urlOf(file: string): string {
  return `/${file.replace(/\.html$/, '').replace(/(^|\/)index$/, '').replace(/\[[^\]]+\]/g, 'x1')}`;
}

/** The file the first matching rewrite serves (the two source forms vercel.json uses). */
function rewritten(url: string): string | null {
  for (const { source, destination } of rewrites) {
    if (source === '/:path((?!api/).*)') {
      const m = /^\/((?!api\/).*)$/.exec(url);
      if (m) return destination.replace(':path', m[1]!).slice(1);
    } else if (new RegExp(`^${source.replace(/:[a-zA-Z]+/g, '[^/]+')}$`).test(url)) {
      return destination.slice(1);
    }
  }
  return null;
}

const files = exportedFiles();

/** The export saves [facilityId]/index.tsx as [facilityId].html or [facilityId]/index.html, depending on layouts. */
const samePage = (file: string | null) => file?.replace(/\/index\.html$/, '.html');

describe('vercel.json', () => {
  it('finds the screens', () => {
    expect(files).toEqual(expect.arrayContaining(['sign-in.html', 'volunteer.html', 'chat/[id].html', 'venue/[venueId]/index.html']));
  });

  // A folder's plain index ('venue/index.html') is served at /venue without a rewrite.
  it.each(files.filter(f => !/(^|\/)index\.html$/.test(f) || f.includes('[')))('serves %s on a refresh', file => {
    expect(samePage(rewritten(urlOf(file)))).toBe(samePage(file));
  });

  it('leaves the API alone', () => {
    expect(rewritten('/api/volunteer-chat')).toBeNull();
  });
});
