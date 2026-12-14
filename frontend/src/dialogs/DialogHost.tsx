// SPDX-License-Identifier: GPL-3.0-only
// The popups that are open, the last one on top.
import { Modal } from '@/components/Modal';
import { OutputChips } from '@/components/OutputChips';
import { Icon } from '@/components/Icon';
import { holdersOf, mappingOf } from '@/lib/assign';
import { FRONT, INPUTS, ORIGINAL, REQUIRED } from '@/lib/inputs';
import { fill, t } from '@/locales';
import { currentProfile, useAppStore } from '@/stores/appStore';
import { openDialog, useDialogStore, type Dialog } from '@/stores/dialogStore';
import { HelpDialog } from './HelpDialog';
import { LayerDialog } from './LayerDialogs';
import { OutputDialog } from './OutputDialog';
import { StickDialog } from './StickDialog';

function Confirm({ dialog, close }: { dialog: Extract<Dialog, { kind: 'confirm' }>; close: () => void }) {
  const answer = (ok: boolean) => { close(); dialog.done(ok); };
  return (
    <Modal onClose={() => answer(false)}>
      <p className="dialog__text">{dialog.text}</p>
      <div className="dialog__buttons">
        <button onClick={() => answer(false)}>{t.dialog.cancel}</button>
        <button className="is-primary" onClick={() => answer(true)}>{dialog.yes ?? t.dialog.ok}</button>
      </div>
    </Modal>
  );
}

/** Which front button takes the function that must stay on one. */
function Move({ dialog, close }: { dialog: Extract<Dialog, { kind: 'move' }>; close: () => void }) {
  const profile = useAppStore((s) => currentProfile(s)!);
  const device = useAppStore((s) => s.info!.device);
  const catalog = useAppStore((s) => s.info!.outputs);
  const answer = (source: string | null) => { close(); dialog.done(source); };
  // not the button that is changed, not one that holds a layer, not the only one with the other function
  const needed = REQUIRED.filter((name) => name !== dialog.output).map((name) => holdersOf(profile, name)).filter((l) => l.length === 1).map((l) => l[0]);
  const choices = FRONT.filter((source) => source !== dialog.from && !needed.includes(source)
    && !profile.layers.some((l) => l.hold === source) && device.buttons.some((b) => b.source === source));
  const name = t.required[dialog.output as keyof typeof t.required];
  return (
    <Modal title={fill(t.required.pick, { function: name })} onClose={() => answer(null)}>
      <div className="picker__grid picker__grid--move">
        {choices.map((source) => (
          <button key={source} onClick={() => answer(source)}>
            <Icon name={INPUTS[source].icon} /><span>{INPUTS[source].label}</span>
            <OutputChips outputs={profile.buttons[source] ?? [ORIGINAL[source]]} catalog={catalog} />
          </button>
        ))}
      </div>
    </Modal>
  );
}

function Wheel({ close }: { close: () => void }) {
  const profile = useAppStore((s) => currentProfile(s)!);
  const layer = useAppStore((s) => s.layer);
  const catalog = useAppStore((s) => s.info!.outputs);
  return (
    <Modal title={<><Icon name="wheel" /><span>Wheel</span></>} onClose={close}>
      {(['up', 'down', 'click'] as const).map((input) => {
        const mapped = mappingOf(profile, layer, { kind: 'wheel', input }) ?? (layer ? profile.wheel[input] : undefined);
        return (
          <div className="row" key={input}>
            <span className="row__label">{t.wheel[input]}</span>
            <button onClick={() => openDialog({ kind: 'output', input: { kind: 'wheel', input } })}>
              {mapped ? <OutputChips outputs={mapped} catalog={catalog} /> : <span>{t.outputs.original}</span>}
            </button>
          </div>
        );
      })}
    </Modal>
  );
}

export function DialogHost() {
  const dialogs = useDialogStore((s) => s.dialogs);
  const close = useDialogStore((s) => s.close);
  const ready = useAppStore((s) => !!s.info);
  if (!ready) return null;
  return (
    <>
      {dialogs.map((dialog, index) => {
        if (dialog.kind === 'confirm') return <Confirm key={index} dialog={dialog} close={close} />;
        if (dialog.kind === 'move') return <Move key={index} dialog={dialog} close={close} />;
        if (dialog.kind === 'output') return <OutputDialog key={index} input={dialog.input} close={close} />;
        if (dialog.kind === 'stick') return <StickDialog key={index} stick={dialog.stick} close={close} />;
        if (dialog.kind === 'help') return <HelpDialog key={index} close={close} />;
        if (dialog.kind === 'wheel') return <Wheel key={index} close={close} />;
        return <LayerDialog key={index} id={dialog.id} close={close} />;
      })}
    </>
  );
}
