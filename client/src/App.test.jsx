import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import App from './App';

// Every page and layout is stubbed, so this file only checks routing.
vi.mock('./components/layout/PublicLayout', async () => {
    const { Outlet } = await import('react-router-dom');
    return { default: () => <div data-testid="PublicLayout"><Outlet /></div> };
});
vi.mock('./components/layout/AdminLayout', async () => {
    const { Outlet } = await import('react-router-dom');
    return { default: () => <div data-testid="AdminLayout"><Outlet /></div> };
});
vi.mock('./components/public/Home', () => ({ default: () => <p>page:Home</p> }));
vi.mock('./components/public/Services', () => ({ default: () => <p>page:Services</p> }));
vi.mock('./components/public/About', () => ({ default: () => <p>page:About</p> }));
vi.mock('./components/public/NewsletterList', () => ({ default: () => <p>page:NewsletterList</p> }));
vi.mock('./components/public/NewsletterDetail', () => ({ default: () => <p>page:NewsletterDetail</p> }));
vi.mock('./components/public/Contact', () => ({ default: () => <p>page:Contact</p> }));
vi.mock('./components/public/NotFound', () => ({ default: () => <p>page:NotFound</p> }));
vi.mock('./components/admin/AdminNewsletterList', () => ({ default: () => <p>page:AdminNewsletterList</p> }));
vi.mock('./components/admin/PostNewsletter', () => ({ default: () => <p>page:PostNewsletter</p> }));
vi.mock('./components/admin/InquiryManagement', () => ({ default: () => <p>page:InquiryManagement</p> }));
vi.mock('./components/admin/InquiryDetail', () => ({ default: () => <p>page:InquiryDetail</p> }));
vi.mock('./components/admin/AdminManagement', () => ({ default: () => <p>page:AdminManagement</p> }));
vi.mock('./components/admin/Login', () => ({ default: () => <p>page:Login</p> }));
vi.mock('./components/admin/AdminCreation', () => ({ default: () => <p>page:AdminCreation</p> }));
vi.mock('./components/admin/AdminSettings', () => ({ default: () => <p>page:AdminSettings</p> }));
vi.mock('./components/admin/MainAdminOnly', async () => {
    const { Outlet } = await import('react-router-dom');
    return { default: () => <div data-testid="MainAdminOnly"><Outlet /></div> };
});
vi.mock('./components/admin/AdminHome', () => ({ default: () => <p>page:AdminHome</p> }));
vi.mock('./components/admin/ClientCreation', () => ({ default: () => <p>page:ClientCreation</p> }));
vi.mock('./components/admin/ClientManagement', () => ({ default: () => <p>page:ClientManagement</p> }));
vi.mock('./components/admin/SubscriberManagement', () => ({ default: () => <p>page:SubscriberManagement</p> }));
vi.mock('./components/admin/TaxRemittanceStatusTracker.jsx', () => ({ default: () => <p>page:TaxRemittanceStatusTracker</p> }));
vi.mock('./components/client/ClientLogin', () => ({ default: () => <p>page:ClientLogin</p> }));
vi.mock('./components/client/ClientForgotPassword', () => ({ default: () => <p>page:ClientForgotPassword</p> }));
vi.mock('./components/client/ClientResetPassword', () => ({ default: () => <p>page:ClientResetPassword</p> }));
vi.mock('./components/client/ClientChangePassword.jsx', () => ({ default: () => <p>page:ClientChangePassword</p> }));
vi.mock('./components/client/ClientDashboard', () => ({ default: () => <p>page:ClientDashboard</p> }));
vi.mock('./components/client/ClientRemittanceTracker', () => ({ default: () => <p>page:ClientRemittanceTracker</p> }));
vi.mock('./components/client/ClientInquiryTracker.jsx', () => ({ default: () => <p>page:ClientInquiryTracker</p> }));

afterEach(cleanup);
const open = (path) => render(<MemoryRouter initialEntries={[path]}><App /></MemoryRouter>);

describe('App routing', () => {
    it.each([
        ['/', 'Home'],
        ['/services', 'Services'],
        ['/about', 'About'],
        ['/newsletter', 'NewsletterList'],
        ['/newsletter/1', 'NewsletterDetail'],
        ['/contact', 'Contact'],
        ['/nope', 'NotFound'],
        ['/admin', 'AdminHome'],
        ['/admin/newsletters', 'AdminNewsletterList'],
        ['/admin/newsletters/new', 'PostNewsletter'],
        ['/admin/newsletters/1/edit', 'PostNewsletter'],
        ['/admin/inquiries', 'InquiryManagement'],
        ['/admin/inquiries/1', 'InquiryDetail'],
        ['/admin/subscribers', 'SubscriberManagement'],
        ['/admin/remittances', 'TaxRemittanceStatusTracker'],
        ['/admin/manage', 'AdminManagement'],
        ['/admin/manage/create', 'AdminCreation'],
        ['/admin/settings', 'AdminSettings'],
        ['/admin/clients', 'ClientManagement'],
        ['/admin/clients/new', 'ClientCreation'],
        ['/admin/login', 'Login'],
        ['/client/login', 'ClientLogin'],
        ['/client/forgot-password', 'ClientForgotPassword'],
        ['/client/reset-password', 'ClientResetPassword'],
        ['/client/change-password', 'ClientChangePassword'],
        ['/client', 'ClientDashboard'],
        ['/client/remittances', 'ClientRemittanceTracker'],
        ['/client/inquiries', 'ClientInquiryTracker'],
        ['/client/nope', 'NotFound'],
        ['/admin/nope', 'NotFound'],
    ])('%s renders %s', (path, page) => {
        open(path);
        expect(screen.getByText(`page:${page}`)).toBeTruthy();
    });

    it.each(['/admin/manage', '/admin/manage/create'])('%s is wrapped in MainAdminOnly', (path) => {
        open(path);
        expect(screen.getByTestId('MainAdminOnly')).toBeTruthy();
    });

    it.each(['/admin/login', '/client', '/client/login'])('%s uses no shared layout', (path) => {
        open(path);
        expect(screen.queryByTestId('AdminLayout')).toBeNull();
        expect(screen.queryByTestId('PublicLayout')).toBeNull();
    });
});
