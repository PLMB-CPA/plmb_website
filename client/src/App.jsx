import { Routes, Route } from 'react-router-dom';
import PublicLayout from './components/layout/PublicLayout';
import AdminLayout from './components/layout/AdminLayout';

import Home from './components/public/Home';
import Services from './components/public/Services';
import About from './components/public/About';
import NewsletterList from './components/public/NewsletterList';
import NewsletterDetail from './components/public/NewsletterDetail';
import Contact from './components/public/Contact';

import AdminNewsletterList from './components/admin/AdminNewsletterList';
import PostNewsletter from './components/admin/PostNewsletter';
import InquiryManagement from './components/admin/InquiryManagement';
import InquiryDetail from './components/admin/InquiryDetail';
import AdminManagement from './components/admin/AdminManagement';
import Login from './components/admin/Login';
import ForgotPassword from './components/admin/ForgotPassword';
import ResetPassword from './components/admin/ResetPassword';
import AdminCreation from './components/admin/AdminCreation';
import AdminSettings from './components/admin/AdminSettings';
import MainAdminOnly from './components/admin/MainAdminOnly';
import AdminHome from './components/admin/AdminHome';
import AdminDashboard from './components/admin/AdminDashboard';
import ClientCreation from './components/admin/ClientCreation';
import ClientManagement from './components/admin/ClientManagement';
import EditClient from './components/admin/EditClient';
import ClientLogin from './components/client/ClientLogin';
import ClientForgotPassword from './components/client/ClientForgotPassword';
import ClientResetPassword from './components/client/ClientResetPassword';
import ClientChangePassword from './components/client/ClientChangePassword.jsx';
import ClientDashboard from './components/client/ClientDashboard';
import SubscriberManagement from './components/admin/SubscriberManagement';
import TaxRemittanceStatusTracker from './components/admin/TaxRemittanceStatusTracker.jsx';
import ClientRemittanceTracker from './components/client/ClientRemittanceTracker';
import ClientInquiryTracker from './components/client/ClientInquiryTracker.jsx';

import NotFound from './components/public/NotFound';

function App() {
  return (
    <Routes>
      <Route element={<PublicLayout />}>
        <Route path="/" element={<Home />} />
        <Route path="/services" element={<Services />} />
        <Route path="/about" element={<About />} />
        <Route path="/newsletter" element={<NewsletterList />} />
        <Route path="/newsletter/:id" element={<NewsletterDetail />} />
        <Route path="/contact" element={<Contact />} />
        <Route path="*" element={<NotFound />} />
      </Route>

      <Route path="/admin" element={<AdminLayout />}>
        <Route index element={<AdminHome />} />
        <Route path="dashboard" element={<AdminDashboard />} />
        <Route path="newsletters" element={<AdminNewsletterList />} />
        <Route path="newsletters/new" element={<PostNewsletter />} />
        <Route path="newsletters/:id/edit" element={<PostNewsletter />} />
        <Route path="inquiries" element={<InquiryManagement />} />
        <Route path="inquiries/:id" element={<InquiryDetail />} />
        <Route path="subscribers" element={<SubscriberManagement />} />
        <Route path="remittances" element={<TaxRemittanceStatusTracker />} />
        <Route element={<MainAdminOnly />}>
          <Route path="manage" element={<AdminManagement />} />
          <Route path="manage/create" element={<AdminCreation />} />
        </Route>
        <Route path="settings" element={<AdminSettings />} />
        <Route path="clients" element={<ClientManagement />} />
        <Route path="clients/new" element={<ClientCreation />} />
        <Route path="clients/:id/edit" element={<EditClient />} />
      </Route>

      <Route path="/admin/login" element={<Login />} />
      <Route path="/admin/forgot-password" element={<ForgotPassword />} />
      <Route path="/admin/reset-password" element={<ResetPassword />} />
      
      <Route path="/client/login" element={<ClientLogin />} />
      <Route path="/client/forgot-password" element={<ClientForgotPassword />} />
      <Route path="/client/reset-password" element={<ClientResetPassword />} />
      <Route path="/client/change-password" element={<ClientChangePassword />} />

      <Route path="/client" element={<ClientDashboard />} />
      <Route path="/client/remittances" element={<ClientRemittanceTracker />} />
      <Route path="/client/inquiries" element={<ClientInquiryTracker />} />
    </Routes>
  );
}

export default App;

