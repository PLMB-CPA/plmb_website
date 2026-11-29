import { render, screen, within, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Routes, Route, Outlet } from 'react-router-dom';
import { vi, describe, it, expect, beforeEach } from 'vitest';
import AdminDashboard from './AdminDashboard.jsx';

const mockNavigate = vi.fn();
vi.mock('react-router-dom', async () => {
  const actual = await vi.importActual('react-router-dom');
  return { ...actual, useNavigate: () => mockNavigate };
});

const respond = (data, ok = true) => Promise.resolve({ ok, json: async () => data });

const EMPTY_STATS = {
  totalAdmins: 1, publishedNewsletters: 0, pendingNewsletters: 0, pendingInquiries: 0,
  inquiries: { byStatus: { new: 0, in_progress: 0, answered: 0 }, overdue: 0, avgResponseMinutes: null },
  remittances: { byStatus: { Pending: 0, Processing: 0, Remitted: 0, Completed: 0 }, overdue: 0 },
};
const BUSY_STATS = {
  totalAdmins: 2, publishedNewsletters: 3, pendingNewsletters: 1, pendingInquiries: 5,
  inquiries: { byStatus: { new: 3, in_progress: 2, answered: 7 }, overdue: 2, avgResponseMinutes: 120 },
  remittances: { byStatus: { Pending: 4, Processing: 3, Remitted: 2, Completed: 6 }, overdue: 1 },
};

function mockApi({ stats = EMPTY_STATS, statsOk = true, statsThrows = false, inquiries = [], remittances = [] } = {}) {
  global.fetch = vi.fn((url) => {
    if (url === '/api/admin/stats') {
      if (statsThrows) return Promise.reject(new TypeError('Failed to fetch'));
      return statsOk ? respond(stats) : respond({ error: 'Internal server error' }, false);
    }
    if (url === '/api/inquiries') return respond({ inquiries });
    if (url === '/api/admin/remittances') return respond(remittances);
    return respond({});
  });
}

function renderDashboard() {
  const Shell = () => <Outlet context={{ admin: { username: 'plmbadmin', name: 'Test Admin', isMain: true } }} />;
  return render(
    <MemoryRouter>
      <Routes><Route element={<Shell />}><Route index element={<AdminDashboard />} /></Route></Routes>
    </MemoryRouter>
  );
}

function kpiValue(sectionLabel, cardLabel) {
  const section = screen.getByText(sectionLabel);
  const grid = section.nextElementSibling;
  const card = within(grid).getByText(cardLabel).closest('.dash-kpi-card');
  return card.querySelector('p').textContent;
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('F06 AC1 · dashboard shows what the API provides today', () => {
  // SITUATION: items exist in every status.
  // CHECKS: counts, overdue and average response time are rendered in the right cards.
  it('renders inquiry and remittance analytics', async () => {
    mockApi({ stats: BUSY_STATS });
    renderDashboard();
    await screen.findByRole('heading', { name: /happening today/i });
    await waitFor(() => expect(kpiValue('Inquiries', 'New')).toBe('3'));

    expect(kpiValue('Inquiries', 'In Progress')).toBe('2');
    expect(kpiValue('Inquiries', 'Answered')).toBe('7');
    expect(kpiValue('Inquiries', 'Overdue')).toBe('2');
    expect(kpiValue('Inquiries', 'Avg Response Time')).toBe('120 min');
    expect(kpiValue('Remittances', 'Pending')).toBe('4');
    expect(kpiValue('Remittances', 'Processing')).toBe('3');
    expect(kpiValue('Remittances', 'Remitted')).toBe('2');
    expect(kpiValue('Remittances', 'Completed')).toBe('6');
    expect(kpiValue('Remittances', 'Overdue')).toBe('1');
  });

  // SITUATION: overdue items exist.
  // CHECKS: the "Needs Attention" panels list them so the admin can follow up.
  it('lists overdue inquiries and overdue pending remittances', async () => {
    mockApi({
      stats: BUSY_STATS,
      inquiries: [{ _id: 'i1', ticketNumber: 'T-0001', businessName: 'Acme Corp', subject: 'Late filing', date: '2025-01-01T00:00:00Z', isOverdue: true, isAnswered: false, isArchived: false }],
      remittances: [{ _id: 'r1', status: 'Pending', taxType: 'VAT', dueDate: '2020-01-01T00:00:00Z', client: { firstName: 'Ana', lastName: 'Reyes' } }],
    });
    renderDashboard();
    expect(await screen.findByText('T-0001')).toBeInTheDocument();
    expect(screen.getByText('Acme Corp')).toBeInTheDocument();
    expect(screen.getByText('Ana Reyes')).toBeInTheDocument();
    expect(screen.getByText('VAT')).toBeInTheDocument();
    expect(screen.queryByText('No overdue inquiries.')).not.toBeInTheDocument();
    expect(screen.queryByText('No overdue remittances.')).not.toBeInTheDocument();
  });

  // SITUATION: admin clicks an overdue row.
  // CHECKS: goes to the matching detail/tracker page.
  it('navigates when an overdue row is clicked', async () => {
    mockApi({
      stats: BUSY_STATS,
      inquiries: [{ _id: 'i1', ticketNumber: 'T-0001', businessName: 'Acme Corp', subject: 'S', date: '2025-01-01T00:00:00Z', isOverdue: true }],
      remittances: [{ _id: 'r1', status: 'Pending', taxType: 'VAT', dueDate: '2020-01-01T00:00:00Z', client: { firstName: 'Ana', lastName: 'Reyes' } }],
    });
    renderDashboard();
    const user = userEvent.setup();
    await user.click((await screen.findByText('Acme Corp')).closest('.dash-attention-row'));
    expect(mockNavigate).toHaveBeenCalledWith('/admin/inquiries/i1');
    await user.click(screen.getByText('Ana Reyes').closest('.dash-attention-row'));
    expect(mockNavigate).toHaveBeenCalledWith('/admin/remittances');
  });

  // SITUATION: the data has no processing time yet.
  // CHECKS (KNOWN GAP — AC1): per-item "time spent in each stage" is not displayed anywhere.
  // it.fails = passes while the gap exists, goes red once a stage-time UI is added.
  it.fails('KNOWN GAP: shows time spent in each stage for items', async () => {
    mockApi({
      stats: BUSY_STATS,
            remittances: [{ _id: 'r1', status: 'Pending', taxType: 'VAT', dueDate: '2020-01-01T00:00:00Z', client: { firstName: 'Ana', lastName: 'Reyes' } }],
    });
    renderDashboard();
    await screen.findByText('Ana Reyes');
    expect(screen.getByText(/time (spent )?in (each )?stage|stage (time|duration)/i)).toBeInTheDocument();
  });
});

describe('F06 AC1 · overdue numbers must agree', () => {
  // SITUATION: a Processing remittance is past its due date.
  // The API counts it as overdue (stats.remittances.overdue = anything not Completed/Remitted),
  // but the "Overdue Remittances" panel only lists Pending ones, so the KPI says 1 and the panel says none.
  // it.fails = passes while the bug exists; goes red once the panel and the KPI agree.
  it.fails('BUG: past-due Processing remittances appear in the Overdue Remittances panel', async () => {
    mockApi({
      stats: { ...BUSY_STATS, remittances: { ...BUSY_STATS.remittances, overdue: 1 } },
      remittances: [{ _id: 'r2', status: 'Processing', taxType: 'Income Tax', dueDate: '2020-01-01T00:00:00Z', client: { firstName: 'Ben', lastName: 'Cruz' } }],
    });
    renderDashboard();
    await waitFor(() => expect(kpiValue('Remittances', 'Overdue')).toBe('1'));
    expect(await screen.findByText('Ben Cruz')).toBeInTheDocument();
  });
});

describe('F06 AC2 · no data', () => {
  // SITUATION: nothing to report.
  // CHECKS: zeros, "N/A" average and the two "No overdue ..." lines — no crash, no NaN/undefined.
  it('shows zeros, N/A and empty-panel messages', async () => {
    mockApi({ stats: EMPTY_STATS });
    renderDashboard();
    await waitFor(() => expect(kpiValue('Inquiries', 'New')).toBe('0'));
    expect(kpiValue('Inquiries', 'Avg Response Time')).toBe('N/A');
    expect(screen.getByText('No overdue inquiries.')).toBeInTheDocument();
    expect(screen.getByText('No overdue remittances.')).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/NaN|undefined|null/);
  });

  // SITUATION: nothing to report.
  // CHECKS (LIKELY AC2 DEVIATION): AC2 asks for "a clear no data message". Today the page shows zeros and
  // "No overdue ..." lines, which are not an explicit no-data message for the analytics as a whole.
  // it.fails = passes while no such message exists; goes red once it is added.
  it.fails('KNOWN GAP: shows an explicit "no data" message when nothing matches', async () => {
    mockApi({ stats: EMPTY_STATS });
    renderDashboard();
    await waitFor(() => expect(kpiValue('Inquiries', 'New')).toBe('0'));
    expect(screen.getByText(/no data/i)).toBeInTheDocument();
  });
});

describe('F06 · error handling (non-functional)', () => {
  // SITUATION: stats endpoint returns a 500.
  // CHECKS: friendly line, placeholders in cards, and no raw server text.
  it('shows a friendly message when stats fail to load', async () => {
    mockApi({ statsOk: false });
    renderDashboard();
    expect(await screen.findByText('Could not load stats.')).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/Internal server error|TypeError|stack/i);
    expect(kpiValue('Inquiries', 'New')).toBe('\u2014');
  });

  // SITUATION: network down.
  it('shows the same friendly message when the network request fails', async () => {
    mockApi({ statsThrows: true });
    renderDashboard();
    expect(await screen.findByText('Could not load stats.')).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/Failed to fetch|TypeError/);
  });

  // SITUATION: the 401 for a logged-out user lands in the stats call.
  // CHECKS: dashboard does not render analytics numbers from an error body.
  it('does not render analytics when the API denies access', async () => {
    global.fetch = vi.fn(() => respond({ error: 'Unauthorized.' }, false));
    renderDashboard();
    expect(await screen.findByText('Could not load stats.')).toBeInTheDocument();
    expect(kpiValue('Inquiries', 'Answered')).toBe('\u2014');
    expect(kpiValue('Remittances', 'Completed')).toBe('\u2014');
  });
});
