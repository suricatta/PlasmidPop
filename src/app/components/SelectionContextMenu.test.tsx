// @vitest-environment jsdom
import { act, fireEvent, render, screen } from '@testing-library/react';

import { SeqDocument, createFeature, rangeSegment } from '@/core';
import { setLanguage } from '@/i18n/language';
import { CircularLayout } from '@/view/circular';

import { readClipboard, resetClipboardMemory } from '../clipboard';
import { editorStore } from '../state/editorStore';
import { CircularMapView } from './CircularMapView';
import { LinearSequenceView } from './LinearSequenceView';

const feature = createFeature({
  id: 'fixture',
  type: 'misc_feature',
  name: 'Fixture feature',
  strand: 'forward',
  segments: [rangeSegment(1, 2)],
});
const doc = SeqDocument.create({
  sequence: 'AacGTTGC',
  topology: 'circular',
  features: [feature],
});
const writeText = vi.fn(() => Promise.resolve());
const realClipboard = Object.getOwnPropertyDescriptor(navigator, 'clipboard');

beforeEach(() => {
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
  act(() => {
    editorStore.openDocument(doc);
  });
});

afterEach(() => {
  if (realClipboard === undefined) delete (navigator as { clipboard?: Clipboard }).clipboard;
  else Object.defineProperty(navigator, 'clipboard', realClipboard);
  writeText.mockClear();
  resetClipboardMemory();
  act(() => {
    setLanguage('en');
    editorStore.closeDocument();
  });
});

function canvasOf(container: HTMLElement): HTMLCanvasElement {
  const canvas = container.querySelector('canvas');
  if (canvas === null) throw new Error('view has no canvas');
  canvas.getBoundingClientRect = () => new DOMRect(0, 0, 600, 600);
  canvas.hasPointerCapture = () => false;
  return canvas;
}

const sequencePoint = (base: number, y = 34) => ({
  clientX: 72 + base * 8 + 6,
  clientY: y,
  button: 2,
});

const mapLayout = new CircularLayout(doc.length, doc.topology, {
  width: 600,
  height: 600,
  laneCount: 1,
  ringWidth: 14,
  outerMargin: 110,
});

function mapPoint(base: number, radius = mapLayout.radius) {
  const { x, y } = mapLayout.pointAt(base, radius);
  return { clientX: x, clientY: y, button: 2 };
}

function clipboardFragment(sequence: string) {
  return readClipboard({
    getData: (type: string) => (type === 'text/plain' ? sequence : ''),
  } as DataTransfer);
}

it('copies selected Sequence bases forward and preserves their annotations', () => {
  const range = { start: 1, end: 4 };
  act(() => {
    editorStore.setSelection(range);
  });
  const canvas = canvasOf(render(<LinearSequenceView doc={doc} />).container);
  const scroller = screen.getByRole('textbox', { name: 'Sequence' });
  scroller.focus();

  fireEvent.pointerDown(canvas, sequencePoint(3));
  expect(fireEvent.contextMenu(canvas, sequencePoint(3))).toBe(false);
  fireEvent.pointerUp(canvas, sequencePoint(3));
  expect(editorStore.getState().selection).toEqual(range);
  fireEvent.click(screen.getByRole('menuitem', { name: 'Copy forward' }));

  expect(writeText).toHaveBeenCalledExactlyOnceWith('acG');
  expect(clipboardFragment('acG')).toMatchObject({ features: [{ name: feature.name }] });
  expect(screen.queryByRole('menu')).toBeNull();
  expect(scroller).toHaveFocus();
});

it('copies an origin-spanning Map selection in reverse complement with mirrored annotations', () => {
  const range = { start: 6, end: 10 };
  act(() => {
    setLanguage('zh-CN');
    editorStore.setSelection(range);
  });
  const canvas = canvasOf(render(<CircularMapView doc={doc} />).container);
  const point = mapPoint(1.25, mapLayout.laneRadius(0));
  fireEvent.pointerDown(canvas, point);
  expect(fireEvent.contextMenu(canvas, point)).toBe(false);
  fireEvent.pointerUp(canvas, point);
  expect(screen.getByRole('menuitem', { name: '编辑注释' })).toBeVisible();
  const forward = screen.getByRole('menuitem', { name: '复制正向序列' });
  const reverse = screen.getByRole('menuitem', { name: '复制反向互补序列' });
  forward.focus();
  fireEvent.keyDown(forward, { key: 'ArrowDown' });
  expect(reverse).toHaveFocus();
  fireEvent.click(reverse);

  expect(writeText).toHaveBeenCalledExactlyOnceWith('tTGC');
  expect(clipboardFragment('tTGC')).toMatchObject({
    features: [{ name: feature.name, strand: 'reverse', segments: [rangeSegment(0, 1)] }],
  });
  expect(editorStore.getState().selection).toEqual(range);
  expect(editorStore.getState().editingFeatureId).toBeNull();
  expect(fireEvent.contextMenu(canvas, { clientX: 0, clientY: 0, button: 2 })).toBe(true);
  expect(screen.queryByRole('menu')).toBeNull();
});

it('copies forward from the selected map backbone without an annotation hit', () => {
  act(() => {
    editorStore.setSelection({ start: 6, end: 10 });
  });
  const canvas = canvasOf(render(<CircularMapView doc={doc} />).container);
  expect(fireEvent.contextMenu(canvas, mapPoint(7.5))).toBe(false);
  expect(screen.queryByRole('menuitem', { name: 'Edit Feature' })).toBeNull();
  fireEvent.click(screen.getByRole('menuitem', { name: 'Copy forward' }));
  expect(writeText).toHaveBeenCalledExactlyOnceWith('GCAa');
  expect(fireEvent.contextMenu(canvas, mapPoint(2.5))).toBe(true);
});

it('copies reverse complement from the right half of the last selected Sequence base', () => {
  act(() => {
    editorStore.setSelection({ start: 1, end: 4 });
  });
  const canvas = canvasOf(render(<LinearSequenceView doc={doc} />).container);
  fireEvent.contextMenu(canvas, sequencePoint(3));
  fireEvent.click(screen.getByRole('menuitem', { name: 'Copy reverse complement' }));
  expect(writeText).toHaveBeenCalledExactlyOnceWith('Cgt');
});

it('offers forward copy only for protein selections', () => {
  const protein = SeqDocument.create({ alphabet: 'protein', sequence: 'GATS' });
  act(() => {
    editorStore.openDocument(protein);
    editorStore.setSelection({ start: 1, end: 3 });
  });
  const canvas = canvasOf(render(<LinearSequenceView doc={protein} />).container);
  expect(fireEvent.contextMenu(canvas, sequencePoint(1))).toBe(false);
  expect(screen.queryByRole('menuitem', { name: 'Copy reverse complement' })).toBeNull();
  fireEvent.click(screen.getByRole('menuitem', { name: 'Copy forward' }));
  expect(writeText).toHaveBeenCalledExactlyOnceWith('AT');
});

it('uses the native Sequence context menu outside the selection and at a caret', () => {
  const canvas = canvasOf(render(<LinearSequenceView doc={doc} />).container);
  act(() => {
    editorStore.setSelection({ start: 1, end: 4 });
  });
  expect(fireEvent.contextMenu(canvas, sequencePoint(4))).toBe(true);
  expect(fireEvent.contextMenu(canvas, sequencePoint(2, 15))).toBe(true);
  act(() => {
    editorStore.setSelection({ start: 2, end: 2 });
  });
  expect(fireEvent.contextMenu(canvas, sequencePoint(2))).toBe(true);
  expect(screen.queryByRole('menu')).toBeNull();
});
