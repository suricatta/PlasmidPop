// @vitest-environment jsdom
import { act, fireEvent, render, screen, within } from '@testing-library/react';

import { WorkspaceSidebar } from '@/desktop/WorkspaceSidebar';
import { getRepository } from '@/storage';

import { App } from './App';
import { editorStore } from './state/editorStore';

const languageKey = 'plasmidpop.language';

beforeEach(() => {
  getRepository().setLastDocumentId(null);
  getRepository().setOpenDocumentIds([]);
  localStorage.removeItem(languageKey);
  act(() => {
    editorStore.closeAllDocuments();
    editorStore.setSidebarTab('features');
    editorStore.setSidebarOpen(true);
  });
});

afterEach(() => {
  localStorage.removeItem(languageKey);
});

function chooseChinese() {
  fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
  fireEvent.change(screen.getByRole('combobox', { name: 'Language' }), {
    target: { value: 'zh-CN' },
  });
  fireEvent.click(
    within(screen.getByRole('dialog', { name: '设置' })).getByRole('button', { name: '完成' }),
  );
}

it('switches the running app to Chinese and respects the saved setting on mount', () => {
  const first = render(<App />);
  expect(screen.getByText('No sequence open')).toBeInTheDocument();
  chooseChinese();
  expect(screen.getByText('未打开序列')).toBeInTheDocument();
  expect(document.documentElement).toHaveAttribute('lang', 'zh-CN');
  expect(localStorage.getItem(languageKey)).toBe('zh-CN');
  first.unmount();

  render(<App />);
  expect(screen.getByText('未打开序列')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: '设置' }));
  const select = screen.getByRole('combobox', { name: '语言' });
  expect(select).toHaveValue('zh-CN');
  fireEvent.change(select, { target: { value: 'en' } });
  expect(screen.getByText('No sequence open')).toBeInTheDocument();
  expect(localStorage.getItem(languageKey)).toBe('en');
});

it('reads the persisted locale on startup and localizes an open document without renaming its features', () => {
  localStorage.setItem(languageKey, 'zh-CN');
  render(<App />);
  fireEvent.click(screen.getByRole('button', { name: '打开示例' }));
  expect(screen.getByText('4,361 bp, 环状')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: '文件' })).toBeInTheDocument();
  const features = screen.getByRole('complementary', { name: '注释' });
  expect(within(features).getAllByRole('button', { name: /^tetgene/i }).length).toBeGreaterThan(0);
});

it('switches the desktop workspace alongside the app without requiring a restart', async () => {
  vi.stubGlobal('__TAURI_INTERNALS__', { invoke: () => Promise.resolve([]) });
  try {
    render(
      <>
        <WorkspaceSidebar />
        <App />
      </>,
    );
    await act(() => Promise.resolve());
    expect(screen.getByRole('complementary', { name: 'Local workspace' })).toBeInTheDocument();
    chooseChinese();
    const workspace = screen.getByRole('complementary', { name: '本地工作区' });
    expect(
      within(workspace).getByRole('button', { name: '打开工作区文件夹…' }),
    ).toBeInTheDocument();
    fireEvent.click(within(workspace).getByRole('button', { name: '新建 / 导入' }));
    expect(
      within(workspace)
        .getAllByRole('menuitem')
        .map((item) => item.textContent),
    ).toEqual(['新建序列', '打开本地文件…', '从 NCBI 获取…', '打开示例']);
  } finally {
    vi.unstubAllGlobals();
  }
});

it('localizes editing an actual feature and its selection status in Chinese', () => {
  localStorage.setItem(languageKey, 'zh-CN');
  render(<App />);
  fireEvent.click(screen.getByRole('button', { name: '打开示例' }));
  act(() => {
    editorStore.setSelection({ start: 0, end: 20 });
  });
  expect(screen.getByText(/已选中 20 bp/)).toBeInTheDocument();
  const edit = screen.getByRole('toolbar', { name: '编辑' });
  fireEvent.click(within(edit).getByRole('button', { name: /添加注释/ }));
  expect(screen.getByRole('textbox', { name: '名称' })).toHaveValue('New feature');
  expect(screen.getByRole('button', { name: '保存更改' })).toBeInTheDocument();
});
