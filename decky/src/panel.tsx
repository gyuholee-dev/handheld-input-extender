// SPDX-License-Identifier: GPL-3.0-only
// The Quick Access panel: which profile is in use, the per-game switch, and the overlay and vibration settings.
// Profiles are edited in the desktop app only.
import { ButtonItem, DropdownItem, Field, PanelSection, PanelSectionRow, ToggleField } from "@decky/ui";

import { activate, log, setGameSwitch, quitApp, updateSettings } from "./api";
import { KeepAll } from "./keep-all";
import { openApp } from "./open-app";
import { strings } from "./locales";
import { useDaemonState } from "./state";

const PASSTHROUGH = "passthrough";

export function Panel() {
  const { state, failed, pending, send } = useDaemonState();

  if (!state)
    return (
      <PanelSection>
        <PanelSectionRow>
          <Field bottomSeparator="none" focusable description={<KeepAll>{failed ? strings.disconnected : strings.loading}</KeepAll>} />
        </PanelSectionRow>
      </PanelSection>
    );

  const { settings, game } = state;
  const profiles = state.profiles.map((profile) => ({ data: profile.id, label: profile.name }));

  return (
    <>
      <PanelSection>
        <PanelSectionRow>
          <ButtonItem layout="below" description={<KeepAll>{strings.openAppNote}</KeepAll>} onClick={() => void openApp().catch((error) => log("error", `open the app: ${error}`))}>
            {strings.openApp}
          </ButtonItem>
        </PanelSectionRow>
        <PanelSectionRow>
          <ButtonItem layout="below" onClick={() => void quitApp().catch((error) => log("error", `quit the app: ${error}`))}>
            {strings.quitApp}
          </ButtonItem>
        </PanelSectionRow>
      </PanelSection>

      <PanelSection title={strings.profileSection}>
        {!state.game_mode && (
          <PanelSectionRow>
            <Field focusable description={<KeepAll>{strings.notGameMode}</KeepAll>} />
          </PanelSectionRow>
        )}
        {state.app_on_screen && (
          <PanelSectionRow>
            <Field focusable description={<KeepAll>{strings.appOnScreen}</KeepAll>} />
          </PanelSectionRow>
        )}
        <PanelSectionRow>
          <Field focusable label={strings.currentGame} description={game?.name ?? strings.noGame} />
        </PanelSectionRow>
        <PanelSectionRow>
          <DropdownItem
            label={strings.profile}
            description={state.locked ? <KeepAll>{strings.locked}</KeepAll> : undefined}
            disabled={state.locked || pending}
            rgOptions={profiles}
            selectedOption={state.active_profile}
            onChange={(option) => send(activate(option.data as string))}
          />
        </PanelSectionRow>
        <PanelSectionRow>
          <ToggleField
            label={strings.gameSwitch}
            description={game ? undefined : strings.gameSwitchNeedsGame}
            disabled={!game || pending}
            checked={state.game_switch}
            onChange={(checked) => send(setGameSwitch(checked))}
          />
        </PanelSectionRow>
        <PanelSectionRow>
          <DropdownItem
            label={strings.defaultProfile}
            description={strings.defaultProfileNote}
            disabled={pending}
            rgOptions={profiles}
            selectedOption={settings.default_profile || PASSTHROUGH}
            onChange={(option) => send(updateSettings({ default_profile: option.data as string }))}
          />
        </PanelSectionRow>
        <PanelSectionRow>
          <ToggleField
            label={strings.freezeGame}
            description={<KeepAll>{strings.freezeGameNote}</KeepAll>}
            disabled={pending}
            checked={settings.freeze_game}
            onChange={(freeze_game) => send(updateSettings({ freeze_game }))}
          />
        </PanelSectionRow>
      </PanelSection>

      <PanelSection title={strings.overlaySection}>
        <PanelSectionRow>
          <ToggleField
            label={strings.overlayEnabled}
            description={<KeepAll>{strings.overlayPerf}</KeepAll>}
            disabled={pending}
            checked={settings.overlay.enabled}
            onChange={(enabled) => send(updateSettings({ overlay: { enabled } }))}
          />
        </PanelSectionRow>
        <PanelSectionRow>
          <DropdownItem
            label={strings.overlayMode}
            disabled={!settings.overlay.enabled || pending}
            rgOptions={[
              { data: "always", label: strings.overlayAlways },
              { data: "touch", label: strings.overlayTouch },
            ]}
            selectedOption={settings.overlay.mode}
            onChange={(option) => send(updateSettings({ overlay: { mode: option.data as "always" | "touch" } }))}
          />
        </PanelSectionRow>
      </PanelSection>

      <PanelSection title={strings.hapticsSection}>
        <PanelSectionRow>
          <ToggleField
            label={strings.hapticsEnabled}
            disabled={pending}
            checked={settings.haptics.enabled}
            onChange={(enabled) => send(updateSettings({ haptics: { enabled } }))}
          />
        </PanelSectionRow>
        <PanelSectionRow>
          <DropdownItem
            label={strings.hapticsStrength}
            disabled={!settings.haptics.enabled || pending}
            rgOptions={[
              { data: "low", label: strings.low },
              { data: "mid", label: strings.mid },
              { data: "high", label: strings.high },
            ]}
            selectedOption={settings.haptics.strength}
            onChange={(option) => send(updateSettings({ haptics: { strength: option.data as "low" | "mid" | "high" } }))}
          />
        </PanelSectionRow>
      </PanelSection>
    </>
  );
}
