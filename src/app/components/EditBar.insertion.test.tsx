// @vitest-environment jsdom
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach } from 'vitest';

import { SeqDocument, createFeature, rangeSegment } from '@/core';
import { setLanguage } from '@/i18n/language';

import { editorStore } from '../state/editorStore';
import { EditBar } from './EditBar';

describe('sequence entry from the edit toolbar', () => {
  const doc = SeqDocument.create({
    name: 'Synthetic',
    sequence: 'ACGT',
    topology: 'linear',
  });

  beforeEach(() => {
    act(() => {
      setLanguage('en');
      editorStore.openDocument(doc);
    });
  });

  afterEach(() => {
    act(() => {
      setLanguage('en');
    });
  });

  it('opens focused sequence entry and inserts at the caret as one undoable edit', () => {
    act(() => {
      editorStore.setSelection({ start: 2, end: 2 });
    });
    render(<EditBar doc={doc} />);

    const trigger = screen.getByRole('button', { name: 'Insert bases…' });
    fireEvent.click(trigger);
    const dialog = screen.getByRole('dialog', { name: 'Insert bases' });
    const input = within(dialog).getByRole('textbox', { name: 'Sequence' });
    expect(input).toHaveFocus();
    expect(dialog).toHaveTextContent('Insert after position 2.');
    expect(editorStore.document?.sequence.toString()).toBe('ACGT');

    fireEvent.change(input, { target: { value: ' 1 n\nG ' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Insert' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
    expect(editorStore.document?.sequence.toString()).toBe('ACnGGT');
    expect(editorStore.getState().selection).toEqual({ start: 4, end: 4 });
    act(() => {
      editorStore.undo();
    });
    expect(editorStore.document?.sequence.toString()).toBe('ACGT');
  });

  it('describes the zero boundary as before the first base', () => {
    act(() => {
      editorStore.setSelection({ start: 0, end: 0 });
    });
    render(<EditBar doc={doc} />);
    fireEvent.click(screen.getByRole('button', { name: 'Insert bases…' }));

    expect(screen.getByRole('dialog')).toHaveTextContent('Insert before position 1.');
  });

  it('explains invalid input without changing the document or closing the dialog', () => {
    render(<EditBar doc={doc} />);
    fireEvent.click(screen.getByRole('button', { name: 'Insert bases…' }));
    const dialog = screen.getByRole('dialog', { name: 'Insert bases' });
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Sequence' }), {
      target: { value: 'AT!' },
    });

    fireEvent.click(within(dialog).getByRole('button', { name: 'Insert' }));
    expect(within(dialog).getByRole('alert')).toHaveTextContent(
      'Enter only valid sequence letters.',
    );
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(editorStore.document?.sequence.toString()).toBe('ACGT');
  });

  it('does not replace across the old coordinates after an intervening deletion', () => {
    act(() => {
      editorStore.setSelection({ start: 1, end: 3 });
    });
    render(<EditBar doc={doc} />);
    fireEvent.click(screen.getByRole('button', { name: 'Replace selected bases…' }));
    const dialog = within(screen.getByRole('dialog', { name: 'Replace selected bases' }));
    fireEvent.change(dialog.getByRole('textbox', { name: 'Sequence' }), {
      target: { value: 'AA' },
    });

    act(() => {
      editorStore.setSelection({ start: 0, end: 1 });
    });
    fireEvent.click(screen.getByRole('button', { name: 'Delete selection' }));
    const edited = editorStore.document;
    expect(edited?.sequence.toString()).toBe('CGT');

    fireEvent.click(dialog.getByRole('button', { name: 'Replace' }));
    expect(editorStore.document).toBe(edited);
    expect(editorStore.document?.sequence.toString()).toBe('CGT');
    expect(dialog.getByRole('alert')).toHaveTextContent('The active document changed.');
  });

  it('does not apply the edit to another tab holding the same document snapshot', () => {
    const sourceId = editorStore.openDocument(doc);
    const otherId = editorStore.openDocument(doc);
    act(() => {
      editorStore.activateDocument(sourceId);
    });
    render(<EditBar doc={doc} />);
    fireEvent.click(screen.getByRole('button', { name: 'Insert bases…' }));
    const dialog = within(screen.getByRole('dialog', { name: 'Insert bases' }));
    fireEvent.change(dialog.getByRole('textbox', { name: 'Sequence' }), {
      target: { value: 'A' },
    });

    act(() => {
      editorStore.activateDocument(otherId);
    });
    expect(editorStore.document).toBe(doc);
    fireEvent.click(dialog.getByRole('button', { name: 'Insert' }));
    expect(editorStore.document).toBe(doc);
    act(() => {
      editorStore.activateDocument(sourceId);
    });
    expect(editorStore.document).toBe(doc);
  });

  it('can cancel sequence entry with Escape without editing', () => {
    render(<EditBar doc={doc} />);
    fireEvent.click(screen.getByRole('button', { name: 'Insert bases…' }));
    fireEvent.keyDown(screen.getByRole('textbox', { name: 'Sequence' }), { key: 'Escape' });

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Insert bases…' })).toHaveFocus();
    expect(editorStore.document?.sequence.toString()).toBe('ACGT');
  });

  it('localizes the trigger and its focused dialog to Chinese', () => {
    act(() => {
      setLanguage('zh-CN');
    });
    render(<EditBar doc={doc} />);
    fireEvent.click(screen.getByRole('button', { name: '插入碱基…' }));

    const dialog = screen.getByRole('dialog', { name: '插入碱基' });
    expect(within(dialog).getByRole('textbox', { name: '序列' })).toHaveFocus();
    expect(within(dialog).getByRole('button', { name: '插入' })).toBeInTheDocument();
  });

  it('uses residue language for protein documents', () => {
    const protein = SeqDocument.create({ name: 'Protein', sequence: 'MK', alphabet: 'protein' });
    act(() => {
      editorStore.openDocument(protein);
      editorStore.setSelection({ start: 1, end: 1 });
    });
    render(<EditBar doc={protein} />);

    fireEvent.click(screen.getByRole('button', { name: 'Insert residues…' }));
    expect(screen.getByRole('dialog', { name: 'Insert residues' })).toBeInTheDocument();
  });

  it('explicitly replaces a range without removing an annotation on overwritten bases', () => {
    const feature = createFeature({
      type: 'misc_feature',
      name: 'Marker',
      segments: [rangeSegment(1, 3)],
    });
    const annotated = doc.addFeature(feature);
    act(() => {
      editorStore.openDocument(annotated);
      editorStore.setSelection({ start: 1, end: 3 });
    });
    render(<EditBar doc={annotated} />);

    fireEvent.click(screen.getByRole('button', { name: 'Replace selected bases…' }));
    const dialog = screen.getByRole('dialog', { name: 'Replace selected bases' });
    expect(dialog).toHaveTextContent('Replace 2 selected bases.');
    expect(editorStore.document).toBe(annotated);

    const input = within(dialog).getByRole('textbox', { name: 'Sequence' });
    fireEvent.change(input, { target: { value: 'TT' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Replace' }));
    expect(editorStore.document?.sequence.toString()).toBe('ATTT');
    expect(editorStore.document?.features.get(feature.id)).toEqual(feature);
    expect(editorStore.getState().selection).toEqual({ start: 3, end: 3 });
    act(() => {
      editorStore.undo();
    });
    expect(editorStore.document).toBe(annotated);
  });
});
