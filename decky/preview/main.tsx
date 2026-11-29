// SPDX-License-Identifier: GPL-3.0-only
// Must be the first import: it fakes the Steam language setting before the plugin texts are resolved.
import "./setup";
import { useState } from "react";
import { createRoot } from "react-dom/client";

import plugin from "../src/index";
import { announce, knobs } from "./backend";
import "./preview.css";
import "./mock_steam.css";

function Knob({ name, label }: { name: keyof typeof knobs; label: string }) {
  const [on, setOn] = useState(knobs[name]);
  return (
    <label>
      <input
        type="checkbox"
        checked={on}
        onChange={(event) => {
          knobs[name] = event.target.checked;
          setOn(event.target.checked);
          announce();
        }}
      />
      {label}
    </label>
  );
}

// The preview renders the same `content` element the plugin hands to Decky. A changed control is announced like a
// change in the daemon.
function Preview() {
  return (
    <div className="page">
      <div className="qam">
        <div className="qam-title">Handheld Input Extender</div>
        {plugin.content}
      </div>
      <aside className="dev">
        <h2>Preview controls</h2>
        <p className="note">These exist only in the browser preview.</p>
        <Knob name="game" label="Game running" />
        <Knob name="gameMode" label="Game mode" />
        <Knob name="unreachable" label="Daemon unreachable" />
      </aside>
    </div>
  );
}

createRoot(document.getElementById("root")!).render(<Preview />);
