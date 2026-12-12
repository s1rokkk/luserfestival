import { BrowserRouter, Navigate, Route, Routes, useLocation } from "react-router-dom";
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
import { QualifiersBroadcastPage } from "@/pages/QualifiersBroadcastPage";
import { QualifiersRemotePage } from "@/pages/QualifiersRemotePage";
import { ScoreboardBroadcastPage } from "@/pages/ScoreboardBroadcastPage";
import { ScoreboardRemotePage } from "@/pages/ScoreboardRemotePage";

function AppRoutes() {
  const { user, loading } = useAuth();
  const location = useLocation();

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center text-sm text-muted-foreground">
        Загрузка…
      </div>
    );
  }

  // Чистые эфирные экраны без шапки и таймеров
  if (location.pathname === "/qualifiers") {
    return <QualifiersBroadcastPage />;
  }
  if (location.pathname === "/scoreboard") {
    return <ScoreboardBroadcastPage />;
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
          <Route path="/remote" element={<QualifiersRemotePage />} />
          <Route path="/scoreboard-remote" element={<ScoreboardRemotePage />} />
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
