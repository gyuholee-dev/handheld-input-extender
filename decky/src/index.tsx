// SPDX-License-Identifier: GPL-3.0-only
import { definePlugin } from "@decky/api";

import { log, reportPluginUi } from "./api";
import { watchFrameLimit } from "./frame-limit";
import { watchGames } from "./games";
import { TouchIcon } from "./icon";
import { Panel } from "./panel";

export default definePlugin(() => {
  const stopWatching = watchGames();
  const stopLimiting = watchFrameLimit();
  const tell = (loaded: boolean) => void reportPluginUi(loaded).catch((error) => log("error", `tell that the plugin is ${loaded ? "loaded" : "unloaded"}: ${error}`));
  tell(true);
  return {
    name: "Input Extender",
    content: <Panel />,
    icon: <TouchIcon />,
    onDismount: () => {
      tell(false);
      stopWatching();
      stopLimiting();
    },
  };
});
