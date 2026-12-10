// @vitest-environment jsdom
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../../../../src/renderer/components/modals/Modal.jsx', () => ({
  default: ({ children }) => <div data-testid="modal-wrapper">{children}</div>,
}));

vi.mock('../../../../src/renderer/components/utilities/Tooltip.jsx', () => ({
  default: ({ children }) => children,
}));

import MockModal from '../../../../src/renderer/components/modals/MockModal.jsx';
import { I18nContext } from '../../../../src/renderer/js/i18nContext.js';

const t = (key, vars) => (vars ? `${key}:${JSON.stringify(vars)}` : key);

beforeEach(() => {
  Object.assign(navigator, { clipboard: { writeText: vi.fn() } });
});

const SAMPLE_MAPPINGS = [
  { id: 'm1', domain: 'myapp.local', port: 3000, https: false, enabled: true },
  { id: 'm2', domain: 'api.myapp.local', port: 4000, https: true, enabled: true },
];

const EXISTING_MOCK = {
  id: 'mock1',
  mappingId: 'm2',
  method: 'POST',
  pathPattern: '^/api/ping$',
  statusCode: 201,
  delayMs: 500,
  headers: [{ name: 'X-Mock', value: 'yes' }],
  body: '{"ok":true}',
  conditions: [{ type: 'header', key: 'x-token', operator: 'exists', value: '' }],
};

function renderAddModal(props = {}) {
  const defaults = {
    mappings: SAMPLE_MAPPINGS,
    onClose: vi.fn(),
    onSubmit: vi.fn(),
    showToast: vi.fn(),
    t,
  };
  return render(
    <I18nContext value={t}>
      <MockModal {...defaults} {...props} />
    </I18nContext>
  );
}

function renderEditModal(props = {}) {
  return renderAddModal({ mock: EXISTING_MOCK, ...props });
}

describe('MockModal — add mode', () => {
  it('renders the add title', () => {
    renderAddModal();
    expect(screen.getByText('mocks.modals.manage.addTitle')).toBeInTheDocument();
  });

  it('does not render the edit title', () => {
    renderAddModal();
    expect(screen.queryByText('mocks.modals.manage.editTitle')).not.toBeInTheDocument();
  });

  it('renders the add submit button', () => {
    renderAddModal();
    expect(screen.getByText('mappings.modals.manage.buttons.add')).toBeInTheDocument();
  });

  it('defaults the mapping select to the first mapping', () => {
    const { container } = renderAddModal();
    const mappingSelect = container.querySelectorAll('.form-input')[0];
    expect(mappingSelect.value).toBe('m1');
  });

  it('defaults the method select to "*"', () => {
    const { container } = renderAddModal();
    const methodSelect = container.querySelectorAll('.form-input')[1];
    expect(methodSelect.value).toBe('*');
  });

  it('shows "any" translation for the "*" method option', () => {
    renderAddModal();
    expect(screen.getByText('mocks.modals.manage.form.method.any')).toBeInTheDocument();
  });

  it('starts with an empty path pattern field', () => {
    const { container } = renderAddModal();
    const pathInput = container.querySelectorAll('.form-input')[2];
    expect(pathInput.value).toBe('');
  });

  it('focuses the path pattern field on mount', () => {
    const { container } = renderAddModal();
    const pathInput = container.querySelectorAll('.form-input')[2];
    expect(document.activeElement).toBe(pathInput);
  });

  it('starts with status code defaulting to 200', () => {
    const { container } = renderAddModal();
    const numberInputs = container.querySelectorAll('input[type="number"]');
    expect(numberInputs[0].value).toBe('200');
  });

  it('starts with delay defaulting to 0', () => {
    const { container } = renderAddModal();
    const numberInputs = container.querySelectorAll('input[type="number"]');
    expect(numberInputs[1].value).toBe('0');
  });

  it('starts with an empty body field', () => {
    const { container } = renderAddModal();
    const bodyTextarea = container.querySelector('textarea');
    expect(bodyTextarea.value).toBe('');
  });

  it('starts with no header rows', () => {
    const { container } = renderAddModal();
    expect(container.querySelectorAll('.header-row')).toHaveLength(0);
  });
});

describe('MockModal — edit mode', () => {
  it('renders the edit title', () => {
    renderEditModal();
    expect(screen.getByText('mocks.modals.manage.editTitle')).toBeInTheDocument();
  });

  it('renders the edit submit button', () => {
    renderEditModal();
    expect(screen.getByText('mappings.modals.manage.buttons.update')).toBeInTheDocument();
  });

  it('pre-fills the mapping select', () => {
    const { container } = renderEditModal();
    const mappingSelect = container.querySelectorAll('.form-input')[0];
    expect(mappingSelect.value).toBe('m2');
  });

  it('pre-fills the method select', () => {
    const { container } = renderEditModal();
    const methodSelect = container.querySelectorAll('.form-input')[1];
    expect(methodSelect.value).toBe('POST');
  });

  it('pre-fills the path pattern field', () => {
    const { container } = renderEditModal();
    const pathInput = container.querySelectorAll('.form-input')[2];
    expect(pathInput.value).toBe('^/api/ping$');
  });

  it('pre-fills the status code field', () => {
    const { container } = renderEditModal();
    const numberInputs = container.querySelectorAll('input[type="number"]');
    expect(numberInputs[0].value).toBe('201');
  });

  it('pre-fills the delay field', () => {
    const { container } = renderEditModal();
    const numberInputs = container.querySelectorAll('input[type="number"]');
    expect(numberInputs[1].value).toBe('500');
  });

  it('pre-fills the body field', () => {
    const { container } = renderEditModal();
    const bodyTextarea = container.querySelector('textarea');
    expect(bodyTextarea.value).toBe('{"ok":true}');
  });

  it('pre-fills header rows', () => {
    const { container } = renderEditModal();
    // Both HeaderListEditor and ConditionListEditor render `.header-row` elements;
    // the condition row (from EXISTING_MOCK.conditions) comes first in the form.
    const headerRows = container.querySelectorAll('.header-row');
    expect(headerRows).toHaveLength(2);
    expect(headerRows[1].querySelectorAll('.form-input')[0].value).toBe('X-Mock');
    expect(headerRows[1].querySelectorAll('.form-input')[1].value).toBe('yes');
  });

  it('pre-fills condition rows', () => {
    const { container } = renderEditModal();
    const conditionRow = container.querySelectorAll('.header-row')[0];
    const inputs = conditionRow.querySelectorAll('.form-input');
    expect(inputs[0].value).toBe('header');
    expect(inputs[1].value).toBe('x-token');
    expect(inputs[2].value).toBe('exists');
  });
});

describe('MockModal — cancel', () => {
  it('calls onClose when the cancel button is clicked', () => {
    const onClose = vi.fn();
    renderAddModal({ onClose });
    fireEvent.click(screen.getByText('mappings.modals.manage.buttons.cancel'));
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('calls onClose when the close (×) button is clicked', () => {
    const onClose = vi.fn();
    renderAddModal({ onClose });
    fireEvent.click(screen.getByRole('button', { name: /close/i }));
    expect(onClose).toHaveBeenCalledOnce();
  });
});

describe('MockModal — validation', () => {
  it('shows a mapping error when there are no mappings to select from', async () => {
    const onSubmit = vi.fn();
    const { container } = renderAddModal({ mappings: [], onSubmit });
    const pathInput = container.querySelectorAll('.form-input')[2];
    fireEvent.change(pathInput, { target: { value: '^/api$' } });
    fireEvent.click(screen.getByText('mappings.modals.manage.buttons.add'));
    await waitFor(() => {
      expect(screen.getByText('mocks.modals.manage.form.mapping.error')).toBeInTheDocument();
    });
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('shows a path error when the path pattern is empty', async () => {
    const onSubmit = vi.fn();
    renderAddModal({ onSubmit });
    fireEvent.click(screen.getByText('mappings.modals.manage.buttons.add'));
    await waitFor(() => {
      expect(screen.getByText('mocks.modals.manage.form.path.error.required')).toBeInTheDocument();
    });
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('shows a path error when the path pattern is not a valid regex', async () => {
    const onSubmit = vi.fn();
    const { container } = renderAddModal({ onSubmit });
    const pathInput = container.querySelectorAll('.form-input')[2];
    fireEvent.change(pathInput, { target: { value: '(unterminated' } });
    fireEvent.click(screen.getByText('mappings.modals.manage.buttons.add'));
    await waitFor(() => {
      expect(screen.getByText('mocks.modals.manage.form.path.error.invalid')).toBeInTheDocument();
    });
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('shows a status error when the status code is out of range', async () => {
    const onSubmit = vi.fn();
    const { container } = renderAddModal({ onSubmit });
    const pathInput = container.querySelectorAll('.form-input')[2];
    const statusInput = container.querySelector('input[type="number"]');
    fireEvent.change(pathInput, { target: { value: '^/api$' } });
    fireEvent.change(statusInput, { target: { value: '700' } });
    fireEvent.click(screen.getByText('mappings.modals.manage.buttons.add'));
    await waitFor(() => {
      expect(screen.getByText('mocks.modals.manage.form.status.error')).toBeInTheDocument();
    });
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('shows a status error when the status code is zero', async () => {
    const onSubmit = vi.fn();
    const { container } = renderAddModal({ onSubmit });
    const pathInput = container.querySelectorAll('.form-input')[2];
    const statusInput = container.querySelector('input[type="number"]');
    fireEvent.change(pathInput, { target: { value: '^/api$' } });
    fireEvent.change(statusInput, { target: { value: '0' } });
    fireEvent.click(screen.getByText('mappings.modals.manage.buttons.add'));
    await waitFor(() => {
      expect(screen.getByText('mocks.modals.manage.form.status.error')).toBeInTheDocument();
    });
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('shows a delay error when the delay is out of range', async () => {
    const onSubmit = vi.fn();
    const { container } = renderAddModal({ onSubmit });
    const pathInput = container.querySelectorAll('.form-input')[2];
    const numberInputs = container.querySelectorAll('input[type="number"]');
    fireEvent.change(pathInput, { target: { value: '^/api$' } });
    fireEvent.change(numberInputs[1], { target: { value: '50000' } });
    fireEvent.click(screen.getByText('mappings.modals.manage.buttons.add'));
    await waitFor(() => {
      expect(screen.getByText('mocks.modals.manage.form.delay.error')).toBeInTheDocument();
    });
    expect(onSubmit).not.toHaveBeenCalled();
  });
});

describe('MockModal — successful submit', () => {
  it('calls onSubmit with the expected payload shape', async () => {
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    const { container } = renderAddModal({ onSubmit });
    const pathInput = container.querySelectorAll('.form-input')[2];
    fireEvent.change(pathInput, { target: { value: '^/api/ping$' } });
    fireEvent.click(screen.getByText('mappings.modals.manage.buttons.add'));
    await waitFor(() => {
      expect(onSubmit).toHaveBeenCalledWith({
        mappingId: 'm1',
        method: '*',
        pathPattern: '^/api/ping$',
        statusCode: 200,
        delayMs: 0,
        headers: [],
        body: '',
        conditions: [],
      });
    });
  });

  it('trims the path pattern before submitting', async () => {
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    const { container } = renderAddModal({ onSubmit });
    const pathInput = container.querySelectorAll('.form-input')[2];
    fireEvent.change(pathInput, { target: { value: '  ^/api/ping$  ' } });
    fireEvent.click(screen.getByText('mappings.modals.manage.buttons.add'));
    await waitFor(() => {
      expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ pathPattern: '^/api/ping$' }));
    });
  });

  it('includes the selected mapping, method, and status code', async () => {
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    const { container } = renderAddModal({ onSubmit });
    const mappingSelect = container.querySelectorAll('.form-input')[0];
    const methodSelect = container.querySelectorAll('.form-input')[1];
    const pathInput = container.querySelectorAll('.form-input')[2];
    const statusInput = container.querySelector('input[type="number"]');
    fireEvent.change(mappingSelect, { target: { value: 'm2' } });
    fireEvent.change(methodSelect, { target: { value: 'GET' } });
    fireEvent.change(pathInput, { target: { value: '^/users$' } });
    fireEvent.change(statusInput, { target: { value: '404' } });
    fireEvent.click(screen.getByText('mappings.modals.manage.buttons.add'));
    await waitFor(() => {
      expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({
        mappingId: 'm2',
        method: 'GET',
        pathPattern: '^/users$',
        statusCode: 404,
      }));
    });
  });

  it('includes headers added via the header list editor', async () => {
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    const { container } = renderAddModal({ onSubmit });
    const pathInput = container.querySelectorAll('.form-input')[2];
    fireEvent.change(pathInput, { target: { value: '^/api$' } });

    fireEvent.click(screen.getByText('mappings.modals.manage.form.headers.add'));
    const headerRow = container.querySelector('.header-row');
    const headerInputs = headerRow.querySelectorAll('.form-input');
    fireEvent.change(headerInputs[0], { target: { value: 'Content-Type' } });
    fireEvent.change(headerInputs[1], { target: { value: 'application/json' } });

    fireEvent.click(screen.getByText('mappings.modals.manage.buttons.add'));
    await waitFor(() => {
      expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({
        headers: [{ name: 'Content-Type', value: 'application/json' }],
      }));
    });
  });

  it('includes the response body', async () => {
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    const { container } = renderAddModal({ onSubmit });
    const pathInput = container.querySelectorAll('.form-input')[2];
    const bodyTextarea = container.querySelector('textarea');
    fireEvent.change(pathInput, { target: { value: '^/api$' } });
    fireEvent.change(bodyTextarea, { target: { value: '{"ok":true}' } });
    fireEvent.click(screen.getByText('mappings.modals.manage.buttons.add'));
    await waitFor(() => {
      expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ body: '{"ok":true}' }));
    });
  });

  it('disables the submit button while submitting', async () => {
    let resolve;
    const onSubmit = vi.fn().mockReturnValue(new Promise((r) => { resolve = r; }));
    const { container } = renderAddModal({ onSubmit });
    const pathInput = container.querySelectorAll('.form-input')[2];
    fireEvent.change(pathInput, { target: { value: '^/api$' } });
    fireEvent.click(screen.getByText('mappings.modals.manage.buttons.add'));
    await waitFor(() => {
      expect(screen.getByText('mappings.modals.manage.buttons.add')).toBeDisabled();
    });
    await act(async () => { resolve(); });
  });

  it('surfaces a server-side error returned from onSubmit as a path error', async () => {
    const onSubmit = vi.fn().mockResolvedValue({ success: false, error: 'Invalid path pattern: boom' });
    const { container } = renderAddModal({ onSubmit });
    const pathInput = container.querySelectorAll('.form-input')[2];
    fireEvent.change(pathInput, { target: { value: '^/api$' } });
    fireEvent.click(screen.getByText('mappings.modals.manage.buttons.add'));
    await waitFor(() => {
      expect(screen.getByText('Invalid path pattern: boom')).toBeInTheDocument();
    });
  });
});

describe('MockModal — conditions', () => {
  it('starts with no condition rows in add mode', () => {
    const { container } = renderAddModal();
    expect(container.querySelectorAll('.header-row')).toHaveLength(0);
  });

  it('includes a condition added via the condition list editor', async () => {
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    const { container } = renderAddModal({ onSubmit });
    const pathInput = container.querySelectorAll('.form-input')[2];
    fireEvent.change(pathInput, { target: { value: '^/api$' } });

    fireEvent.click(screen.getByText('mocks.modals.manage.form.conditions.add'));
    const conditionRow = container.querySelector('.header-row');
    const [typeSelect, keyInput, operatorSelect, valueInput] = conditionRow.querySelectorAll('.form-input');
    fireEvent.change(typeSelect, { target: { value: 'query' } });
    fireEvent.change(keyInput, { target: { value: 'debug' } });
    fireEvent.change(operatorSelect, { target: { value: 'contains' } });
    fireEvent.change(valueInput, { target: { value: 'true' } });

    fireEvent.click(screen.getByText('mappings.modals.manage.buttons.add'));
    await waitFor(() => {
      expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({
        conditions: [{ type: 'query', key: 'debug', operator: 'contains', value: 'true' }],
      }));
    });
  });

  it('shows a conditions error and blocks submit when a regex condition is invalid', async () => {
    const onSubmit = vi.fn();
    const { container } = renderAddModal({ onSubmit });
    const pathInput = container.querySelectorAll('.form-input')[2];
    fireEvent.change(pathInput, { target: { value: '^/api$' } });

    fireEvent.click(screen.getByText('mocks.modals.manage.form.conditions.add'));
    const conditionRow = container.querySelector('.header-row');
    const [, , operatorSelect, valueInput] = conditionRow.querySelectorAll('.form-input');
    fireEvent.change(operatorSelect, { target: { value: 'regex' } });
    fireEvent.change(valueInput, { target: { value: '(unterminated' } });

    fireEvent.click(screen.getByText('mappings.modals.manage.buttons.add'));
    await waitFor(() => {
      expect(screen.getByText('mocks.modals.manage.form.conditions.error.invalidRegex')).toBeInTheDocument();
    });
    expect(onSubmit).not.toHaveBeenCalled();
  });
});

describe('MockModal — convert mode (initialValues)', () => {
  const INITIAL_VALUES = {
    mappingId: 'm2',
    method: 'GET',
    pathPattern: '^/api/users$',
    statusCode: 404,
    delayMs: 100,
    headers: [{ name: 'content-type', value: 'application/json' }],
    body: '{"error":"not found"}',
  };

  function renderConvertModal(props = {}) {
    return renderAddModal({ initialValues: INITIAL_VALUES, ...props });
  }

  it('shows the add title, not the edit title', () => {
    renderConvertModal();
    expect(screen.getByText('mocks.modals.manage.addTitle')).toBeInTheDocument();
    expect(screen.queryByText('mocks.modals.manage.editTitle')).not.toBeInTheDocument();
  });

  it('shows the add submit button, not update', () => {
    renderConvertModal();
    expect(screen.getByText('mappings.modals.manage.buttons.add')).toBeInTheDocument();
    expect(screen.queryByText('mappings.modals.manage.buttons.update')).not.toBeInTheDocument();
  });

  it('pre-fills the mapping select from initialValues', () => {
    const { container } = renderConvertModal();
    expect(container.querySelectorAll('.form-input')[0].value).toBe('m2');
  });

  it('pre-fills the method select from initialValues', () => {
    const { container } = renderConvertModal();
    expect(container.querySelectorAll('.form-input')[1].value).toBe('GET');
  });

  it('pre-fills the path pattern field from initialValues', () => {
    const { container } = renderConvertModal();
    expect(container.querySelectorAll('.form-input')[2].value).toBe('^/api/users$');
  });

  it('pre-fills the status code from initialValues', () => {
    const { container } = renderConvertModal();
    expect(container.querySelectorAll('input[type="number"]')[0].value).toBe('404');
  });

  it('pre-fills the delay from initialValues', () => {
    const { container } = renderConvertModal();
    expect(container.querySelectorAll('input[type="number"]')[1].value).toBe('100');
  });

  it('pre-fills the body from initialValues', () => {
    const { container } = renderConvertModal();
    expect(container.querySelector('textarea').value).toBe('{"error":"not found"}');
  });

  it('pre-fills headers from initialValues', () => {
    const { container } = renderConvertModal();
    const headerRows = container.querySelectorAll('.header-row');
    expect(headerRows).toHaveLength(1);
    expect(headerRows[0].querySelectorAll('.form-input')[0].value).toBe('content-type');
    expect(headerRows[0].querySelectorAll('.form-input')[1].value).toBe('application/json');
  });

  it('submits as a new mock (not an update)', async () => {
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    renderConvertModal({ onSubmit });
    fireEvent.click(screen.getByText('mappings.modals.manage.buttons.add'));
    await waitFor(() => {
      expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({
        mappingId: 'm2',
        method: 'GET',
        pathPattern: '^/api/users$',
        statusCode: 404,
      }));
    });
  });
});

describe('MockModal — mapping sort order', () => {
  const UNSORTED_MAPPINGS = [
    { id: 'm-wild', domain: '*.myapp.local', port: 3000, https: false, enabled: true },
    { id: 'm-sub', domain: 'api.myapp.local', port: 4000, https: false, enabled: true },
    { id: 'm-bare', domain: 'myapp.local', port: 5000, https: false, enabled: true },
    { id: 'm-other', domain: 'other.test', port: 6000, https: false, enabled: true },
  ];

  it('renders mapping options sorted by base domain, then subdomain rank', () => {
    const { container } = renderAddModal({ mappings: UNSORTED_MAPPINGS });
    const options = [...container.querySelectorAll('.form-input')[0].querySelectorAll('option')];
    const domains = options.filter((o) => o.value).map((o) => o.textContent);
    expect(domains).toEqual([
      'myapp.local',
      'api.myapp.local',
      '*.myapp.local',
      'other.test',
    ]);
  });

  it('defaults the mapping select to the first sorted mapping, not the first in the array', () => {
    const { container } = renderAddModal({ mappings: UNSORTED_MAPPINGS });
    const mappingSelect = container.querySelectorAll('.form-input')[0];
    expect(mappingSelect.value).toBe('m-bare');
  });

  it('submits the first sorted mapping id when no explicit selection is made', async () => {
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    const { container } = renderAddModal({ mappings: UNSORTED_MAPPINGS, onSubmit });
    const pathInput = container.querySelectorAll('.form-input')[2];
    fireEvent.change(pathInput, { target: { value: '^/test$' } });
    fireEvent.click(screen.getByText('mappings.modals.manage.buttons.add'));
    await waitFor(() => {
      expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ mappingId: 'm-bare' }));
    });
  });
});

describe('MockModal — help panel', () => {
  function getHelpBtn(container) {
    return container.querySelector('.btn-help');
  }

  it('renders the help button in the header', () => {
    const { container } = renderAddModal();
    expect(getHelpBtn(container)).toBeInTheDocument();
    expect(getHelpBtn(container).closest('.modal-header')).toBeInTheDocument();
  });

  it('does not show the help panel by default', () => {
    renderAddModal();
    expect(screen.queryByText('mocks.modals.manage.help.title')).not.toBeInTheDocument();
  });

  it('shows the help panel when the help button is clicked', () => {
    const { container } = renderAddModal();
    fireEvent.click(getHelpBtn(container));
    expect(screen.getByText('mocks.modals.manage.help.title')).toBeInTheDocument();
    expect(container.querySelector('.mock-modal-help-pane')).toBeInTheDocument();
  });

  it('adds the expanded class to the modal dialog when help is shown', () => {
    const { container } = renderAddModal();
    fireEvent.click(getHelpBtn(container));
    expect(container.querySelector('.mock-modal-expanded')).toBeInTheDocument();
  });

  it('hides the help panel when the help button is clicked again', () => {
    const { container } = renderAddModal();
    const helpBtn = getHelpBtn(container);
    fireEvent.click(helpBtn);
    expect(screen.getByText('mocks.modals.manage.help.title')).toBeInTheDocument();
    fireEvent.click(helpBtn);
    expect(screen.queryByText('mocks.modals.manage.help.title')).not.toBeInTheDocument();
  });

  it('renders regex examples in the help panel', () => {
    const { container } = renderAddModal();
    fireEvent.click(getHelpBtn(container));
    expect(screen.getByText('^/api/users$')).toBeInTheDocument();
    expect(screen.getByText('mocks.modals.manage.help.examples.exact')).toBeInTheDocument();
  });

  it('copies a pattern to the clipboard and shows a toast', () => {
    const showToast = vi.fn();
    const { container } = renderAddModal({ showToast });
    fireEvent.click(getHelpBtn(container));
    const firstCopyBtn = container.querySelector('.mock-modal-help-pane .btn-copy');
    fireEvent.click(firstCopyBtn);
    expect(navigator.clipboard.writeText).toHaveBeenCalledWith('^/api/users$');
    expect(showToast).toHaveBeenCalledWith('flash.copied:{"url":"^/api/users$"}', 'success');
  });

  it('marks the help button active when the panel is open', () => {
    const { container } = renderAddModal();
    const helpBtn = getHelpBtn(container);
    expect(helpBtn).not.toHaveClass('active');
    fireEvent.click(helpBtn);
    expect(helpBtn).toHaveClass('active');
  });
});

describe('MockModal — accessibility', () => {
  it('gives every form control an accessible name', () => {
    const { container } = renderAddModal();
    for (const control of container.querySelectorAll('input, select, textarea')) {
      expect(control).toHaveAccessibleName();
    }
  });

  it('ties the path pattern field to its label and hint', () => {
    renderAddModal();
    expect(screen.getByRole('textbox', { name: /mocks\.modals\.manage\.form\.path\.label/ }))
      .toHaveAccessibleDescription('mocks.modals.manage.form.path.hint');
  });

  it('names the regex help toggle and reports whether it is open', () => {
    renderAddModal();
    const toggle = screen.getByRole('button', { name: 'mocks.modals.manage.help.title' });
    expect(toggle).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-pressed', 'true');
  });
});
