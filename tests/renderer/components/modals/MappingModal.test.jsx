// @vitest-environment jsdom
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';

vi.mock('../../../../src/renderer/components/modals/Modal.jsx', () => ({
  default: ({ children }) => <div data-testid="modal-wrapper">{children}</div>,
}));

import MappingModal from '../../../../src/renderer/components/modals/MappingModal.jsx';
import { I18nContext } from '../../../../src/renderer/js/i18nContext.js';

const STRINGS = {
  'mappings.modals.manage.form.domain.accessedUsing': 'Accessed using: {url}',
  'mappings.modals.manage.form.domain.wildcardExample': 'For example: {url}',
};

function t(key, vars) {
  let str = STRINGS[key] ?? key;
  if (vars) {
    for (const [k, v] of Object.entries(vars)) {
      str = str.replaceAll(`{${k}}`, String(v));
    }
  }
  return str;
}

const EXISTING_MAPPING = {
  id: 'abc',
  domain: 'api.myapp.local',
  host: '192.168.1.10',
  port: 4000,
  https: true,
  enabled: true,
};

function renderAddModal(props = {}) {
  const defaults = {
    mappings: [],
    onClose: vi.fn(),
    onSubmit: vi.fn(),
    t,
  };
  return render(
    <I18nContext value={t}>
      <MappingModal {...defaults} {...props} />
    </I18nContext>
  );
}

function renderEditModal(props = {}) {
  return renderAddModal({ mapping: EXISTING_MAPPING, ...props });
}

describe('MappingModal — add mode', () => {
  it('renders the add title', () => {
    renderAddModal();
    expect(screen.getByText('mappings.modals.manage.addTitle')).toBeInTheDocument();
  });

  it('does not render the edit title', () => {
    renderAddModal();
    expect(screen.queryByText('mappings.modals.manage.editTitle')).not.toBeInTheDocument();
  });

  it('renders the add submit button', () => {
    renderAddModal();
    expect(screen.getByText('mappings.modals.manage.buttons.add')).toBeInTheDocument();
  });

  it('starts with an empty domain field', () => {
    const { container } = renderAddModal();
    const domainInput = container.querySelectorAll('.form-input')[1];
    expect(domainInput.value).toBe('');
  });

  it('starts with port defaulting to 3000', () => {
    const { container } = renderAddModal();
    const portInput = container.querySelector('input[type="number"]');
    expect(portInput.value).toBe('3000');
  });

  it('starts with host defaulting to 127.0.0.1', () => {
    const { container } = renderAddModal();
    const hostInput = container.querySelectorAll('.form-input')[2];
    expect(hostInput.value).toBe('127.0.0.1');
  });

  it('starts with https unchecked', () => {
    const { container } = renderAddModal();
    const httpsCheckbox = container.querySelector('.checkbox-row input[type="checkbox"]');
    expect(httpsCheckbox).not.toBeChecked();
  });

  it('starts with mocksEnabled unchecked', () => {
    const { container } = renderAddModal();
    const checkboxes = container.querySelectorAll('.checkbox-row input[type="checkbox"]');
    expect(checkboxes[1]).not.toBeChecked();
  });

  it('starts with pathRewriteFrom and pathRewriteTo empty', () => {
    const { container } = renderAddModal();
    const formInputs = container.querySelectorAll('.form-input');
    expect(formInputs[4].value).toBe('');
    expect(formInputs[5].value).toBe('');
  });
});

describe('MappingModal — edit mode', () => {
  it('renders the edit title', () => {
    renderEditModal();
    expect(screen.getByText('mappings.modals.manage.editTitle')).toBeInTheDocument();
  });

  it('pre-fills the domain input', () => {
    const { container } = renderEditModal();
    const domainInput = container.querySelectorAll('.form-input')[1];
    expect(domainInput.value).toBe('myapp');
  });

  it('pre-fills the subdomain input', () => {
    const { container } = renderEditModal();
    const subdomainInput = container.querySelectorAll('.form-input')[0];
    expect(subdomainInput.value).toBe('api');
  });

  it('pre-fills the port input', () => {
    const { container } = renderEditModal();
    const portInput = container.querySelector('input[type="number"]');
    expect(portInput.value).toBe('4000');
  });

  it('pre-fills the https checkbox', () => {
    const { container } = renderEditModal();
    const httpsCheckbox = container.querySelector('.checkbox-row input[type="checkbox"]');
    expect(httpsCheckbox).toBeChecked();
  });

  it('pre-fills the mocksEnabled checkbox when the mapping has mocking enabled', () => {
    const { container } = renderEditModal({ mapping: { ...EXISTING_MAPPING, mocksEnabled: true } });
    const checkboxes = container.querySelectorAll('.checkbox-row input[type="checkbox"]');
    expect(checkboxes[1]).toBeChecked();
  });

  it('pre-fills the host input', () => {
    const { container } = renderEditModal();
    const hostInput = container.querySelectorAll('.form-input')[2];
    expect(hostInput.value).toBe('192.168.1.10');
  });

  it('pre-fills pathRewriteFrom and pathRewriteTo when the mapping has a rewrite rule', () => {
    const { container } = renderEditModal({
      mapping: { ...EXISTING_MAPPING, pathRewriteFrom: '/api/v2', pathRewriteTo: '/v3' },
    });
    const formInputs = container.querySelectorAll('.form-input');
    expect(formInputs[4].value).toBe('/api/v2');
    expect(formInputs[5].value).toBe('/v3');
  });

  it('renders the edit submit button', () => {
    renderEditModal();
    expect(screen.getByText('mappings.modals.manage.buttons.update')).toBeInTheDocument();
  });
});

describe('MappingModal — input lowercasing', () => {
  it('lowercases the domain as the user types', () => {
    const { container } = renderAddModal();
    const domainInput = container.querySelectorAll('.form-input')[1];
    fireEvent.change(domainInput, { target: { value: 'MyApp' } });
    expect(domainInput.value).toBe('myapp');
  });

  it('lowercases the subdomain as the user types', () => {
    const { container } = renderAddModal();
    const subdomainInput = container.querySelectorAll('.form-input')[0];
    fireEvent.change(subdomainInput, { target: { value: 'API' } });
    expect(subdomainInput.value).toBe('api');
  });
});

describe('MappingModal — cancel', () => {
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

describe('MappingModal — validation', () => {
  it('shows domain error when domain is empty on submit', async () => {
    renderAddModal();
    fireEvent.click(screen.getByText('mappings.modals.manage.buttons.add'));
    await waitFor(() => {
      expect(screen.getByText('mappings.modals.manage.form.domain.error.invalid')).toBeInTheDocument();
    });
  });

  it('shows domain error when domain is invalid', async () => {
    const { container } = renderAddModal();
    const domainInput = container.querySelectorAll('.form-input')[1];
    fireEvent.change(domainInput, { target: { value: '-invalid' } });
    fireEvent.click(screen.getByText('mappings.modals.manage.buttons.add'));
    await waitFor(() => {
      expect(screen.getByText('mappings.modals.manage.form.domain.error.invalid')).toBeInTheDocument();
    });
  });

  it('shows subdomain error when subdomain is invalid', async () => {
    const { container } = renderAddModal();
    const subdomainInput = container.querySelectorAll('.form-input')[0];
    const domainInput = container.querySelectorAll('.form-input')[1];
    fireEvent.change(subdomainInput, { target: { value: '-bad' } });
    fireEvent.change(domainInput, { target: { value: 'myapp' } });
    fireEvent.click(screen.getByText('mappings.modals.manage.buttons.add'));
    await waitFor(() => {
      expect(screen.getByText('mappings.modals.manage.form.subdomain.error')).toBeInTheDocument();
    });
  });

  it('shows port error when port is zero', async () => {
    const { container } = renderAddModal();
    const domainInput = container.querySelectorAll('.form-input')[1];
    const portInput = container.querySelector('input[type="number"]');
    fireEvent.change(domainInput, { target: { value: 'myapp' } });
    fireEvent.change(portInput, { target: { value: '0' } });
    fireEvent.click(screen.getByText('mappings.modals.manage.buttons.add'));
    await waitFor(() => {
      expect(screen.getByText('mappings.modals.manage.form.port.error')).toBeInTheDocument();
    });
  });

  it('shows port error when port is out of range', async () => {
    const { container } = renderAddModal();
    const domainInput = container.querySelectorAll('.form-input')[1];
    const portInput = container.querySelector('input[type="number"]');
    fireEvent.change(domainInput, { target: { value: 'myapp' } });
    fireEvent.change(portInput, { target: { value: '99999' } });
    fireEvent.click(screen.getByText('mappings.modals.manage.buttons.add'));
    await waitFor(() => {
      expect(screen.getByText('mappings.modals.manage.form.port.error')).toBeInTheDocument();
    });
  });

  it('shows duplicate domain error when the domain already exists', async () => {
    const { container } = renderAddModal({
      mappings: [{ id: 'other', domain: 'myapp.local', port: 3000, https: false, enabled: true }],
    });
    const domainInput = container.querySelectorAll('.form-input')[1];
    fireEvent.change(domainInput, { target: { value: 'myapp' } });
    fireEvent.click(screen.getByText('mappings.modals.manage.buttons.add'));
    await waitFor(() => {
      expect(screen.getByText('mappings.modals.manage.form.domain.error.duplicate')).toBeInTheDocument();
    });
  });

  it('does not call onSubmit when validation fails', async () => {
    const onSubmit = vi.fn();
    renderAddModal({ onSubmit });
    fireEvent.click(screen.getByText('mappings.modals.manage.buttons.add'));
    await waitFor(() => {
      expect(screen.getByText('mappings.modals.manage.form.domain.error.invalid')).toBeInTheDocument();
    });
    expect(onSubmit).not.toHaveBeenCalled();
  });
});

describe('MappingModal — successful submit', () => {
  it('calls onSubmit with the correct domain when no subdomain', async () => {
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    const { container } = renderAddModal({ onSubmit });
    const domainInput = container.querySelectorAll('.form-input')[1];
    fireEvent.change(domainInput, { target: { value: 'myapp' } });
    fireEvent.click(screen.getByText('mappings.modals.manage.buttons.add'));
    await waitFor(() => {
      expect(onSubmit).toHaveBeenCalledWith(
        expect.objectContaining({ domain: 'myapp.local', port: 3000 })
      );
    });
  });

  it('calls onSubmit with default host when host is not changed', async () => {
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    const { container } = renderAddModal({ onSubmit });
    const domainInput = container.querySelectorAll('.form-input')[1];
    fireEvent.change(domainInput, { target: { value: 'myapp' } });
    fireEvent.click(screen.getByText('mappings.modals.manage.buttons.add'));
    await waitFor(() => {
      expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ host: '127.0.0.1' }));
    });
  });

  it('calls onSubmit with a custom host when host is changed', async () => {
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    const { container } = renderAddModal({ onSubmit });
    const domainInput = container.querySelectorAll('.form-input')[1];
    const hostInput = container.querySelectorAll('.form-input')[2];
    fireEvent.change(domainInput, { target: { value: 'myapp' } });
    fireEvent.change(hostInput, { target: { value: '10.0.0.5' } });
    fireEvent.click(screen.getByText('mappings.modals.manage.buttons.add'));
    await waitFor(() => {
      expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ host: '10.0.0.5' }));
    });
  });

  it('falls back to 127.0.0.1 when host is cleared', async () => {
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    const { container } = renderAddModal({ onSubmit });
    const domainInput = container.querySelectorAll('.form-input')[1];
    const hostInput = container.querySelectorAll('.form-input')[2];
    fireEvent.change(domainInput, { target: { value: 'myapp' } });
    fireEvent.change(hostInput, { target: { value: '   ' } });
    fireEvent.click(screen.getByText('mappings.modals.manage.buttons.add'));
    await waitFor(() => {
      expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ host: '127.0.0.1' }));
    });
  });

  it('calls onSubmit with subdomain prepended when subdomain is provided', async () => {
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    const { container } = renderAddModal({ onSubmit });
    const subdomainInput = container.querySelectorAll('.form-input')[0];
    const domainInput = container.querySelectorAll('.form-input')[1];
    fireEvent.change(subdomainInput, { target: { value: 'api' } });
    fireEvent.change(domainInput, { target: { value: 'myapp' } });
    fireEvent.click(screen.getByText('mappings.modals.manage.buttons.add'));
    await waitFor(() => {
      expect(onSubmit).toHaveBeenCalledWith(
        expect.objectContaining({ domain: 'api.myapp.local' })
      );
    });
  });

  it('calls onSubmit with a wildcard domain when subdomain is *', async () => {
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    const { container } = renderAddModal({ onSubmit });
    const subdomainInput = container.querySelectorAll('.form-input')[0];
    const domainInput = container.querySelectorAll('.form-input')[1];
    fireEvent.change(subdomainInput, { target: { value: '*' } });
    fireEvent.change(domainInput, { target: { value: 'myapp' } });
    fireEvent.click(screen.getByText('mappings.modals.manage.buttons.add'));
    await waitFor(() => {
      expect(onSubmit).toHaveBeenCalledWith(
        expect.objectContaining({ domain: '*.myapp.local' })
      );
    });
  });

  it('calls onSubmit with the correct port', async () => {
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    const { container } = renderAddModal({ onSubmit });
    const domainInput = container.querySelectorAll('.form-input')[1];
    const portInput = container.querySelector('input[type="number"]');
    fireEvent.change(domainInput, { target: { value: 'myapp' } });
    fireEvent.change(portInput, { target: { value: '8080' } });
    fireEvent.click(screen.getByText('mappings.modals.manage.buttons.add'));
    await waitFor(() => {
      expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ port: 8080 }));
    });
  });

  it('includes mocksEnabled: false in onSubmit by default', async () => {
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    const { container } = renderAddModal({ onSubmit });
    const domainInput = container.querySelectorAll('.form-input')[1];
    fireEvent.change(domainInput, { target: { value: 'myapp' } });
    fireEvent.click(screen.getByText('mappings.modals.manage.buttons.add'));
    await waitFor(() => {
      expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ mocksEnabled: false }));
    });
  });

  it('includes mocksEnabled: true in onSubmit when the checkbox is checked', async () => {
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    const { container } = renderAddModal({ onSubmit });
    const domainInput = container.querySelectorAll('.form-input')[1];
    fireEvent.change(domainInput, { target: { value: 'myapp' } });
    const checkboxes = container.querySelectorAll('.checkbox-row input[type="checkbox"]');
    fireEvent.click(checkboxes[1]);
    fireEvent.click(screen.getByText('mappings.modals.manage.buttons.add'));
    await waitFor(() => {
      expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ mocksEnabled: true }));
    });
  });

  it('includes trimmed pathRewriteFrom/pathRewriteTo in onSubmit', async () => {
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    const { container } = renderAddModal({ onSubmit });
    const domainInput = container.querySelectorAll('.form-input')[1];
    fireEvent.change(domainInput, { target: { value: 'myapp' } });
    const formInputs = container.querySelectorAll('.form-input');
    fireEvent.change(formInputs[4], { target: { value: '  /api/v2  ' } });
    fireEvent.change(formInputs[5], { target: { value: '  /v3  ' } });
    fireEvent.click(screen.getByText('mappings.modals.manage.buttons.add'));
    await waitFor(() => {
      expect(onSubmit).toHaveBeenCalledWith(
        expect.objectContaining({ pathRewriteFrom: '/api/v2', pathRewriteTo: '/v3' })
      );
    });
  });

  it('includes empty pathRewriteFrom/pathRewriteTo in onSubmit by default', async () => {
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    const { container } = renderAddModal({ onSubmit });
    const domainInput = container.querySelectorAll('.form-input')[1];
    fireEvent.change(domainInput, { target: { value: 'myapp' } });
    fireEvent.click(screen.getByText('mappings.modals.manage.buttons.add'));
    await waitFor(() => {
      expect(onSubmit).toHaveBeenCalledWith(
        expect.objectContaining({ pathRewriteFrom: '', pathRewriteTo: '' })
      );
    });
  });

  it('disables the submit button while submitting', async () => {
    let resolve;
    const onSubmit = vi.fn().mockReturnValue(new Promise((r) => { resolve = r; }));
    const { container } = renderAddModal({ onSubmit });
    const domainInput = container.querySelectorAll('.form-input')[1];
    fireEvent.change(domainInput, { target: { value: 'myapp' } });
    fireEvent.click(screen.getByText('mappings.modals.manage.buttons.add'));
    await waitFor(() => {
      expect(screen.getByText('mappings.modals.manage.buttons.add')).toBeDisabled();
    });
    await act(async () => { resolve(); });
  });
});

describe('MappingModal — header overrides', () => {
  it('starts with no header rows', () => {
    const { container } = renderAddModal();
    expect(container.querySelectorAll('.header-row')).toHaveLength(0);
  });

  it('adds a header row when "Add Header" is clicked', () => {
    const { container } = renderAddModal();
    const addButtons = screen.getAllByText('mappings.modals.manage.form.headers.add');
    fireEvent.click(addButtons[0]);
    expect(container.querySelectorAll('.header-row')).toHaveLength(1);
  });

  it('removes a header row when the remove button is clicked', () => {
    const { container } = renderAddModal();
    const addButtons = screen.getAllByText('mappings.modals.manage.form.headers.add');
    fireEvent.click(addButtons[0]);
    fireEvent.click(container.querySelector('.header-row button'));
    expect(container.querySelectorAll('.header-row')).toHaveLength(0);
  });

  it('includes requestHeaders and responseHeaders in onSubmit', async () => {
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    const { container } = renderAddModal({ onSubmit });
    const domainInput = container.querySelectorAll('.form-input')[1];
    fireEvent.change(domainInput, { target: { value: 'myapp' } });

    const addButtons = screen.getAllByText('mappings.modals.manage.form.headers.add');
    fireEvent.click(addButtons[0]); // request header row
    fireEvent.click(addButtons[1]); // response header row

    const headerRows = container.querySelectorAll('.header-row');
    const reqInputs = headerRows[0].querySelectorAll('.form-input');
    fireEvent.change(reqInputs[0], { target: { value: 'X-Custom' } });
    fireEvent.change(reqInputs[1], { target: { value: 'request-value' } });

    const resInputs = headerRows[1].querySelectorAll('.form-input');
    fireEvent.change(resInputs[0], { target: { value: 'X-Resp' } });
    fireEvent.change(resInputs[1], { target: { value: 'response-value' } });

    fireEvent.click(screen.getByText('mappings.modals.manage.buttons.add'));
    await waitFor(() => {
      expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({
        requestHeaders: [{ name: 'X-Custom', value: 'request-value' }],
        responseHeaders: [{ name: 'X-Resp', value: 'response-value' }],
      }));
    });
  });

  it('pre-fills request and response header rows in edit mode', () => {
    const { container } = renderEditModal({
      mapping: {
        ...EXISTING_MAPPING,
        requestHeaders: [{ name: 'X-Req', value: 'req-val' }],
        responseHeaders: [{ name: 'X-Res', value: 'res-val' }],
      },
    });
    const headerRows = container.querySelectorAll('.header-row');
    expect(headerRows).toHaveLength(2);
    expect(headerRows[0].querySelectorAll('.form-input')[0].value).toBe('X-Req');
    expect(headerRows[0].querySelectorAll('.form-input')[1].value).toBe('req-val');
    expect(headerRows[1].querySelectorAll('.form-input')[0].value).toBe('X-Res');
    expect(headerRows[1].querySelectorAll('.form-input')[1].value).toBe('res-val');
  });
});

describe('MappingModal — accessed using hint', () => {
  it('does not show the hint when no domain is entered', () => {
    renderAddModal();
    expect(screen.queryByText(/Accessed using/)).not.toBeInTheDocument();
  });

  it('shows http scheme by default when httpsEnabled is not passed', () => {
    const { container } = renderAddModal();
    const domainInput = container.querySelectorAll('.form-input')[1];
    fireEvent.change(domainInput, { target: { value: 'myapp' } });
    expect(screen.getByText('Accessed using: http://myapp.local')).toBeInTheDocument();
  });

  it('shows https scheme when httpsEnabled is true', () => {
    const { container } = renderAddModal({ httpsEnabled: true });
    const domainInput = container.querySelectorAll('.form-input')[1];
    fireEvent.change(domainInput, { target: { value: 'myapp' } });
    expect(screen.getByText('Accessed using: https://myapp.local')).toBeInTheDocument();
  });

  it('includes the subdomain when one is provided', () => {
    const { container } = renderAddModal({ httpsEnabled: true });
    const subdomainInput = container.querySelectorAll('.form-input')[0];
    const domainInput = container.querySelectorAll('.form-input')[1];
    fireEvent.change(subdomainInput, { target: { value: 'api' } });
    fireEvent.change(domainInput, { target: { value: 'myapp' } });
    expect(screen.getByText('Accessed using: https://api.myapp.local')).toBeInTheDocument();
  });

  it('shows the [SUBDOMAIN] placeholder when subdomain is *', () => {
    const { container } = renderAddModal({ httpsEnabled: true });
    const subdomainInput = container.querySelectorAll('.form-input')[0];
    const domainInput = container.querySelectorAll('.form-input')[1];
    fireEvent.change(subdomainInput, { target: { value: '*' } });
    fireEvent.change(domainInput, { target: { value: 'myapp' } });
    expect(screen.getByText('Accessed using: https://[SUBDOMAIN].myapp.local')).toBeInTheDocument();
  });

  it('shows a separate example hint with a sample subdomain when subdomain is *', () => {
    const { container } = renderAddModal({ httpsEnabled: true });
    const subdomainInput = container.querySelectorAll('.form-input')[0];
    const domainInput = container.querySelectorAll('.form-input')[1];
    fireEvent.change(subdomainInput, { target: { value: '*' } });
    fireEvent.change(domainInput, { target: { value: 'myapp' } });
    expect(screen.getByText('For example: https://admin.myapp.local')).toBeInTheDocument();
  });

  it('does not show the example hint for a named subdomain', () => {
    const { container } = renderAddModal({ httpsEnabled: true });
    const subdomainInput = container.querySelectorAll('.form-input')[0];
    const domainInput = container.querySelectorAll('.form-input')[1];
    fireEvent.change(subdomainInput, { target: { value: 'api' } });
    fireEvent.change(domainInput, { target: { value: 'myapp' } });
    expect(screen.queryByText(/For example/)).not.toBeInTheDocument();
  });

  it('reflects the selected suffix', () => {
    const { container } = renderAddModal({ httpsEnabled: true });
    const domainInput = container.querySelectorAll('.form-input')[1];
    fireEvent.change(domainInput, { target: { value: 'myapp' } });
    const suffixSelect = container.querySelector('.domain-suffix-select');
    fireEvent.change(suffixSelect, { target: { value: '.test' } });
    expect(screen.getByText('Accessed using: https://myapp.test')).toBeInTheDocument();
  });

  it('pre-fills the hint in edit mode based on the existing mapping', () => {
    renderEditModal({ httpsEnabled: true });
    expect(screen.getByText('Accessed using: https://api.myapp.local')).toBeInTheDocument();
  });
});

describe('MappingModal — accessibility', () => {
  it('gives every form control an accessible name', () => {
    const { container } = renderAddModal();
    for (const control of container.querySelectorAll('input, select, textarea')) {
      expect(control).toHaveAccessibleName();
    }
  });

  it('labels the parts of the domain and the path rewrite inside named groups', () => {
    renderAddModal();
    expect(screen.getByRole('group', { name: /mappings\.modals\.manage\.form\.domain\.label/ })).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'mappings.modals.manage.form.subdomain.label' })).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'mappings.modals.manage.form.domainName.label' })).toHaveAccessibleDescription(
      'mappings.modals.manage.form.domain.hint'
    );
    expect(screen.getByRole('combobox', { name: 'mappings.modals.manage.form.suffix.label' })).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'mappings.modals.manage.form.pathRewrite.fromLabel' })).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'mappings.modals.manage.form.pathRewrite.toLabel' })).toBeInTheDocument();
  });

  it('ties the port field to its label and hint', () => {
    renderAddModal();
    expect(screen.getByRole('spinbutton', { name: /mappings\.modals\.manage\.form\.port\.label/ }))
      .toHaveAccessibleDescription('mappings.modals.manage.form.port.hint');
  });

  // Dialog role and naming are covered in Modal.test.jsx (Modal is mocked here).
  it('has a translated close button', () => {
    renderAddModal();
    expect(screen.getByRole('button', { name: 'common.close' })).toBeInTheDocument();
  });
});
