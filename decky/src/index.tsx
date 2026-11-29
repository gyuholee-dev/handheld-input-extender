// SPDX-License-Identifier: GPL-3.0-only
import { definePlugin } from "@decky/api";

import { TouchIcon } from "./icon";
import { Panel } from "./panel";

export default definePlugin(() => ({
  name: "Handheld Input Extender",
  content: <Panel />,
  icon: <TouchIcon />,
  onDismount() {},
}));
