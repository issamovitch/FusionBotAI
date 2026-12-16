"use client";

import { useEffect, useState } from "react";

import type { PickerProps } from "@/components/flows/button-editor";
import { InsertVariable, appendVariable } from "@/components/flows/variable-insert";
import { VariablePicker } from "@/components/flows/variable-picker";
import {
  inputClass,
  labelClass,
  smallButtonClass,
} from "@/components/flows/ui";
import { IconPlus, IconTrash } from "@/components/ui/icons";
import {
  formatEurAmount,
  readHandoffConfig,
  readSendEmailConfig,
  readStripeCheckoutConfig,
  readUpdateContactConfig,
  sendEmailNodeConfigSchema,
  stripeCheckoutNodeConfigSchema,
  updateContactNodeConfigSchema,
  type UpdateContactNodeConfig,
} from "@/lib/flows/action-config";
import {
  normalizeCheckoutTargetValue,
  resolveCheckoutTarget,
  type CheckoutTargetResolution,
} from "@/lib/flows/checkout-targets";
import { FLOW_NODE_META } from "@/lib/flows/nodes";
import {
  flowTargetValue,
  type FlowOption,
  type FlowStepSnapshot,
} from "@/lib/flows/types";

type Props = PickerProps & {
  step: FlowStepSnapshot;
  steps: FlowStepSnapshot[];
  flows: FlowOption[];
  currentFlowId?: string;
  onChange: (step: FlowStepSnapshot) => void;
};

type EditorProps = Omit<Props, "flows" | "steps" | "currentFlowId">;

function stepLabel(step: FlowStepSnapshot): string {
  return `${FLOW_NODE_META[step.type].label} \u2014 ${step.key.slice(-6)}`;
}

function CheckoutTargetSelect({
  value,
  ariaLabel,
  steps,
  currentKey,
  flows,
  onChange,
}: {
  value: string;
  ariaLabel: string;
  steps: FlowStepSnapshot[];
  currentKey: string;
  flows: FlowOption[];
  onChange: (value: string) => void;
}) {
  return (
    <select
      value={value}
      onChange={(event) => onChange(event.target.value)}
      aria-label={ariaLabel}
      className={`${inputClass} !py-1.5 text-[11px]`}
    >
      <option value="">Don&apos;t run a flow</option>
      <option value="__divider_nodes__" disabled>
        ==============
      </option>
      {steps
        .filter((step) => step.key !== currentKey)
        .map((step) => (
          <option key={step.key} value={step.key}>
            Node: {stepLabel(step)}
          </option>
        ))}
      {flows.length > 0 ? (
        <>
          <option value="__divider_flows__" disabled>
            ==============
          </option>
          {flows.map((flow) => (
            <option key={flow.id} value={flowTargetValue(flow.id)}>
              Flow: {flow.name}
              {flow.active ? "" : " (inactive)"}
            </option>
          ))}
        </>
      ) : null}
    </select>
  );
}

function splitTags(value: string): string[] {
  return value
    .split(",")
    .map((tag) => tag.trim())
    .filter(Boolean)
    .slice(0, 30);
}

function UpdateContactNodeEditor({
  step,
  onChange,
  ...picker
}: EditorProps) {
  const config = readUpdateContactConfig(step.config);
  const parsed = updateContactNodeConfigSchema.safeParse(step.config);
  const [addTagsText, setAddTagsText] = useState(config.addTags.join(", "));
  const [removeTagsText, setRemoveTagsText] = useState(
    config.removeTags.join(", "),
  );

  function setConfig(patch: Partial<UpdateContactNodeConfig>) {
    onChange({ ...step, config: { ...step.config, ...patch } });
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <span className={labelClass}>Set values</span>
        <button
          type="button"
          className={smallButtonClass}
          onClick={() =>
            setConfig({ values: [...config.values, { field: "", value: "" }] })
          }
          disabled={config.values.length >= 30}
        >
          <IconPlus />
          Add
        </button>
      </div>

      {config.values.map((entry, index) => (
        <div
          key={index}
          className="space-y-1 rounded-lg border border-zinc-200 bg-zinc-50/60 p-1.5"
        >
          <div className="flex items-center gap-1">
            <span className="text-[10px] font-bold uppercase tracking-wide text-zinc-500">
              Value {index + 1}
            </span>
            <button
              type="button"
              onClick={() =>
                setConfig({
                  values: config.values.filter((_value, i) => i !== index),
                })
              }
              title="Remove value"
              className="ml-auto rounded p-1 text-zinc-400 transition hover:bg-red-50 hover:text-red-600"
            >
              <IconTrash />
            </button>
          </div>
          <VariablePicker
            botId={picker.botId}
            value={entry.field}
            onChange={(field) =>
              setConfig({
                values: config.values.map((value, i) =>
                  i === index ? { ...value, field } : value,
                ),
              })
            }
            flowVariables={picker.flowVariables}
            onCreateFlowVariable={picker.onCreateFlowVariable}
            onVariableCreated={picker.onVariableCreated}
            allowCreate={false}
            allowedGroups={["contact_field", "custom_attribute"]}
          />
          <input
            value={entry.value}
            onChange={(event) =>
              setConfig({
                values: config.values.map((value, i) =>
                  i === index
                    ? { ...value, value: event.target.value }
                    : value,
                ),
              })
            }
            maxLength={2000}
            placeholder="Value, e.g. Pro or {plan}"
            className={`${inputClass} !py-1.5 text-[11px]`}
          />
        </div>
      ))}

      <label className="block">
        <span className={labelClass}>Add tags (comma separated)</span>
        <input
          value={addTagsText}
          onChange={(event) => {
            setAddTagsText(event.target.value);
            setConfig({ addTags: splitTags(event.target.value) });
          }}
          maxLength={500}
          placeholder="vip, interested"
          className={`${inputClass} !py-1.5 text-xs`}
        />
      </label>

      <label className="block">
        <span className={labelClass}>Remove tags (comma separated)</span>
        <input
          value={removeTagsText}
          onChange={(event) => {
            setRemoveTagsText(event.target.value);
            setConfig({ removeTags: splitTags(event.target.value) });
          }}
          maxLength={500}
          placeholder="cold"
          className={`${inputClass} !py-1.5 text-xs`}
        />
      </label>

      {!parsed.success ? (
        <p className="text-[10px] text-red-600">
          {parsed.error.issues[0]?.message}
        </p>
      ) : null}

      <p className="text-[10px] leading-4 text-zinc-500">
        Values can use variables. The contact page updates live.
      </p>
    </div>
  );
}

function SendEmailNodeEditor({
  step,
  onChange,
  ...picker
}: EditorProps) {
  const config = readSendEmailConfig(step.config);
  const parsed = sendEmailNodeConfigSchema.safeParse(step.config);

  function setConfig(patch: Record<string, unknown>) {
    onChange({ ...step, config: { ...step.config, ...patch } });
  }

  return (
    <div className="space-y-3">
      <label className="block">
        <span className={labelClass}>Send to</span>
        <select
          value={config.to}
          onChange={(event) => setConfig({ to: event.target.value })}
          aria-label="Email recipient"
          className={`${inputClass} !py-1.5 text-xs`}
        >
          <option value="owner">The chatbot owner</option>
          <option value="contact">The contact</option>
          <option value="custom">A custom address</option>
        </select>
      </label>

      {config.to === "custom" ? (
        <input
          value={config.customEmail}
          onChange={(event) => setConfig({ customEmail: event.target.value })}
          maxLength={200}
          placeholder="team@example.com"
          aria-label="Recipient email"
          className={`${inputClass} !py-1.5 text-xs`}
        />
      ) : null}

      <label className="block">
        <span className={labelClass}>Subject</span>
        <input
          value={config.subject}
          onChange={(event) => setConfig({ subject: event.target.value })}
          maxLength={200}
          placeholder="New lead from {bot_name}"
          className={`${inputClass} !py-1.5 text-xs`}
        />
      </label>

      <label className="block">
        <span className={labelClass}>Body</span>
        <textarea
          value={config.body}
          onChange={(event) => setConfig({ body: event.target.value })}
          rows={5}
          maxLength={20000}
          placeholder="Write the email. Variables look like {first_name}."
          className={`${inputClass} resize-y`}
        />
        <InsertVariable
          {...picker}
          onInsert={(key) =>
            setConfig({ body: appendVariable(config.body, key) })
          }
        />
      </label>

      {!parsed.success ? (
        <p className="text-[10px] text-red-600">
          {parsed.error.issues[0]?.message}
        </p>
      ) : null}

      <p className="text-[10px] leading-4 text-zinc-500">
        If the contact has no email, the node is skipped. Test chat never sends
        real email.
      </p>
    </div>
  );
}

function HandoffNodeEditor({
  step,
  onChange,
  ...picker
}: EditorProps) {
  const config = readHandoffConfig(step.config);

  function setConfig(patch: Record<string, unknown>) {
    onChange({ ...step, config: { ...step.config, ...patch } });
  }

  return (
    <div className="space-y-3">
      <label className="block">
        <span className={labelClass}>Message to the visitor (optional)</span>
        <textarea
          value={config.message}
          onChange={(event) => setConfig({ message: event.target.value })}
          rows={3}
          maxLength={2000}
          placeholder="A team member will take over from here."
          className={`${inputClass} resize-y`}
        />
        <InsertVariable
          {...picker}
          onInsert={(key) =>
            setConfig({ message: appendVariable(config.message, key) })
          }
        />
      </label>

      <label className="flex items-start gap-2 rounded-lg border border-zinc-200 bg-zinc-50/60 px-2.5 py-2">
        <input
          type="checkbox"
          checked={config.notifyOwner}
          onChange={(event) =>
            setConfig({ notifyOwner: event.target.checked })
          }
          className="mt-0.5 h-3.5 w-3.5 rounded border-zinc-300 text-brand-600"
        />
        <span className="text-[11px] leading-4 text-zinc-600">
          Email the owner
          <span className="block text-[10px] text-zinc-400">
            Includes the contact details and a link to the conversation.
          </span>
        </span>
      </label>

      <p className="rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-2 text-[10px] leading-4 text-amber-800">
        The bot stops answering this visitor until a human takes over. This
        node ends the flow.
      </p>
    </div>
  );
}

type StripePrice = {
  id: string;
  nickname: string;
  unitAmount: number | null;
  currency: string;
  productName: string;
};

function StripeCheckoutNodeEditor({
  step,
  steps,
  onChange,
  flows,
  currentFlowId,
  ...picker
}: Props) {
  const config = readStripeCheckoutConfig(step.config);
  const parsed = stripeCheckoutNodeConfigSchema.safeParse(step.config);
  const [prices, setPrices] = useState<StripePrice[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const availableFlows = flows.filter((flow) => flow.id !== currentFlowId);
  const stepKeys = new Set(steps.map((entry) => entry.key));
  const resolveTarget = (value: string): CheckoutTargetResolution =>
    resolveCheckoutTarget({
      value,
      currentFlowId: currentFlowId ?? "",
      nodeKey: step.key,
      stepKeys,
      flows,
    });
  const targetFlow = (resolution: CheckoutTargetResolution): string =>
    resolution.ok && resolution.target?.kind === "flow"
      ? resolution.target.flowId
      : "";
  const afterPaymentFlow = availableFlows.find(
    (flow) => flow.id === targetFlow(resolveTarget(config.afterPaymentFlowId)),
  );
  const cancelledFlow = availableFlows.find(
    (flow) => flow.id === targetFlow(resolveTarget(config.cancelledFlowId)),
  );

  function setConfig(patch: Record<string, unknown>) {
    onChange({ ...step, config: { ...step.config, ...patch } });
  }

  useEffect(() => {
    let cancelled = false;

    fetch(`/api/chatbots/${picker.botId}/stripe/prices`, {
      cache: "no-store",
    })
      .then(async (response) => {
        const data = (await response.json().catch(() => ({}))) as {
          prices?: StripePrice[];
          error?: string;
        };
        if (cancelled) return;
        if (!response.ok) {
          setError(data.error || "Could not load Stripe prices.");
          setPrices([]);
          return;
        }
        setPrices(data.prices ?? []);
      })
      .catch(() => {
        if (!cancelled) setError("Could not load Stripe prices.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [picker.botId]);

  return (
    <div className="space-y-3">
      {loading ? (
        <p className="text-[10px] text-zinc-500">Loading EUR prices…</p>
      ) : error ? (
        <p className="rounded-lg border border-amber-200 bg-amber-50 px-2 py-1.5 text-[10px] leading-4 text-amber-800">
          {error} Connect Stripe in the Connections tab first.
        </p>
      ) : prices.length === 0 ? (
        <p className="rounded-lg border border-amber-200 bg-amber-50 px-2 py-1.5 text-[10px] leading-4 text-amber-800">
          No active EUR prices found in Stripe. Create one in Stripe first.
        </p>
      ) : (
        <label className="block">
          <span className={labelClass}>EUR price</span>
          <select
            value={config.priceId}
            onChange={(event) => {
              const price = prices.find(
                (entry) => entry.id === event.target.value,
              );
              setConfig({
                priceId: event.target.value,
                priceLabel: price
                  ? `${price.productName || price.nickname || price.id} · ${formatEurAmount(price.unitAmount)}`
                  : "",
              });
            }}
            className={`${inputClass} !py-1.5 text-[11px]`}
          >
            <option value="">Choose a price…</option>
            {prices.map((price) => (
              <option key={price.id} value={price.id}>
                {price.productName || price.nickname || price.id} ·{" "}
                {formatEurAmount(price.unitAmount)}
              </option>
            ))}
          </select>
        </label>
      )}

      <label className="block">
        <span className={labelClass}>Price ID (manual fallback)</span>
        <input
          value={config.priceId}
          onChange={(event) =>
            setConfig({ priceId: event.target.value, priceLabel: "" })
          }
          maxLength={200}
          placeholder="price_…"
          className={`${inputClass} !py-1.5 text-[11px]`}
        />
      </label>

      <label className="block">
        <span className={labelClass}>Message (optional)</span>
        <textarea
          value={config.message}
          onChange={(event) => setConfig({ message: event.target.value })}
          rows={2}
          maxLength={2000}
          placeholder="Here is your secure payment link."
          className={`${inputClass} resize-y`}
        />
      </label>

      <label className="block">
        <span className={labelClass}>Pay button label</span>
        <input
          value={config.buttonLabel}
          onChange={(event) => setConfig({ buttonLabel: event.target.value })}
          maxLength={80}
          className={`${inputClass} !py-1.5 text-xs`}
        />
      </label>

      <label className="block">
        <span className={labelClass}>After payment, run flow</span>
        <CheckoutTargetSelect
          value={normalizeCheckoutTargetValue(
            config.afterPaymentFlowId,
            availableFlows,
          )}
          ariaLabel="After payment, run flow"
          steps={steps}
          currentKey={step.key}
          flows={availableFlows}
          onChange={(value) => setConfig({ afterPaymentFlowId: value })}
        />
      </label>

      {afterPaymentFlow && !afterPaymentFlow.active ? (
        <p className="rounded-lg border border-amber-200 bg-amber-50 px-2 py-1.5 text-[10px] leading-4 text-amber-800">
          “{afterPaymentFlow.name}” is inactive. Saving is allowed, but this
          flow will not run after payment until it is turned on.
        </p>
      ) : null}

      <label className="block">
        <span className={labelClass}>If cancelled, run flow</span>
        <CheckoutTargetSelect
          value={normalizeCheckoutTargetValue(
            config.cancelledFlowId,
            availableFlows,
          )}
          ariaLabel="If cancelled, run flow"
          steps={steps}
          currentKey={step.key}
          flows={availableFlows}
          onChange={(value) => setConfig({ cancelledFlowId: value })}
        />
      </label>

      {cancelledFlow && !cancelledFlow.active ? (
        <p className="rounded-lg border border-amber-200 bg-amber-50 px-2 py-1.5 text-[10px] leading-4 text-amber-800">
          “{cancelledFlow.name}” is inactive. Saving is allowed, but this flow
          will not run after cancellation until it is turned on.
        </p>
      ) : null}

      {!parsed.success ? (
        <p className="text-[10px] text-red-600">
          {parsed.error.issues[0]?.message}
        </p>
      ) : null}

      <p className="text-[10px] leading-4 text-zinc-500">
        Creates a Stripe Checkout session and sends a pay button. Confirmation
        webhooks run the After payment flow with {"{payment_status}"},{" "}
        {"{payment_amount}"} and {"{payment_currency}"}. Test chat does not
        create real checkouts.
      </p>
    </div>
  );
}

export function ActionNodeEditor(props: Props) {
  const { step, onChange } = props;
  const picker: PickerProps = {
    botId: props.botId,
    flowVariables: props.flowVariables,
    onCreateFlowVariable: props.onCreateFlowVariable,
    onVariableCreated: props.onVariableCreated,
  };

  if (step.type === "update_contact") {
    return (
      <UpdateContactNodeEditor step={step} onChange={onChange} {...picker} />
    );
  }
  if (step.type === "send_email") {
    return <SendEmailNodeEditor step={step} onChange={onChange} {...picker} />;
  }
  if (step.type === "handoff") {
    return <HandoffNodeEditor step={step} onChange={onChange} {...picker} />;
  }
  if (step.type === "stripe_checkout") {
    return (
      <StripeCheckoutNodeEditor
        step={step}
        onChange={onChange}
        {...picker}
        steps={props.steps}
        flows={props.flows}
        currentFlowId={props.currentFlowId}
      />
    );
  }
  return null;
}
