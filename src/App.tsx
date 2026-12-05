import { createEffect, Match, onSettled, Switch } from "solid-js";
import BauhausPage from "./pages/BauhausPage";
import MetamorphPage from "./pages/MetamorphPage";
import BlurPage from "./pages/BlurPage";
import ColorsPage from "./pages/ColorsPage";
import CopyrightPage from "./pages/CopyrightPage";
import GradientPage from "./pages/GradientPage";
import HoloPage from "./pages/HoloPage";
import ObjectStudyPage from "./pages/ObjectStudyPage";
import { PAGES, page, startRouter } from "./state/router";
import { updateWorkspace } from "./state/workspace";

export default function App() {
  onSettled(() => startRouter());

  createEffect(
    () => page(),
    (current) => {
      document.title = `VectorTools — ${PAGES.find((item) => item.value === current)?.label}`;
      updateWorkspace("activePage", current);
    },
  );

  return (
    <Switch>
      <Match when={page() === "copyright"}>
        <CopyrightPage />
      </Match>
      <Match when={page() === "bauhaus-pattern"}>
        <BauhausPage />
      </Match>
      <Match when={page() === "colors"}>
        <ColorsPage />
      </Match>
      <Match when={page() === "gradient"}>
        <GradientPage />
      </Match>
      <Match when={page() === "metamorph"}>
        <MetamorphPage />
      </Match>
      <Match when={page() === "blur"}>
        <BlurPage />
      </Match>
      <Match when={page() === "object-study"}>
        <ObjectStudyPage />
      </Match>
      <Match when={page() === "holo"}>
        <HoloPage />
      </Match>
    </Switch>
  );
}
