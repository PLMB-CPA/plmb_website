import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { vi, describe, it, expect, beforeEach } from 'vitest';
import EditClient from './EditClient';

vi.mock('./AdminHeader', () => ({ default: () => <div>header</div> }));

const respond = (data, ok = true) => Promise.resolve({ ok, json: async () => data });

const CLIENT = {
  _id: 'abc123', email: 'juan@business.com', firstName: 'Juan', lastName: 'Dela Cruz',
  phoneNumber: '09171234567', businessName: 'Dela Cruz Trading Co.', address: 'Unit 4B, 123 Rizal Ave.',
  city: 'Manila', tin: '123-456-789', birthday: '1990-05-17T12:00:00.000Z',
};

// fake api: GET list, PUT update
function api({ list = respond([CLIENT]), put = () => respond({ message: 'Client updated.', client: CLIENT }) } = {}) {
  fetch.mockImplementation((url, opts = {}) =>
    url === '/api/admin/clients' ? list : put(url, opts));
}
function renderPage(id = 'abc123') {
  return render(
    <MemoryRouter initialEntries={[`/admin/clients/${id}/edit`]}>
      <Routes>
        <Route path="/admin/clients/:id/edit" element={<EditClient />} />
        <Route path="/admin/clients" element={<p>CLIENT LIST</p>} />
      </Routes>
    </MemoryRouter>,
  );
}
const field = {
  firstName: () => screen.getByLabelText(/first name/i),
  businessName: () => screen.getByLabelText(/business name/i),
  city: () => screen.getByLabelText(/city/i),
  tin: () => screen.getByLabelText(/^tin/i),
  birthday: () => screen.getByLabelText(/birthday/i),
  email: () => screen.getByLabelText(/^email/i),
};
const save = () => screen.getByRole('button', { name: /save changes|saving/i });
const puts = () => fetch.mock.calls.filter(([, o]) => o?.method === 'PUT');

beforeEach(() => {
  vi.clearAllMocks();
  global.fetch = vi.fn();
});

describe('admin Edit Client form', () => {
  // SITUATION: admin opens a client's edit page.
  // CHECKS: every field is prefilled, the birthday as YYYY-MM-DD, and the email can't be edited.
  it('prefills the form with the client\'s details', async () => {
    api();
    renderPage();
    expect(await screen.findByDisplayValue('Juan')).toBeInTheDocument();
    expect(field.businessName()).toHaveValue('Dela Cruz Trading Co.');
    expect(field.tin()).toHaveValue('123-456-789');
    expect(field.birthday()).toHaveValue('1990-05-17');
    expect(field.email()).toBeDisabled();
  });

  // SITUATION: the id in the URL matches nobody, or the list fails to load.
  it('shows "Client not found." for an unknown id', async () => {
    api();
    renderPage('nope');
    expect(await screen.findByText('Client not found.')).toBeInTheDocument();
  });

  it('shows the load error when the list call fails', async () => {
    api({ list: respond({ error: 'Failed to load clients.' }, false) });
    renderPage();
    expect(await screen.findByText('Failed to load clients.')).toBeInTheDocument();
  });

  // SITUATION: admin changes the business name and TIN, then saves.
  // CHECKS: PUT /api/admin/clients/:id with only the editable fields (no email, no password).
  it('sends the edited fields to PUT /api/admin/clients/:id', async () => {
    api();
    renderPage();
    const user = userEvent.setup();
    await screen.findByDisplayValue('Juan');
    await user.clear(field.businessName());
    await user.type(field.businessName(), 'New Name Inc.');
    await user.click(save());

    const [url, opts] = puts()[0];
    expect(url).toBe('/api/admin/clients/abc123');
    const body = JSON.parse(opts.body);
    expect(body.businessName).toBe('New Name Inc.');
    expect(body.tin).toBe('123-456-789');
    expect(body).not.toHaveProperty('email');
    expect(body).not.toHaveProperty('password');
  });

  it('shows a success message after saving', async () => {
    api();
    renderPage();
    const user = userEvent.setup();
    await screen.findByDisplayValue('Juan');
    await user.click(save());
    expect(await screen.findByText('Client updated.')).toBeInTheDocument();
  });

  // SITUATION: a required field is only spaces.
  // CHECKS: blocked on the page, nothing is sent.
  it('blocks whitespace-only required fields without calling the api', async () => {
    api();
    renderPage();
    const user = userEvent.setup();
    await screen.findByDisplayValue('Juan');
    await user.clear(field.city());
    await user.type(field.city(), '   ');
    await user.click(save());

    expect(screen.getByText('Please fill in all required fields.')).toBeInTheDocument();
    expect(puts()).toHaveLength(0);
  });

  // SITUATION: the server refuses (bad TIN). CHECKS: its message shows and the admin's typing is kept.
  it('shows the server error and keeps what was typed', async () => {
    api({ put: () => respond({ error: 'Invalid TIN format.' }, false) });
    renderPage();
    const user = userEvent.setup();
    await screen.findByDisplayValue('Juan');
    await user.clear(field.tin());
    await user.type(field.tin(), 'abc');
    await user.click(save());

    expect(await screen.findByText('Invalid TIN format.')).toBeInTheDocument();
    expect(field.tin()).toHaveValue('abc');
  });

  it('shows a network error when the server is unreachable', async () => {
    api({ put: () => Promise.reject(new Error('offline')) });
    renderPage();
    await screen.findByDisplayValue('Juan');
    await userEvent.setup().click(save());
    expect(await screen.findByText('Network error. Try again.')).toBeInTheDocument();
  });

  it('disables the button while saving', async () => {
    api({ put: () => new Promise(() => {}) });
    renderPage();
    await screen.findByDisplayValue('Juan');
    await userEvent.setup().click(save());
    expect(screen.getByRole('button', { name: 'Saving...' })).toBeDisabled();
  });
});