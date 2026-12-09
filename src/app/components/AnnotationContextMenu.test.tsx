// @vitest-environment jsdom
import { act, fireEvent, render, screen } from '@testing-library/react';

import { SeqDocument, createFeature, rangeSegment } from '@/core';
import { CircularLayout } from '@/view/circular';
import { assignLanes } from '@/view/linear';

import { editorStore } from '../state/editorStore';
import { CircularMapView } from './CircularMapView';
import { LinearSequenceView } from './LinearSequenceView';
import { Sidebar } from './Sidebar';

const feature = createFeature({
  id: 'map-feature',
  type: 'misc_feature',
  name: 'Fixture feature',
  segments: [rangeSegment(100, 900)],
});
const doc = SeqDocument.create({
  sequence: 'ACGT'.repeat(1000),
  topology: 'circular',
  features: [feature],
});
const primer = createFeature({
  id: 'overlapping-primer',
  type: 'primer_bind',
  name: 'Fixture primer',
  segments: [rangeSegment(110, 135)],
});
const overlapping = SeqDocument.create({
  sequence: doc.sequence.toString(),
  topology: doc.topology,
  features: [feature, primer],
});
const { laneOf } = assignLanes(overlapping.features.all(), overlapping.length);

function canvasOf(container: HTMLElement, width: number): HTMLCanvasElement {
  const canvas = container.querySelector('canvas');
  if (canvas === null) throw new Error('view has no canvas');
  canvas.getBoundingClientRect = () => new DOMRect(0, 0, width, 600);
  return canvas;
}

function laneFor(id: string): number {
  const lane = laneOf.get(id);
  if (lane === undefined) throw new Error(`no lane for ${id}`);
  return lane;
}

afterEach(() => {
  act(() => {
    editorStore.setSidebarOpen(true);
    editorStore.setSeqBasesPerRow(null);
    editorStore.setShowComplement(true);
    editorStore.closeDocument();
  });
});

function mapPoint(position: number, lane = 0, laneCount = 1) {
  const layout = new CircularLayout(doc.length, doc.topology, {
    width: 600,
    height: 600,
    laneCount,
    ringWidth: 14,
    outerMargin: 110,
  });
  const pt = layout.pointAt(position, layout.laneRadius(lane));
  return { clientX: pt.x, clientY: pt.y, button: 2 };
}

it('opens the existing editor for the map arc without changing selection on right-click', () => {
  act(() => {
    editorStore.openDocument(doc);
    editorStore.setSidebarTab('history');
    editorStore.setSidebarOpen(false);
    editorStore.setSelection({ start: 10, end: 20 });
  });
  const view = render(
    <>
      <CircularMapView doc={doc} />
      <Sidebar doc={doc} />
    </>,
  );
  const canvas = canvasOf(view.container, 600);
  expect(fireEvent.contextMenu(canvas, mapPoint(500))).toBe(false);
  expect(editorStore.getState().selection).toEqual({ start: 10, end: 20 });
  expect(editorStore.getState().editingFeatureId).toBeNull();
  fireEvent.click(screen.getByRole('menuitem', { name: 'Edit Feature' }));

  expect(editorStore.getState().editingFeatureId).toBe(feature.id);
  expect(screen.getByLabelText('Name')).toHaveValue(feature.name);
});

it('offers Edit Primer on the primer arc rather than the overlapping feature', () => {
  act(() => {
    editorStore.openDocument(overlapping);
  });
  const view = render(<CircularMapView doc={overlapping} />);
  const canvas = canvasOf(view.container, 600);
  fireEvent.contextMenu(canvas, mapPoint(120, laneFor(primer.id), 2));
  fireEvent.click(screen.getByRole('menuitem', { name: 'Edit Primer' }));
  expect(editorStore.getState().editingFeatureId).toBe(primer.id);
});

it('preserves the native context action and selection on a blank part of a map lane', () => {
  act(() => {
    editorStore.openDocument(doc);
    editorStore.selectFeature(feature.id);
  });
  const view = render(<CircularMapView doc={doc} />);
  const canvas = canvasOf(view.container, 600);
  fireEvent.contextMenu(canvas, mapPoint(500));
  expect(screen.getByRole('menu')).toBeTruthy();
  expect(fireEvent.contextMenu(canvas, mapPoint(1500))).toBe(true);
  expect(screen.queryByRole('menu')).toBeNull();
  expect(editorStore.getState().selectedFeatureId).toBe(feature.id);
  expect(editorStore.getState().editingFeatureId).toBeNull();
});

it.each([
  { annotation: feature, action: 'Edit Feature' },
  { annotation: primer, action: 'Edit Primer' },
])('offers $action for its own overlapping Sequence lane', ({ annotation, action }) => {
  act(() => {
    editorStore.openDocument(overlapping);
    editorStore.setSeqBasesPerRow(140);
    editorStore.setShowComplement(false);
  });
  const view = render(<LinearSequenceView doc={overlapping} />);
  const canvas = canvasOf(view.container, 800);
  const scroller = screen.getByRole('textbox', { name: 'Sequence' });
  // Base index 120, with the first 400 px scrolled offscreen.
  scroller.scrollLeft = 400;
  fireEvent.scroll(scroller);
  const x = 72 + 120 * 8 + 4 - scroller.scrollLeft;
  // Top padding, ruler, one strand, then one 20 px lane per overlapping annotation.
  const y = 12 + 16 + 18 + laneFor(annotation.id) * 20 + 10;

  fireEvent.contextMenu(canvas, { clientX: x, clientY: y, button: 2 });
  fireEvent.click(screen.getByRole('menuitem', { name: action }));

  expect(editorStore.getState().editingFeatureId).toBe(annotation.id);
});

it('dismisses the Sequence menu with Escape and returns focus without editing', () => {
  act(() => {
    editorStore.openDocument(overlapping);
    editorStore.setSeqBasesPerRow(140);
    editorStore.setShowComplement(false);
  });
  const view = render(<LinearSequenceView doc={overlapping} />);
  const canvas = canvasOf(view.container, 800);
  const scroller = screen.getByRole('textbox', { name: 'Sequence' });
  scroller.focus();
  fireEvent.contextMenu(canvas, { clientX: 746, clientY: 56, button: 2 }); // Blank base column.
  expect(screen.queryByRole('menu')).toBeNull();

  // Base index 120 is in both lanes. Scroll until it fits on screen.
  scroller.scrollLeft = 400;
  fireEvent.scroll(scroller);
  fireEvent.contextMenu(canvas, { clientX: 636, clientY: 56, button: 2 });
  const action = screen.getByRole('menuitem');
  expect(action).toHaveFocus();
  fireEvent.keyDown(action, { key: 'Escape' });

  expect(screen.queryByRole('menu')).toBeNull();
  expect(scroller).toHaveFocus();
  expect(editorStore.getState().editingFeatureId).toBeNull();
});
