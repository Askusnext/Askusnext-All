import React from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { Provider } from 'react-redux';
import UploadProgress from './components/UploadProgress';
import { ConfigProvider, type ThemeConfig } from 'antd';
import { store } from './store';
import AppLayout from './components/AppLayout';
import { useTableCards } from './hooks/useTableCards';
import LoginPage from './views/LoginPage';
import LandingPage from './views/LandingPage';
import AboutPage from './views/AboutPage';
import ContactPage from './views/ContactPage';
import CareersPage from './views/CareersPage';
import EnquiryPage from './views/EnquiryPage';
import ProductsPage from './views/ProductsPage';
import O2TaxiPage from './views/O2TaxiPage';
import AlphaaInsurancePage from './views/AlphaaInsurancePage';
import AlphaaLoansPage from './views/AlphaaLoansPage';
import AIAgentsPage from './views/AIAgentsPage';
import HelpCenterPage from './views/HelpCenterPage';
import HelpArticlePage from './views/HelpArticlePage';
import CustomerLoginPage from './views/CustomerLoginPage';
import CustomerTicketsPage from './views/CustomerTicketsPage';
import CustomerTicketFormPage from './views/CustomerTicketFormPage';
import CustomerTicketDetailPage from './views/CustomerTicketDetailPage';
import DashboardPage from './views/DashboardPage';
import CollectionsPage from './views/CollectionsPage';
import CompanyPerformancePage from './views/CompanyPerformancePage';
import StaffPerformancePage from './views/StaffPerformancePage';
import EarningSlabPage from './views/EarningSlabPage';
import ReferralCommissionsPage from './views/ReferralCommissionsPage';
import BoardPage from './views/BoardPage';
import TicketsPage from './views/TicketsPage';
import TicketDetailPage from './views/TicketDetailPage';
import TicketFormPage from './views/TicketFormPage';
import DraftsPage from './views/DraftsPage';
import AnalyticsPage from './views/AnalyticsPage';
import LeadsPage from './views/LeadsPage';
import PendingWorkPage from './views/PendingWorkPage';
import RenewalsPage from './views/RenewalsPage';
import UnifiedCalendarPage from './views/UnifiedCalendarPage';
import TimesheetPage from './views/TimesheetPage';
import TrackedHoursPage from './views/TrackedHoursPage';
import AttendancePage from './views/AttendancePage';
import UserManagementPage from './views/UserManagementPage';
import CommissionSlabPage from './views/CommissionSlabPage';
import GridDetailsPage from './views/GridDetailsPage';
import OpenGridPage from './views/OpenGridPage';
import PresencePage from './views/PresencePage';
import LoansPage from './views/LoansPage';
import InsuranceRequestsPage from './views/InsuranceRequestsPage';
import ActivityPage from './views/ActivityPage';
import DocumentsPage from './views/DocumentsPage';
import ChatPage from './views/ChatPage';
import DocumentViewerPage from './views/DocumentViewerPage';
import CompanyContactsPage from './views/CompanyContactsPage';
import PettyCashPage from './views/PettyCashPage';
import PlansPage from './views/PlansPage';
import RefundPolicyPage from './views/RefundPolicyPage';
import TermsPage from './views/TermsPage';
import PrivacyPage from './views/PrivacyPage';
import ProductOrdersPage from './views/ProductOrdersPage';
import PublicQuotationPage from './views/PublicQuotationPage';
import { erpRoutes } from './erp/routes';
import type { Permission } from './types';
import { canUseDocuments, hasPermission, homePath, isAdminRole, isSuperAdminRole } from './access';
import './styles/mobile.css';

function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const token = localStorage.getItem('tms_token');
  return token ? <>{children}</> : <Navigate to="/home" replace />;
}

function storedUser() {
  const userRaw = localStorage.getItem('tms_user');
  return userRaw ? JSON.parse(userRaw) : null;
}

// Admin-only routes use adminOnly; everything else is gated by the permission an Admin granted.
function RoleRoute({ permission, adminOnly, staffOnly, superAdminOnly, partnerOrAdmin, children }: { permission?: Permission; adminOnly?: boolean; staffOnly?: boolean; superAdminOnly?: boolean; partnerOrAdmin?: boolean; children: React.ReactNode }) {
  const user = storedUser();
  const allowed = partnerOrAdmin && !isAdminRole(user?.role) && user?.role !== 'Agent' ? false : superAdminOnly ? isSuperAdminRole(user?.role) : staffOnly ? canUseDocuments(user?.role) : adminOnly ? isAdminRole(user?.role) : hasPermission(user, permission);
  if (!allowed) {
    const home = homePath(user);
    return home ? <Navigate to={home} replace /> : <NoAccess />;
  }
  return <>{children}</>;
}

function NoAccess() {
  return (
    <div style={{ padding: 48, textAlign: 'center' }}>
      <h2>No access yet</h2>
      <p>Your account has no permissions assigned. Please ask an Admin to grant you access.</p>
    </div>
  );
}

function RoleHome() {
  const home = homePath(storedUser());
  return home ? <Navigate to={home} replace /> : <NoAccess />;
}

function HomeGate() {
  const token = localStorage.getItem('tms_token');
  return token ? <RoleHome /> : <Navigate to="/home" replace />;
}

function CustomerProtectedRoute({ children }: { children: React.ReactNode }) {
  const token = localStorage.getItem('askus_customer_token');
  return token ? <>{children}</> : <Navigate to="/customer/login" replace />;
}

const solutionsTheme: ThemeConfig = {
          token: {
            colorPrimary: '#0066ff',
            colorLink: '#0052cc',
            colorText: '#0b0f19',
            colorTextSecondary: '#111827',
            colorTextDescription: '#111827',
            colorTextPlaceholder: '#475569',
            colorTextDisabled: '#475569',
            colorTextHeading: '#000000',
            fontWeightStrong: 700,
            colorBgLayout: '#ffffff',
            colorBorder: '#dbe5f4',
            colorBorderSecondary: '#dbe5f4',
            borderRadius: 12,
            controlHeight: 40,
            fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', 'Noto Sans Tamil', Arial, sans-serif",
            fontSize: 15,
          },
          components: {
            Button: {
              colorPrimary: '#0066ff',
              colorPrimaryHover: '#0052cc',
              colorPrimaryActive: '#0043a8',
              primaryColor: '#ffffff',
              defaultBg: '#0066ff',
              defaultColor: '#ffffff',
              defaultBorderColor: '#0066ff',
              defaultHoverBg: '#0052cc',
              defaultHoverColor: '#ffffff',
              defaultHoverBorderColor: '#0052cc',
              defaultActiveBg: '#0043a8',
              defaultActiveColor: '#ffffff',
              defaultActiveBorderColor: '#0043a8',
              colorLink: '#ffffff',
              colorLinkHover: '#ffffff',
              colorLinkActive: '#ffffff',
              colorText: '#ffffff',
              textHoverBg: '#0052cc',
              fontWeight: 500,
              primaryShadow: 'none',
            },
            Table: { headerBg: '#ffffff', rowHoverBg: '#eff6ff' },
            Tabs: { itemSelectedColor: '#1e40af', inkBarColor: '#1e40af' },
          },
};

ConfigProvider.config({
  holderRender: (children) => <ConfigProvider theme={solutionsTheme}>{children}</ConfigProvider>,
});

export default function App() {
  useTableCards();
  return (
    <Provider store={store}>
      <ConfigProvider theme={solutionsTheme}>
        <UploadProgress />
        <BrowserRouter>
          <Routes>
            <Route path="/q/:token" element={<PublicQuotationPage />} />
            <Route path="/login"           element={<LoginPage />} />
            <Route path="/register"        element={<Navigate to="/login" replace />} />
            <Route path="/forgot-password" element={<Navigate to="/login" replace />} />

            <Route path="/home"                          element={<LandingPage />} />
            <Route path="/about"                         element={<AboutPage />} />
            <Route path="/contact"                       element={<ContactPage />} />
            <Route path="/careers"                       element={<CareersPage />} />
            <Route path="/enquiry"                       element={<EnquiryPage />} />
            <Route path="/plans" element={<PlansPage />} />
            <Route path="/refund-policy" element={<RefundPolicyPage />} />
            <Route path="/terms" element={<TermsPage />} />
            <Route path="/privacy" element={<PrivacyPage />} />
            <Route path="/products"                      element={<ProductsPage />} />
            <Route path="/products/ai-agents"             element={<AIAgentsPage />} />
            <Route path="/products/o2-taxi"               element={<O2TaxiPage />} />
            <Route path="/products/alphaa-insurance"       element={<AlphaaInsurancePage />} />
            <Route path="/products/alphaa-loans"           element={<AlphaaLoansPage />} />

            <Route path="/help"       element={<HelpCenterPage />} />
            <Route path="/help/:slug" element={<HelpArticlePage />} />

            <Route path="/customer/login"    element={<CustomerLoginPage />} />
            <Route path="/customer/register" element={<Navigate to="/customer/login" replace />} />
            <Route path="/customer/tickets" element={
              <CustomerProtectedRoute><CustomerTicketsPage /></CustomerProtectedRoute>
            } />
            <Route path="/customer/tickets/new" element={
              <CustomerProtectedRoute><CustomerTicketFormPage /></CustomerProtectedRoute>
            } />
            <Route path="/customer/tickets/:id" element={
              <CustomerProtectedRoute><CustomerTicketDetailPage /></CustomerProtectedRoute>
            } />

            <Route path="/" element={<AppLayout />}>
              <Route index element={<HomeGate />} />

              <Route path="dashboard" element={
                <ProtectedRoute><RoleRoute permission="reports">
                  <DashboardPage />
                </RoleRoute></ProtectedRoute>
              } />
              <Route path="collections" element={
                <ProtectedRoute><RoleRoute permission="reports">
                  <CollectionsPage />
                </RoleRoute></ProtectedRoute>
              } />
              <Route path="earning-slab" element={<ProtectedRoute><EarningSlabPage /></ProtectedRoute>} />
              <Route path="referral-commissions" element={
                <ProtectedRoute><RoleRoute permission="tickets" partnerOrAdmin>
                  <ReferralCommissionsPage />
                </RoleRoute></ProtectedRoute>
              } />
              <Route path="board" element={
                <ProtectedRoute><RoleRoute permission="tickets">
                  <BoardPage />
                </RoleRoute></ProtectedRoute>
              } />
              <Route path="tickets" element={
                <ProtectedRoute><RoleRoute permission="tickets">
                  <TicketsPage />
                </RoleRoute></ProtectedRoute>
              } />
              <Route path="tickets/new" element={
                <ProtectedRoute><RoleRoute permission="tickets">
                  <TicketFormPage />
                </RoleRoute></ProtectedRoute>
              } />
              <Route path="tickets/drafts" element={
                <ProtectedRoute><RoleRoute permission="tickets">
                  <DraftsPage />
                </RoleRoute></ProtectedRoute>
              } />
              <Route path="tickets/:id/edit" element={
                <ProtectedRoute><RoleRoute permission="tickets">
                  <TicketFormPage />
                </RoleRoute></ProtectedRoute>
              } />
              <Route path="tickets/:id" element={
                <ProtectedRoute><RoleRoute permission="tickets">
                  <TicketDetailPage />
                </RoleRoute></ProtectedRoute>
              } />
              <Route path="analytics" element={
                <ProtectedRoute><RoleRoute adminOnly>
                  <AnalyticsPage />
                </RoleRoute></ProtectedRoute>
              } />
              <Route path="calendar" element={
                <ProtectedRoute><UnifiedCalendarPage /></ProtectedRoute>
              } />
              <Route path="timesheet" element={
                <ProtectedRoute><RoleRoute permission="timesheet">
                  <TimesheetPage />
                </RoleRoute></ProtectedRoute>
              } />
              <Route path="attendance" element={
                <ProtectedRoute><RoleRoute permission="timesheet">
                  <AttendancePage />
                </RoleRoute></ProtectedRoute>
              } />
              <Route path="work-hours" element={
                <ProtectedRoute><RoleRoute adminOnly>
                  <TrackedHoursPage />
                </RoleRoute></ProtectedRoute>
              } />
              <Route path="presence" element={
                <ProtectedRoute><RoleRoute adminOnly>
                  <PresencePage />
                </RoleRoute></ProtectedRoute>
              } />
              <Route path="insurance-requests" element={
                <ProtectedRoute><RoleRoute permission="insurance">
                  <InsuranceRequestsPage />
                </RoleRoute></ProtectedRoute>
              } />
              <Route path="activity" element={
                <ProtectedRoute><RoleRoute>
                  <ActivityPage />
                </RoleRoute></ProtectedRoute>
              } />
              <Route path="loans" element={
                <ProtectedRoute><RoleRoute permission="loans">
                  <LoansPage />
                </RoleRoute></ProtectedRoute>
              } />
              <Route path="leads" element={
                <ProtectedRoute><LeadsPage /></ProtectedRoute>
              } />
              <Route path="pending-work" element={
                <ProtectedRoute><RoleRoute permission="tickets">
                  <PendingWorkPage />
                </RoleRoute></ProtectedRoute>
              } />
              <Route path="renewals" element={
                <ProtectedRoute><RoleRoute permission="tickets">
                  <RenewalsPage />
                </RoleRoute></ProtectedRoute>
              } />
              {erpRoutes()}
              <Route path="chat" element={
                <ProtectedRoute><RoleRoute staffOnly>
                  <ChatPage />
                </RoleRoute></ProtectedRoute>
              } />
              <Route path="chat/:conversationId" element={
                <ProtectedRoute><RoleRoute staffOnly>
                  <ChatPage />
                </RoleRoute></ProtectedRoute>
              } />
              <Route path="documents" element={
                <ProtectedRoute><RoleRoute staffOnly>
                  <DocumentsPage />
                </RoleRoute></ProtectedRoute>
              } />
              <Route path="documents/item/:id" element={
                <ProtectedRoute><RoleRoute staffOnly>
                  <DocumentViewerPage />
                </RoleRoute></ProtectedRoute>
              } />
              <Route path="company-contacts" element={
                <ProtectedRoute><RoleRoute staffOnly>
                  <CompanyContactsPage />
                </RoleRoute></ProtectedRoute>
              } />
              <Route path="petty-cash" element={
                <ProtectedRoute><RoleRoute staffOnly>
                  <PettyCashPage />
                </RoleRoute></ProtectedRoute>
              } />
              <Route path="product-orders" element={<RoleRoute adminOnly><ProductOrdersPage /></RoleRoute>} />
              <Route path="open-grid" element={
                <ProtectedRoute><RoleRoute staffOnly>
                  <OpenGridPage />
                </RoleRoute></ProtectedRoute>
              } />
              <Route path="grid-details" element={
                <ProtectedRoute><RoleRoute staffOnly>
                  <GridDetailsPage />
                </RoleRoute></ProtectedRoute>
              } />
              <Route path="performance" element={
                <ProtectedRoute><RoleRoute adminOnly>
                  <StaffPerformancePage />
                </RoleRoute></ProtectedRoute>
              } />
              <Route path="company-performance" element={
                <ProtectedRoute><RoleRoute superAdminOnly>
                  <CompanyPerformancePage />
                </RoleRoute></ProtectedRoute>
              } />
              <Route path="commission-slab" element={
                <ProtectedRoute><RoleRoute superAdminOnly>
                  <CommissionSlabPage />
                </RoleRoute></ProtectedRoute>
              } />
              <Route path="users" element={
                <ProtectedRoute><RoleRoute adminOnly>
                  <UserManagementPage />
                </RoleRoute></ProtectedRoute>
              } />
            </Route>

            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </BrowserRouter>
      </ConfigProvider>
    </Provider>
  );
}