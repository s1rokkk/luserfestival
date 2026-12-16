import "./motion.css";
import { BrowserRouter, Navigate, Route, Routes, useLocation } from "react-router-dom";
import { AuthProvider, useAuth } from "@/context/AuthContext";
import { SiteHeader } from "@/components/SiteHeader";
import { CountdownBanner } from "@/components/CountdownBanner";
import { TelegramWelcomeScreen } from "@/components/TelegramWelcomeScreen";
import { RecapGate } from "@/components/RecapGate";
import { HomePage } from "@/pages/HomePage";
import { CountriesPage } from "@/pages/CountriesPage";
import { TelevotePage } from "@/pages/TelevotePage";
import { JuryPage } from "@/pages/JuryPage";
import { ResultsPage } from "@/pages/ResultsPage";
import { WinnersPage } from "@/pages/WinnersPage";
import { ProfilePage } from "@/pages/ProfilePage";
import { AdminPage } from "@/pages/AdminPage";
import { QualifiersBroadcastPage } from "@/pages/QualifiersBroadcastPage";
import { QualifiersRemotePage } from "@/pages/QualifiersRemotePage";
import { FinalScoreboardBroadcastPage } from "@/pages/FinalScoreboardBroadcastPage";
import { FinalScoreboardRemotePage } from "@/pages/FinalScoreboardRemotePage";

function AppRoutes() {
  const { user, loading } = useAuth();
  const location = useLocation();
  const isQualifiersBroadcast = location.pathname === "/qualifiers";
  const isScoreboardBroadcast = location.pathname === "/scoreboard";

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center text-sm text-muted-foreground">
        Загрузка…
      </div>
    );
  }

  // Чистые эфирные экраны без шапки и таймеров
  if (isQualifiersBroadcast) {
    return <QualifiersBroadcastPage />;
  }
  if (isScoreboardBroadcast) {
    return <FinalScoreboardBroadcastPage />;
  }

  return (
    <div className="min-h-screen">
      <SiteHeader />
      {user && <CountdownBanner />}
      {!user ? (
        <TelegramWelcomeScreen />
      ) : (
        <main key={location.pathname} className="motion-page">
          <Routes>
            <Route path="/" element={<HomePage />} />
            <Route path="/countries" element={<CountriesPage />} />
            <Route path="/televote" element={<RecapGate mode="tv"><TelevotePage /></RecapGate>} />
            <Route path="/jury" element={<RecapGate mode="jury"><JuryPage /></RecapGate>} />
            <Route path="/results" element={<ResultsPage />} />
            <Route path="/winners" element={<WinnersPage />} />
            <Route path="/profile" element={<ProfilePage />} />
            <Route path="/admin" element={<AdminPage />} />
            <Route path="/remote" element={<QualifiersRemotePage />} />
            <Route path="/scoreboard-remote" element={<FinalScoreboardRemotePage />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </main>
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
