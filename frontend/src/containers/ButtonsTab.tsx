// SPDX-License-Identifier: GPL-3.0-only
import { OutputButton } from '@/components/OutputButton';
import type { DeviceButton } from '@/api/types';
import { t } from '@/locales';
import { useAppStore } from '@/stores/appStore';

export function ButtonsTab() {
  const buttons = useAppStore((s) => s.info!.device.buttons);
  const mapped = useAppStore((s) => s.draft!.buttons);
  const pulled = useAppStore((s) => s.draft!.analog_buttons);
  const edit = useAppStore((s) => s.edit);

  const groups = new Map<string, DeviceButton[]>();
  for (const button of buttons) groups.set(button.group, [...(groups.get(button.group) ?? []), button]);

  return (
    <div className="groups">
      {[...groups].map(([group, items]) => (
        <div className="box card fgroup" key={group}>
          <div className="fgroup__head"><span className="fgroup__title">{group}</span></div>
          {items.map((button) => {
            // a trigger is mapped as the trigger being pulled; lists of outputs and analog inputs get their own editor in the new UI
            const trigger = button.source === 'LeftTrigger' || button.source === 'RightTrigger' ? button.source : null;
            const value = (trigger ? pulled[trigger]?.outputs.pull : mapped[button.source])?.[0];
            return (
              <div className={value ? 'fld fld--changed' : 'fld'} key={button.source}>
                <span className="fld__label">
                  <span className="ti">{button.label}</span>
                  <span className="sub">{t.buttons.original}: {button.original}</span>
                </span>
                <div className="fld__group">
                  {value && (
                    <button className="reset" onClick={() => edit((d) => { delete d.buttons[button.source]; if (trigger) delete d.analog_buttons[trigger]; })}>{t.buttons.reset}</button>
                  )}
                  <OutputButton
                    title={button.label}
                    value={value}
                    onChange={(output) => edit((d) => {
                      if (trigger) {
                        if (output) d.analog_buttons[trigger] = { threshold: d.analog_buttons[trigger]?.threshold ?? 0.5, outputs: { pull: [output] } };
                        else delete d.analog_buttons[trigger];
                      } else if (output) d.buttons[button.source] = [output];
                      else delete d.buttons[button.source];
                    })}
                  />
                </div>
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
}
