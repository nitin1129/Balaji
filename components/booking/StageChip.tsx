import { STAGE_CHIP, STAGE_STEPS, type Stage } from '@/lib/domain/customer-stage';

/** Where an enquiry stands, as a chip: "Waiting for payment". The tone carries no meaning on its own. */
export function StageChip({ stage }: { stage: Stage }) {
  const chip = STAGE_CHIP[stage];
  return <span className={`bk-chipst bk-chipst--${chip.tone}`}>{chip.label}</span>;
}

/** Seven short bars, lit up to the step reached: a glance at how far along an enquiry is. */
export function StageMeter({ stage }: { stage: Stage }) {
  const at = stage === 'cancelled' || stage === 'expired' ? -1 : STAGE_STEPS.findIndex((s) => s.id === stage);
  // a payment being checked has not passed that step yet
  const done = stage === 'checking' ? at : stage === 'ticketed' ? STAGE_STEPS.length : at + 1;
  return (
    <span className="bk-meter" data-off={at < 0 || undefined} aria-hidden="true">
      {STAGE_STEPS.map((s, i) => (
        <span key={s.id} className="bk-meter__bar" data-on={i < done || undefined} data-now={i === done && at >= 0 ? true : undefined} />
      ))}
    </span>
  );
}
