import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

// Static guards that keep Bootstrap's class names in the shared components, so
// a Bootstrap upgrade that renames them is a change to one file.
const componentsDir = path.resolve(__dirname, '../../src/renderer/components');

const jsxFiles = fs.readdirSync(componentsDir, { recursive: true }).filter((file) => file.endsWith('.jsx'));

describe('Bootstrap conventions', () => {
  it('only writes button classes in Button.jsx', () => {
    // Everywhere else uses <Button variant="..." outline size="...">. The app's
    // own btn-edit, btn-copy etc. are fine, and so is Bootstrap's btn-close.
    const buttonClass = /["'`\s]btn["'`\s]|\bbtn-(outline-|(sm|lg|primary|secondary|success|danger|warning|info|light|dark|link)\b)/;
    const offenders = jsxFiles.filter((file) =>
      path.basename(file) !== 'Button.jsx' && buttonClass.test(fs.readFileSync(path.join(componentsDir, file), 'utf8'))
    );
    expect(offenders).toEqual([]);
  });
});
