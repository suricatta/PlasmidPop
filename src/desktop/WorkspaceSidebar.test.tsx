// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { ReactElement } from 'react';

import { App } from '@/app/App';
import { editorStore } from '@/app/state/editorStore';
import { persistence } from '@/app/state/persistence';
import { SeqDocument } from '@/core';
import { getRepository } from '@/storage';

import { WorkspaceSidebar } from './WorkspaceSidebar';

beforeEach(() => {
  localStorage.clear();
  getRepository().setLastDocumentId(null);
  getRepository().setOpenDocumentIds([]);
  editorStore.closeAllDocuments();
  editorStore.showFiles();
});

afterEach(() => {
  cleanup();
  editorStore.showFileLibrary(false);
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function stubDesktop() {
  vi.stubGlobal('__TAURI_INTERNALS__', { invoke: () => Promise.resolve([]) });
}

async function renderApp(ui: ReactElement) {
  const listing = vi.spyOn(persistence, 'listStored');
  const pruning = vi.spyOn(persistence, 'pruneScratch');
  render(ui);
  await act(async () => {
    await vi.waitFor(() => {
      expect(listing).toHaveBeenCalled();
      // EmptyState lists after pruning. App also prunes at the end of session
      // restoration, and that work survives unmount if this test leaves early.
      expect(pruning).toHaveBeenCalledTimes(2);
    });
    await Promise.all(
      [...listing.mock.results, ...pruning.mock.results].map(({ value }) => value as unknown),
    );
  });
  listing.mockRestore();
  pruning.mockRestore();
}

it('puts the only desktop sequence entry menu in the sidebar, even while folded', async () => {
  stubDesktop();
  localStorage.setItem('plasmidpop.desktop.workspace.collapsed', 'true');
  await renderApp(
    <div className="desktop-shell">
      <WorkspaceSidebar />
      <App />
    </div>,
  );
  const workspace = within(screen.getByRole('complementary', { name: 'Local workspace' }));
  const trigger = workspace.getByRole('button', { name: 'New / Import' });
  expect(screen.getAllByRole('button', { name: 'New / Import' })).toEqual([trigger]);
  for (const name of [/^New(?: sequence)?$/, /^Open file$/, /^Open example/, /^From NCBI/]) {
    expect(screen.queryByRole('button', { name })).not.toBeInTheDocument();
  }
  expect(screen.getByText(/New \/ Import in the sidebar/)).toBeInTheDocument();
  fireEvent.click(trigger);
  const menu = within(workspace.getByRole('menu', { name: 'New / Import' }));
  expect(menu.getAllByRole('menuitem').map((item) => item.textContent)).toEqual([
    'New sequence',
    'Open local file…',
    'Get from NCBI…',
    'Open example',
  ]);
  expect(menu.getByRole('menuitem', { name: 'New sequence' })).toHaveFocus();
  fireEvent.keyDown(document.activeElement ?? document.body, { key: 'ArrowDown' });
  expect(menu.getByRole('menuitem', { name: 'Open local file…' })).toHaveFocus();
  fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
  expect(trigger).toHaveFocus();
  expect(trigger).toHaveAttribute('aria-expanded', 'false');
  fireEvent.click(trigger);
  fireEvent.click(screen.getByRole('menuitem', { name: 'Open example' }));
  expect(workspace.getByRole('button', { name: 'Expand local workspace' })).toBeInTheDocument();
  expect(localStorage.getItem('plasmidpop.desktop.workspace.collapsed')).toBe('true');
  const tabs = within(screen.getByRole('tablist', { name: 'Open documents' }));
  expect(tabs.getByRole('tab', { name: 'Bench' })).toBeInTheDocument();
  expect(tabs.getByRole('tab', { selected: true })).toHaveTextContent('SYNPBR322');

  fireEvent.click(within(screen.getByRole('banner')).getByRole('button', { name: 'File' }));
  const fileMenu = within(screen.getByRole('menu', { name: 'File' }));
  for (const name of [/^New$/, /^Open file/, /^Open example/, /^Open from NCBI/]) {
    expect(fileMenu.queryByRole('menuitem', { name })).not.toBeInTheDocument();
  }
  expect(fileMenu.getByRole('menuitem', { name: /Download GenBank/ })).toBeInTheDocument();
  expect(fileMenu.getByRole('menuitem', { name: /Compare with/ })).toBeInTheDocument();
});

it('opens multiple local sequence files through the sidebar picker', async () => {
  stubDesktop();
  await renderApp(
    <>
      <WorkspaceSidebar />
      <App />
    </>,
  );
  const input = screen.getByLabelText('Open local file…', { selector: 'input' });
  expect(input).toHaveAttribute('multiple');
  const picked = vi.fn();
  input.addEventListener('click', picked);
  fireEvent.click(screen.getByRole('button', { name: 'New / Import' }));
  fireEvent.click(screen.getByRole('menuitem', { name: 'Open local file…' }));
  await act(() => Promise.resolve());
  expect(picked).toHaveBeenCalledOnce();
  fireEvent.change(input, {
    target: {
      files: [
        new File(['>LocalAlpha\nACGTACGT\n'], 'alpha.fa'),
        new File(['>LocalBeta\nTTGGCCAA\n'], 'beta.fa'),
      ],
    },
  });
  const tabs = within(screen.getByRole('tablist', { name: 'Open documents' }));
  expect(await tabs.findByRole('tab', { name: 'LocalAlpha' })).toBeInTheDocument();
  expect(await tabs.findByRole('tab', { name: 'LocalBeta' })).toBeInTheDocument();
});

it.each([
  ['New sequence', 'New sequence'],
  ['Get from NCBI…', 'Open from NCBI'],
])('opens the existing %s workflow without replacing the current tab', async (item, dialog) => {
  stubDesktop();
  await renderApp(
    <>
      <WorkspaceSidebar />
      <App />
    </>,
  );
  const trigger = screen.getByRole('button', { name: 'New / Import' });
  fireEvent.click(trigger);
  fireEvent.click(screen.getByRole('menuitem', { name: 'Open example' }));
  fireEvent.click(trigger);
  fireEvent.click(screen.getByRole('menuitem', { name: item }));
  expect(screen.getByRole('dialog', { name: dialog })).toBeInTheDocument();
  expect(screen.queryByRole('menu', { name: 'New / Import' })).not.toBeInTheDocument();
  expect(editorStore.getState().history?.present.name).toBe('SYNPBR322');
});

it('chooses a workspace folder separately from opening sequence files', async () => {
  const invoke = vi.fn((command: string) =>
    Promise.resolve(command === 'plugin:dialog|open' ? 'C:/Library' : []),
  );
  vi.stubGlobal('__TAURI_INTERNALS__', { invoke });
  render(<WorkspaceSidebar />);
  await act(() => Promise.resolve());
  const folder = screen.getByRole('button', { name: 'Open workspace folder…' });
  expect(screen.queryByRole('button', { name: 'Open' })).not.toBeInTheDocument();
  expect(
    screen.queryByRole('button', { name: 'Choose a plasmid folder…' }),
  ).not.toBeInTheDocument();
  fireEvent.click(folder);
  expect(await screen.findByText('Library')).toBeInTheDocument();
  expect(invoke).toHaveBeenCalledWith(
    'plugin:dialog|open',
    {
      options: {
        directory: true,
        multiple: false,
        title: 'Choose a local plasmid workspace folder',
      },
    },
    undefined,
  );
  fireEvent.click(screen.getByRole('button', { name: 'New / Import' }));
  const menu = within(screen.getByRole('menu', { name: 'New / Import' }));
  expect(menu.queryByRole('menuitem', { name: /folder/i })).not.toBeInTheDocument();
});

it.each([
  ['en', 'File library', 'All files', 'Nothing is stored.', 'Search by name or file name'],
  ['zh-CN', '文件库', '所有文件', '没有已存储的文档。', '按名称或文件名搜索'],
])(
  'opens the empty desktop library directly from startup (%s)',
  async (locale, label, title, empty, search) => {
    stubDesktop();
    localStorage.setItem('plasmidpop.language', locale);
    await renderApp(
      <>
        <WorkspaceSidebar />
        <App />
      </>,
    );
    const library = screen.getByRole('button', { name: label });
    library.focus();
    fireEvent.click(library);
    const dialog = screen.getByRole('dialog', { name: title });
    expect(within(dialog).getByText(empty)).toBeInTheDocument();
    const input = within(dialog).getByRole('searchbox', { name: search });
    expect(input).toHaveFocus();
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: title })).not.toBeInTheDocument();
    expect(library).toHaveFocus();
  },
);

it('browses stored files from the folded sidebar without leaving the active document', async () => {
  stubDesktop();
  const stored = SeqDocument.create({ name: 'Stored document', sequence: 'ACGT' });
  await getRepository().save('sidebar-stored', stored, 'stored.fa');
  await renderApp(
    <div className="desktop-shell">
      <WorkspaceSidebar />
      <App />
    </div>,
  );
  const files = within(screen.getByRole('complementary', { name: 'Local workspace' })).getByRole(
    'button',
    { name: 'File library' },
  );
  const tabs = within(screen.getByRole('tablist', { name: 'Open documents' }));
  expect(tabs.queryByRole('tab', { name: 'Files' })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'New / Import' }));
  fireEvent.click(screen.getByRole('menuitem', { name: 'Open example' }));
  const active = tabs.getByRole('tab', { selected: true });
  fireEvent.click(screen.getByRole('button', { name: 'Collapse local workspace' }));
  fireEvent.click(files);
  const dialog = within(screen.getByRole('dialog', { name: 'All files' }));
  expect(await dialog.findByText(stored.name)).toBeInTheDocument();
  expect(tabs.getByRole('tab', { selected: true })).toBe(active);
  fireEvent.click(dialog.getByRole('button', { name: 'Close' }));
  expect(screen.queryByRole('dialog', { name: 'All files' })).not.toBeInTheDocument();
  expect(tabs.getByRole('tab', { selected: true })).toBe(active);

  fireEvent.click(screen.getByRole('button', { name: 'PlasmidDesk' }));
  expect(screen.getByText('No sequence open')).toBeInTheDocument();
  expect(active).toBeInTheDocument();
  fireEvent.click(await screen.findByRole('button', { name: 'Browse all files…' }));
  expect(
    within(screen.getByRole('dialog', { name: 'All files' })).getByText(stored.name),
  ).toBeInTheDocument();
});

it('keeps Files as the first tab in the browser', async () => {
  await renderApp(<App />);
  const tabs = within(screen.getByRole('tablist', { name: 'Open documents' })).getAllByRole('tab');
  expect(tabs[0]).toHaveTextContent('Files');
  expect(tabs[1]).toHaveTextContent('Bench');
  const toolbar = within(screen.getByRole('banner'));
  for (const name of ['New', 'Open file', 'From NCBI…', 'Open example']) {
    expect(toolbar.getByRole('button', { name })).toBeInTheDocument();
  }
  expect(
    within(screen.getByRole('navigation')).getByRole('button', { name: 'New sequence' }),
  ).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'New / Import' })).not.toBeInTheDocument();
});

it('keeps the one-click toggle focused and remembers a folded sidebar on remount', async () => {
  stubDesktop();
  const side = render(<WorkspaceSidebar />);
  await act(() => Promise.resolve());
  const collapse = screen.getByRole('button', { name: 'Collapse local workspace' });
  expect(collapse).toHaveAttribute('aria-expanded', 'true');
  collapse.focus();
  fireEvent.click(collapse);
  const expand = screen.getByRole('button', { name: 'Expand local workspace' });
  expect(expand).toBe(collapse);
  expect(expand).toHaveFocus();
  expect(expand).toHaveAttribute('aria-expanded', 'false');
  expect(screen.queryByRole('button', { name: 'Open workspace folder…' })).not.toBeInTheDocument();
  side.unmount();

  render(<WorkspaceSidebar />);
  await act(() => Promise.resolve());
  const current = screen.getByRole('button', { name: 'Expand local workspace' });
  fireEvent.click(current);
  expect(screen.getByRole('button', { name: 'Open workspace folder…' })).toBeInTheDocument();
  fireEvent.keyDown(window, { key: 'b', ctrlKey: true });
  expect(screen.getByRole('button', { name: 'Expand local workspace' })).toBeInTheDocument();
});

function resizeWindow(width: number) {
  vi.stubGlobal('innerWidth', width);
  fireEvent.resize(window);
}

function renderSidebar() {
  return render(
    <div className="desktop-shell">
      <WorkspaceSidebar />
      <div className="app" />
    </div>,
  );
}

it('resizes with pointer and keyboard, restoring the chosen width after unfolding and remounting', async () => {
  stubDesktop();
  resizeWindow(1440);
  const initial = renderSidebar();
  await act(() => Promise.resolve());
  const getHandle = () => screen.getByRole('separator', { name: 'Resize the local workspace' });
  const handle = getHandle();
  expect(handle).toHaveAttribute('aria-orientation', 'vertical');
  expect(handle).toHaveAttribute('tabindex', '0');
  expect(handle).toHaveAttribute('aria-valuenow', '250');
  const shell = handle.parentElement;
  if (shell === null) throw new Error('Workspace divider has no shell');
  // jsdom has no layout; emulate the boxes at the current divider position.
  shell.getBoundingClientRect = () => new DOMRect(0, 0, window.innerWidth, 800);
  handle.getBoundingClientRect = () =>
    new DOMRect(Number(handle.getAttribute('aria-valuenow')), 0, 6, 800);
  handle.setPointerCapture = () => undefined;
  handle.hasPointerCapture = () => false;
  fireEvent.pointerDown(handle, { button: 0, clientX: 252, pointerId: 1 });
  fireEvent.pointerMove(handle, { clientX: 332, pointerId: 1 });
  fireEvent.pointerUp(handle, { pointerId: 1 });
  expect(handle).toHaveAttribute('aria-valuenow', '330');
  fireEvent.keyDown(handle, { key: 'ArrowRight' });
  expect(handle).toHaveAttribute('aria-valuenow', '346');

  fireEvent.click(screen.getByRole('button', { name: 'Collapse local workspace' }));
  expect(screen.queryByRole('separator')).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'File library' })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Expand local workspace' }));
  expect(getHandle()).toHaveAttribute('aria-valuenow', '346');
  initial.unmount();

  renderSidebar();
  await act(() => Promise.resolve());
  resizeWindow(900);
  expect(getHandle()).toHaveAttribute('aria-valuenow', '294');
  expect(screen.getByRole('complementary')).toHaveStyle({ width: '294px' });
  resizeWindow(1440);
  expect(getHandle()).toHaveAttribute('aria-valuenow', '346');
  fireEvent.doubleClick(getHandle());
  expect(getHandle()).toHaveAttribute('aria-valuenow', '250');
});

it('localizes the Files button, divider and both states of the toggle in Chinese', async () => {
  stubDesktop();
  localStorage.setItem('plasmidpop.language', 'zh-CN');
  renderSidebar();
  await act(() => Promise.resolve());

  expect(screen.getByRole('button', { name: '文件库' })).toBeInTheDocument();
  expect(screen.getByRole('separator', { name: '调整本地工作区宽度' })).toHaveAttribute(
    'aria-valuetext',
    '本地工作区宽度：250 像素',
  );
  fireEvent.click(screen.getByRole('button', { name: '折叠本地工作区' }));
  expect(screen.getByRole('button', { name: '展开本地工作区' })).toBeInTheDocument();
});

it('stacks the document views when the desktop Files panel leaves a narrow editor', async () => {
  stubDesktop();
  let measureApp: ((width: number) => void) | undefined;
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(private readonly notify: ResizeObserverCallback) {}

      observe(target: Element) {
        if (target.classList.contains('app')) {
          measureApp = (width) => {
            const entry = {
              target,
              contentRect: new DOMRect(0, 0, width, 800),
            } as ResizeObserverEntry;
            this.notify([entry], this);
          };
        }
      }

      unobserve() {
        // No layout observation is scheduled by this test double.
      }

      disconnect() {
        // No layout observation is scheduled by this test double.
      }
    },
  );
  await renderApp(
    <>
      <WorkspaceSidebar />
      <App />
    </>,
  );
  fireEvent.click(screen.getByRole('button', { name: 'New / Import' }));
  fireEvent.click(screen.getByRole('menuitem', { name: 'Open example' }));
  const divider = screen.getByRole('separator', { name: 'Resize the map and the sequence' });
  expect(divider).toHaveAttribute('aria-orientation', 'vertical');
  act(() => measureApp?.(788));
  expect(divider).toHaveAttribute('aria-orientation', 'horizontal');
  act(() => measureApp?.(1184));
  expect(divider).toHaveAttribute('aria-orientation', 'vertical');
});
