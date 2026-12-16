import React from "react";
import { BrowserRouter, Routes as RouterRoutes, Route } from "react-router-dom";
import ScrollToTop from "components/ScrollToTop";
import ErrorBoundary from "components/ErrorBoundary";
import NotFound from "pages/NotFound";
import Services from './pages/services';
import CareersPage from './pages/careers';
import ContactPage from './pages/contact';
import InsightsPage from './pages/insights';
import About from './pages/about';
import Homepage from './pages/homepage';
import PrivacyPage from "pages/privacy";
import TermsAndConditions from "pages/terms-conditions";
import VirtualAssistantPage from "pages/virtual-assistant";
import JobDetailsPage from "pages/job-details";
import { AccountPage, ForgotPasswordPage, PaymentReturnPage, RegistrationPage, ResetPasswordPage, SignInPage, VerifyEmailPage } from "pages/registration";
import { JobsPage, JobPage, ProfilePage, ApplicationsPage, AdminJobsPage, AdminApplicationsPage, ClientJobsPage, ClientApplicationsPage } from "pages/marketplace";
import HireTalentPage from "pages/marketplace/HireTalent";

const Routes = () => {
  return (
    <BrowserRouter>
      <ErrorBoundary>
      <ScrollToTop />
      <RouterRoutes>
        {/* Define your route here */}
        <Route path="/" element={<Homepage />} />
        <Route path="/services" element={<Services />} />
        <Route path="/careers" element={<NotFound />} />
        <Route path="/careers/:jobId" element={<NotFound />} />
        <Route path="/contact" element={<ContactPage />} />
        <Route path="/insights" element={<NotFound />} />
        <Route path="/about" element={<About />} />
        <Route path="/homepage" element={<Homepage />} />
        <Route path="/privacy-policy" element={<PrivacyPage />} />
        <Route path="/terms-and-conditions" element={<TermsAndConditions />} />
        <Route path="/virtual-assistant" element={<VirtualAssistantPage />} />
        <Route path="/register" element={<RegistrationPage />} />
        <Route path="/registration/payment-return" element={<PaymentReturnPage />} />
        <Route path="/verify-email" element={<VerifyEmailPage />} />
        <Route path="/forgot-password" element={<ForgotPasswordPage />} />
        <Route path="/reset-password" element={<ResetPasswordPage />} />
        <Route path="/sign-in" element={<SignInPage />} />
        <Route path="/account" element={<AccountPage />} />
        <Route path="/jobs" element={<JobsPage />} />
        <Route path="/jobs/:id" element={<JobPage />} />
        <Route path="/hire-talent" element={<HireTalentPage />} />
        <Route path="/profile" element={<ProfilePage />} />
        <Route path="/applications" element={<ApplicationsPage />} />
        <Route path="/client/jobs" element={<ClientJobsPage />} />
        <Route path="/client/jobs/:id/applications" element={<ClientApplicationsPage />} />
        <Route path="/admin/jobs" element={<AdminJobsPage />} />
        <Route path="/admin/jobs/:id/applications" element={<AdminApplicationsPage />} />
        <Route path="*" element={<NotFound />} />
      </RouterRoutes>
      </ErrorBoundary>
    </BrowserRouter>
  );
};

export default Routes;
