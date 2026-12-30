import type { ReactNode } from "react";
import { useGame } from "../../../store/gameStore";
import { SearchBar } from "./SearchBar";
import { Sidebar } from "./Sidebar";
import { SettingsMenu } from "./SettingsMenu";
import { SimControls } from "./SimControls";
import { Toasts } from "./Toasts";
import { TooltipLayer } from "./TooltipLayer";
import { MatchInteractionsProvider } from "../MatchInteractionsProvider";
import { GroupDrawDialog } from "../GroupDrawDialog";

export function Layout(props: { children: ReactNode }) {
  const game = useGame();
  return (
    <MatchInteractionsProvider godMode={game.world.godMode} options={game.world.matchModalOptions}>
    <div className="h-full flex">
      <Sidebar />
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="shrink-0 flex flex-wrap items-center justify-between gap-3 px-6 py-3 bg-navy-900 border-b border-navy-700">
          <SearchBar />
          <div className="flex items-center gap-2">
            <SimControls />
            <SettingsMenu />
          </div>
        </header>
        <main className="flex-1 overflow-y-auto p-6">
          {props.children}
        </main>
      </div>
      <Toasts />
      <TooltipLayer />
      {game.world.godMode && <GroupDrawDialog />}
    </div>
    </MatchInteractionsProvider>
  );
}
