// @vitest-environment jsdom
import { render, screen, fireEvent, act } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import HelpView from '../../../src/renderer/components/HelpView.jsx';

beforeEach(() => {
  window.electronAPI = { app: { openExternal: vi.fn() } };
});

function article() {
  return document.querySelector('.help-doc');
}

describe('HelpView', () => {
  it('renders the overview doc by default', () => {
    render(<HelpView locale="en" />);
    expect(article().querySelector('h1')).toHaveTextContent('Saeng Documentation');
  });

  it('lists the doc groups in the sidebar', () => {
    render(<HelpView locale="en" />);
    for (const group of ['overview', 'using', 'platform', 'troubleshooting', 'frameworks']) {
      expect(screen.getByText(`help.group.${group}`)).toBeInTheDocument();
    }
  });

  it('opens a doc from the sidebar and marks it active', () => {
    render(<HelpView locale="en" />);
    fireEvent.click(screen.getByRole('button', { name: 'Ruby on Rails' }));
    expect(article().querySelector('h1')).toHaveTextContent('Ruby on Rails');
    expect(screen.getByRole('button', { name: 'Ruby on Rails' })).toHaveClass('active');
  });

  it('follows links between docs inside the view', () => {
    render(<HelpView locale="en" />);
    fireEvent.click(article().querySelector('a[href="Errors.md"]'));
    expect(article().querySelector('h1')).toHaveTextContent('Errors');
    expect(window.electronAPI.app.openExternal).not.toHaveBeenCalled();
  });

  it('goes back to the previous doc', () => {
    render(<HelpView locale="en" />);
    const back = screen.getByText('help.back').closest('button');
    expect(back).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Errors' }));
    expect(back).not.toBeDisabled();
    fireEvent.click(back);
    expect(article().querySelector('h1')).toHaveTextContent('Saeng Documentation');
  });

  it('opens repo files outside docs/ on GitHub', () => {
    render(<HelpView locale="en" />);
    fireEvent.click(article().querySelector('a[href="../CONTRIBUTING.md"]'));
    expect(window.electronAPI.app.openExternal).toHaveBeenCalledWith(
      'https://github.com/dfreerksen/saeng/blob/master/CONTRIBUTING.md',
    );
  });

  it('opens the current doc on GitHub', () => {
    render(<HelpView locale="en" />);
    fireEvent.click(screen.getByRole('button', { name: 'Django' }));
    fireEvent.click(screen.getByText('help.openOnGitHub').closest('button'));
    expect(window.electronAPI.app.openExternal).toHaveBeenCalledWith(
      'https://github.com/dfreerksen/saeng/blob/master/docs/frameworks/Django.md',
    );
  });

  it('filters the sidebar by search query', () => {
    render(<HelpView locale="en" />);
    fireEvent.change(screen.getByPlaceholderText('help.search.placeholder'), { target: { value: 'jekyll' } });
    expect(screen.getByRole('button', { name: 'Jekyll' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Mappings' })).not.toBeInTheDocument();
    expect(screen.queryByText('help.group.using')).not.toBeInTheDocument();
  });

  it('shows a message when the search has no results', () => {
    render(<HelpView locale="en" />);
    fireEvent.change(screen.getByPlaceholderText('help.search.placeholder'), { target: { value: 'zzzz-nothing-zzzz' } });
    expect(screen.getByText('help.search.noResults')).toBeInTheDocument();
  });

  it('clears the search after opening a result', () => {
    render(<HelpView locale="en" />);
    const search = screen.getByPlaceholderText('help.search.placeholder');
    fireEvent.change(search, { target: { value: 'jekyll' } });
    fireEvent.click(screen.getByRole('button', { name: 'Jekyll' }));
    expect(search).toHaveValue('');
    expect(article().querySelector('h1')).toHaveTextContent('Jekyll');
  });

  it('shows the English-only note for other locales', () => {
    render(<HelpView locale="fr" />);
    expect(screen.getByText('help.englishOnly')).toBeInTheDocument();
  });

  it('hides the English-only note for English', () => {
    render(<HelpView locale="en" />);
    expect(screen.queryByText('help.englishOnly')).not.toBeInTheDocument();
  });

  it('renders the article as left-to-right English', () => {
    render(<HelpView locale="ar" />);
    expect(article()).toHaveAttribute('lang', 'en');
    expect(article()).toHaveAttribute('dir', 'ltr');
  });
});

describe('HelpView — accessibility', () => {
  it('has a level-1 page heading and marks the open article in the navigation', () => {
    render(<HelpView locale="en" />);
    expect(screen.getByRole('heading', { level: 1, name: 'help.title' })).toBeInTheDocument();
    const current = document.querySelectorAll('.help-nav-item[aria-current="page"]');
    expect(current).toHaveLength(1);
    expect(current[0]).toHaveClass('active');
  });
});

describe('HelpView — focus after following a link', () => {
  it('moves focus to the new article when a link in the article opens another doc', () => {
    render(<HelpView locale="en" />);
    const link = article().querySelector('a[href="Errors.md"]');
    link.focus();
    fireEvent.click(link);
    expect(document.activeElement).toBe(article());
  });

  it('moves focus to the linked heading when the link names a section', () => {
    render(<HelpView locale="en" />);
    fireEvent.click(article().querySelector('a[href="Errors.md"]'));
    fireEvent.click(article().querySelector('a[href="Mappings.md#adding-a-mapping"]'));
    const heading = article().querySelector('#adding-a-mapping');
    expect(document.activeElement).toBe(heading);
    expect(heading).toHaveAttribute('tabindex', '-1');
  });

  it('leaves focus in the sidebar when a doc is picked from the list', () => {
    render(<HelpView locale="en" />);
    const item = screen.getByRole('button', { name: 'Errors' });
    item.focus();
    fireEvent.click(item);
    expect(document.activeElement).toBe(item);
  });
});

describe('HelpView — search announcements', () => {
  it('announces how many articles match, and when none do', () => {
    vi.useFakeTimers();
    try {
      render(<HelpView locale="en" />);
      const search = screen.getByRole('searchbox', { name: 'help.search.placeholder' });
      const status = document.querySelector('.help-nav .visually-hidden[role="status"]');
      fireEvent.change(search, { target: { value: 'rails' } });
      act(() => { vi.advanceTimersByTime(600); });
      expect(status).toHaveTextContent('help.search.results');
      fireEvent.change(search, { target: { value: 'zzzznotathing' } });
      act(() => { vi.advanceTimersByTime(600); });
      expect(status).toHaveTextContent('help.search.noResults');
    } finally {
      vi.useRealTimers();
    }
  });
});
