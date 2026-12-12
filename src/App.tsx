import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { AuthProvider, useAuth } from "@/context/AuthContext";
import { SiteHeader } from "@/components/SiteHeader";
import { CountdownBanner } from "@/components/CountdownBanner";
import { TelegramWelcomeScreen } from "@/components/TelegramWelcomeScreen";
import { TelevotePage } from "@/pages/TelevotePage";
import { JuryPage } from "@/pages/JuryPage";
import { ResultsPage } from "@/pages/ResultsPage";
import { WinnersPage } from "@/pages/WinnersPage";
import { ProfilePage } from "@/pages/ProfilePage";
import { AdminPage } from "@/pages/AdminPage";

function AppRoutes() {
  const { user, loading } = useAuth();

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center text-sm text-muted-foreground">
        Загрузка…
      </div>
    );
  }

  return (
    <div className="min-h-screen">
      <SiteHeader />
      {user && <CountdownBanner />}
      {!user ? (
        <TelegramWelcomeScreen />
      ) : (
        <Routes>
          <Route path="/" element={<TelevotePage />} />
          <Route path="/jury" element={<JuryPage />} />
          <Route path="/results" element={<ResultsPage />} />
          <Route path="/winners" element={<WinnersPage />} />
          <Route path="/profile" element={<ProfilePage />} />
          <Route path="/admin" element={<AdminPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      )}
    </div>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <AppRoutes />
      </AuthProvider>
    </BrowserRouter>
  );
}
