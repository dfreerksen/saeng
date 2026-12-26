import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

// Static checks on the theme variables. An undefined CSS variable is not an
// error anywhere: the declaration using it is just dropped.
const scssDir = path.resolve(__dirname, '../../src/renderer/scss');
const readScss = (file) => fs.readFileSync(path.join(scssDir, file), 'utf8').replace(/^\s*\/\/.*$/gm, '');
const files = fs.readdirSync(scssDir).filter((file) => file.endsWith('.scss'));

// The variables set in _root.scss, by theme.
function themeBlock(selector) {
  const block = readScss('_root.scss').split(selector)[1].split('}')[0];
  return Object.fromEntries([...block.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map(([, name, value]) => [name, value]));
}
const light = themeBlock('[data-bs-theme="light"] {');
const dark = themeBlock('[data-bs-theme="dark"] {');

describe('theme variables', () => {
  it('are defined for the light theme before the dark theme changes them', () => {
    // Defined only for dark, a variable is missing in the light theme.
    expect(Object.keys(dark).filter((name) => !(name in light))).toEqual([]);
  });

  it('are defined wherever they are used', () => {
    const unknown = files.flatMap((file) =>
      [...readScss(file).matchAll(/var\((--[\w-]+)(#\{)?/g)]
        .filter(([, name, interpolated]) => !interpolated && !(name in light))
        .map(([, name]) => `${file}: ${name}`)
    );
    // This also keeps styles from reading Bootstrap's own --bs-* variables,
    // which change between versions; _bootstrap-theme.scss only sets them.
    expect(unknown).toEqual([]);
  });

  it('use a --saeng-text-* color for text, not the accent or a base color', () => {
    // Those are for fills and borders, and too low in contrast to read.
    const offenders = files.flatMap((file) =>
      [...readScss(file).matchAll(/^\s*color:\s*var\((--saeng-(?:accent|base-\w+))\)/gm)]
        .map(([, name]) => `${file}: ${name}`)
    );
    expect(offenders).toEqual([]);
  });
});

function luminance(hex) {
  const [r, g, b] = [1, 3, 5]
    .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a, b) {
  const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y);
  return (high + 0.05) / (low + 0.05);
}

describe.each([['light', light], ['dark', { ...light, ...dark }]])('text contrast in the %s theme', (_, theme) => {
  const text = Object.keys(theme).filter((name) => name.startsWith('--saeng-text'));
  const backgrounds = ['--saeng-page-bg', '--saeng-primary-color', '--saeng-secondary-color', '--saeng-bg-hover'];

  it.each(text)('%s is at least 4.5:1 on every background', (name) => {
    for (const background of backgrounds) {
      expect(contrast(theme[name], theme[background]), background).toBeGreaterThanOrEqual(4.5);
    }
  });
});
