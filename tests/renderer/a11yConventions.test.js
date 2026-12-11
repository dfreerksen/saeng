import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

// Static guards for accessibility conventions that jsdom can't check, because
// it doesn't apply Bootstrap's CSS.
const componentsDir = path.resolve(__dirname, '../../src/renderer/components');

function jsxFiles(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return jsxFiles(full);
    return entry.name.endsWith('.jsx') ? [full] : [];
  });
}

describe('renderer accessibility conventions', () => {
  it('never hides button text with Bootstrap display utilities', () => {
    // `d-none d-lg-inline` removes the text from screen readers below the
    // breakpoint, leaving an icon-only button with no name. Use .btn-label-lg.
    const offenders = jsxFiles(componentsDir).filter((file) =>
      /className="[^"]*\bd-none\b[^"]*\bd-(sm|md|lg|xl|xxl)-(inline|block|flex|inline-block)\b/.test(fs.readFileSync(file, 'utf8'))
    );
    expect(offenders.map((f) => path.relative(componentsDir, f))).toEqual([]);
  });
});
