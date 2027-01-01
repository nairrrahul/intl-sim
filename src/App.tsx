import { Navigate, Route, Routes, useMatch } from "react-router-dom";
import { useGameStore } from "./store/gameStore";
import { Layout } from "./ui/components/layout/Layout";
import Start from "./ui/pages/Start";
import Home from "./ui/pages/Home";
import Settings from "./ui/pages/Settings";
import PlayerSearch from "./ui/pages/players/PlayerSearch";
import Shortlist from "./ui/pages/players/Shortlist";
import PlayerPage from "./ui/pages/players/PlayerPage";
import AddPlayer from "./ui/pages/godmode/AddPlayer";
import RigTournamentHosts from "./ui/pages/godmode/RigTournamentHosts";
import Windows from "./ui/pages/competitions/Windows";
import Rankings from "./ui/pages/competitions/Rankings";
import NationPage from "./ui/pages/competitions/nations/NationPage";
import NationsLeaguePage from "./ui/pages/competitions/NationsLeaguePage";
import GoldCupPage from "./ui/pages/competitions/GoldCupPage";
import GoldCupPlayoffPage from "./ui/pages/competitions/GoldCupPlayoffPage";
import OlympicsPage from "./ui/pages/competitions/OlympicsPage";
import U20WorldCupPage from "./ui/pages/competitions/U20WorldCupPage";
import ConfederationsCupPage from "./ui/pages/competitions/ConfederationsCupPage";
import CopaAmericaPage from "./ui/pages/competitions/CopaAmericaPage";
import AfconPage from "./ui/pages/competitions/AfconPage";
import AfconQualifiersPage from "./ui/pages/competitions/AfconQualifiersPage";
import AfcCupPage from "./ui/pages/competitions/AfcCupPage";
import AfcCupQualifiersPage from "./ui/pages/competitions/AfcCupQualifiersPage";
import OfcCupPage from "./ui/pages/competitions/OfcCupPage";
import OfcCupQualifiersPage from "./ui/pages/competitions/OfcCupQualifiersPage";
import EuroPage from "./ui/pages/competitions/EuroPage";
import EuroQualifiersPage from "./ui/pages/competitions/EuroQualifiersPage";
import WorldCupQualifiersPage, { WorldCupPage } from "./ui/pages/competitions/worldcup/WorldCupQualifiersPage";
import U20WorldCupQualifiersPage from "./ui/pages/competitions/U20WorldCupQualifiersPage";
import Upsets from "./ui/pages/frivolities/Upsets";
import Records from "./ui/pages/frivolities/Records";
import HeadToHead from "./ui/pages/frivolities/HeadToHead";
import Awards from "./ui/pages/frivolities/Awards";
import TournamentAppearances from "./ui/pages/frivolities/TournamentAppearances";
import ChangeOfAssociation from "./ui/pages/frivolities/ChangeOfAssociation";
import CompetitionArena from "./ui/arena/CompetitionArena";
import StandaloneMatchSimulator from "./ui/standalone/StandaloneMatchSimulator";

const WORLD_CUP_QUALIFYING_CONFEDERATIONS = ["UEFA", "CONCACAF", "CONMEBOL", "OFC", "AFC", "CAF"] as const;

export default function App() {
  const hasGame = useGameStore(state => state.game !== null);
  const gameId = useGameStore(state => state.gameId);
  const arena = useMatch("/competition-arena/*");
  const standalone = useMatch("/standalone-match-simulator/*");
  const start = useMatch("/start");

  if (arena || standalone) return (
    <Routes>
      <Route path="/competition-arena/*" element={<CompetitionArena />} />
      <Route path="/standalone-match-simulator/*" element={<StandaloneMatchSimulator />} />
    </Routes>
  );
  if (start || !hasGame) return <Start />;

  return (
    <Layout key={gameId}>
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/settings" element={<Settings />} />

        {/* Players */}
        <Route path="/player-search" element={<PlayerSearch />} />
        <Route path="/shortlist" element={<Shortlist />} />
        <Route path="/player/:id" element={<PlayerPage />} />

        {/* God Mode */}
        <Route path="/god/add-player" element={<AddPlayer />} />
        <Route path="/god/rig-tournament-hosts" element={<RigTournamentHosts />} />

        {/* International competitions */}
        <Route path="/international" element={<Windows />} />
        <Route path="/rankings" element={<Rankings />} />
        <Route path="/nation/:code" element={<NationPage />} />
        <Route path="/nations-league/:confederation" element={<NationsLeaguePage />} />
        <Route path="/world-cup" element={<WorldCupPage />} />
        {WORLD_CUP_QUALIFYING_CONFEDERATIONS.map(confederation => (
          <Route
            key={confederation}
            path={`/world-cup-qualifiers/${confederation}`}
            element={<WorldCupQualifiersPage confederation={confederation} />}
          />
        ))}
        <Route path="/world-cup-intercontinental-playoff" element={<WorldCupQualifiersPage confederation="ICPO" />} />
        <Route path="/euro" element={<EuroPage />} />
        <Route path="/euro-qualifiers" element={<EuroQualifiersPage />} />
        <Route path="/copa-america" element={<CopaAmericaPage />} />
        <Route path="/confederations-cup" element={<ConfederationsCupPage />} />
        <Route path="/olympics" element={<OlympicsPage />} />
        <Route path="/u20-world-cup" element={<U20WorldCupPage />} />
        <Route path="/u20-world-cup-qualifiers" element={<U20WorldCupQualifiersPage />} />
        <Route path="/afcon" element={<AfconPage />} />
        <Route path="/afcon-qualifiers" element={<AfconQualifiersPage />} />
        <Route path="/afc-cup" element={<AfcCupPage />} />
        <Route path="/afc-cup-qualifiers" element={<AfcCupQualifiersPage />} />
        <Route path="/gold-cup" element={<GoldCupPage />} />
        <Route path="/gold-cup-playoff" element={<GoldCupPlayoffPage />} />
        <Route path="/ofc-cup" element={<OfcCupPage />} />
        <Route path="/ofc-cup-qualifiers" element={<OfcCupQualifiersPage />} />

        {/* Frivolities */}
        <Route path="/records" element={<Records />} />
        <Route path="/head-to-head" element={<HeadToHead />} />
        <Route path="/upsets" element={<Upsets />} />
        <Route path="/awards" element={<Awards />} />
        <Route path="/tournament-appearances" element={<TournamentAppearances />} />
        <Route path="/debuts" element={<Navigate to="/tournament-appearances" replace />} />
        <Route path="/change-of-association" element={<ChangeOfAssociation />} />

        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Layout>
  );
}
