// The page's sample form and the two slots the model may fill.
//
// The form is fixture, not product: it gives the *Summarise the form* skill
// something real to read. The slots are the capability contract's address
// space — `data-cove-slot` is the only name a call can use, and the host's
// registry is what makes a node addressable. React renders the nodes empty; the
// only writer is a granted capability, so no render can wipe a filled slot.

import type { SlotRegistry } from "./capabilities";
import type { FormValues } from "./fixtures";

export interface SampleFormProps {
  readonly values: FormValues;
  readonly onChange: (values: FormValues) => void;
  readonly onSubmit: () => void;
  readonly saved: string | null;
  readonly slots: SlotRegistry;
}

const Field = ({
  label,
  field,
  value,
  placeholder,
  onChange,
}: {
  readonly label: string;
  /** The name a capability uses for this field (`form.fill` addresses these). */
  readonly field: string;
  readonly value: string;
  readonly placeholder: string;
  readonly onChange: (value: string) => void;
}) => (
  <label className="pwa-field">
    <span>{label}</span>
    <input
      data-cove-field={field}
      value={value}
      placeholder={placeholder}
      onChange={(event) => onChange(event.target.value)}
    />
  </label>
);

export const SampleForm = ({ values, onChange, onSubmit, saved, slots }: SampleFormProps) => (
  <section className="pwa-form-card" aria-label="Sample form and slots">
    <header className="pwa-panel-head">
      <span className="pwa-kicker">Sample form</span>
    </header>
    <div className="pwa-panel-body">
    <form
      className="pwa-form"
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit();
      }}
    >
      <Field
        label="Client"
        field="form-client"
        value={values.client}
        placeholder="Acme Ltd"
        onChange={(client) => onChange({ ...values, client })}
      />
      <Field
        label="Task"
        field="form-task"
        value={values.task}
        placeholder="Renew the support contract"
        onChange={(task) => onChange({ ...values, task })}
      />
      <Field
        label="Due"
        field="form-due"
        value={values.due}
        placeholder="Friday"
        onChange={(due) => onChange({ ...values, due })}
      />
      <button type="submit" className="pwa-button">
        Submit
      </button>
    </form>
    <p className="pwa-muted" role="status">
      {saved === null
        ? "Saved nowhere: submitting keeps the values on this page, which is what the skill reads."
        : `Held on this page since ${saved}. Nothing left the tab.`}
    </p>

    <div className="pwa-slots">
      <div className="pwa-slot-block">
        <span className="pwa-kicker">Slot · form-summary</span>
        <p
          className="pwa-slot"
          data-cove-slot="form-summary"
          aria-live="polite"
          ref={(node) => slots.register("form-summary", node)}
        />
      </div>
      <div className="pwa-slot-block">
        <span className="pwa-kicker">Slot · location-readout</span>
        <p
          className="pwa-slot"
          data-cove-slot="location-readout"
          aria-live="polite"
          ref={(node) => slots.register("location-readout", node)}
        />
      </div>
    </div>
    </div>
  </section>
);
