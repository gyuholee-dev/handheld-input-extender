// SPDX-License-Identifier: GPL-3.0-only
import { definePlugin } from "@decky/api";

import { watchFrameLimit } from "./frame-limit";
import { watchGames } from "./games";
import { TouchIcon } from "./icon";
import { Panel } from "./panel";

export default definePlugin(() => {
  const stopWatching = watchGames();
  const stopLimiting = watchFrameLimit();
  return {
    name: "Input Extender",
    content: <Panel />,
    icon: <TouchIcon />,
    onDismount: () => {
      stopWatching();
      stopLimiting();
    },
  };
});
