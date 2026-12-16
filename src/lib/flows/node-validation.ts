/**
 * Settings validation for the nodes that can already be configured.
 *
 * The same checks run in the builder and on Save. Nodes from later phases are
 * ignored here until their settings exist.
 */

import {
  cardSchema,
  carouselNodeConfigSchema,
  embedNodeConfigSchema,
  linkNodeConfigSchema,
  listNodeConfigSchema,
  mediaNodeConfigSchema,
  readCardConfig,
  readEmbedConfig,
  readLinkConfig,
  readListConfig,
  readMediaConfig,
  typingDelayNodeConfigSchema,
  type CardConfig,
} from "@/lib/flows/content-config";
import {
  isAcceptableMediaUrl,
  isHttpUrl,
  isMediaNodeType,
} from "@/lib/flows/media";
import {
  aiNodeConfigSchema,
  apiRequestNodeConfigSchema,
  readAiNodeConfig,
  readApiRequestConfig,
  readSetVariableConfig,
  setVariableNodeConfigSchema,
} from "@/lib/flows/logic-config";
import {
  handoffNodeConfigSchema,
  readHandoffConfig,
  readSendEmailConfig,
  readStripeCheckoutConfig,
  readUpdateContactConfig,
  sendEmailNodeConfigSchema,
  stripeCheckoutNodeConfigSchema,
  updateContactNodeConfigSchema,
} from "@/lib/flows/action-config";
import { resolveCheckoutTarget } from "@/lib/flows/checkout-targets";
import {
  buttonsNodeConfigSchema,
  quickRepliesNodeConfigSchema,
  readTextConfig,
  textNodeConfigSchema,
} from "@/lib/flows/node-config";
import { CONDITION_OPERATORS, operatorNeedsOperand } from "@/lib/flows/types";
import {
  CONTACT_FIELDS,
  SYSTEM_VARIABLES,
  VARIABLE_NAME_PATTERN,
} from "@/lib/flows/variables";
import type {
  FlowButton,
  FlowIssue,
  FlowOption,
  FlowStepSnapshot,
} from "@/lib/flows/types";

const SYSTEM_KEYS = new Set<string>(
  SYSTEM_VARIABLES.map((variable) => variable.key),
);
const CONTACT_FIELD_KEYS = new Set<string>(
  CONTACT_FIELDS.map((field) => field.key),
);

function buttonIssues(
  button: FlowButton,
  index: number,
  flows: FlowOption[],
): string[] {
  const issues: string[] = [];
  const label = button.label || `Button ${index + 1}`;
  const action = button.action;

  if (action.type === "url") {
    if (!action.url.trim()) {
      issues.push(`${label}: enter a URL.`);
    } else if (!isHttpUrl(action.url)) {
      issues.push(`${label}: the URL must start with http:// or https://.`);
    }
  } else if (!flows.some((flow) => flow.id === action.flowId)) {
    issues.push(`${label}: choose a flow to run.`);
  }

  if (button.save) {
    if (button.save.target === "variable") {
      if (!button.save.variable) {
        issues.push(`${label}: choose the variable to save.`);
      } else if (!VARIABLE_NAME_PATTERN.test(button.save.variable)) {
        issues.push(`${label}: the variable name is invalid.`);
      } else if (SYSTEM_KEYS.has(button.save.variable)) {
        issues.push(`${label}: system variables are read only.`);
      }
    } else if (!CONTACT_FIELD_KEYS.has(button.save.field)) {
      issues.push(`${label}: choose a contact field to save.`);
    }
  }

  return issues;
}

function cardIssues(
  card: CardConfig,
  index: number,
  flows: FlowOption[],
  prefix: string,
): string[] {
  const issues: string[] = [];
  const label = `${prefix}${card.title || `Card ${index + 1}`}`;
  const parsed = cardSchema.safeParse(card);
  if (!parsed.success) {
    issues.push(
      `${label}: ${parsed.error.issues[0]?.message ?? "check this card."}`,
    );
  }
  if (card.imageUrl && !isAcceptableMediaUrl(card.imageUrl)) {
    issues.push(`${label}: the image URL is invalid.`);
  }
  for (const [buttonIndex, button] of card.buttons.entries()) {
    for (const message of buttonIssues(button, buttonIndex, flows)) {
      issues.push(`${label}: ${message}`);
    }
  }
  return issues;
}

export function nodeIssues(
  steps: FlowStepSnapshot[],
  flows: FlowOption[],
): FlowIssue[] {
  const issues: FlowIssue[] = [];
  const add = (step: FlowStepSnapshot, message: string) => {
    issues.push({ stepKey: step.key, message });
  };

  for (const step of steps) {
    if (step.type === "text") {
      const parsed = textNodeConfigSchema.safeParse(step.config);
      if (!parsed.success) {
        add(step, parsed.error.issues[0]?.message ?? "Write the message text.");
      } else if (!readTextConfig(step.config).text) {
        add(step, "Write the message text.");
      }
      continue;
    }

    if (step.type === "buttons") {
      const parsed = buttonsNodeConfigSchema.safeParse(step.config);
      if (!parsed.success) {
        add(
          step,
          parsed.error.issues[0]?.message ?? "Add at least one button.",
        );
        continue;
      }
      for (const [index, button] of parsed.data.buttons.entries()) {
        for (const message of buttonIssues(
          button as FlowButton,
          index,
          flows,
        )) {
          add(step, message);
        }
      }
      continue;
    }

    if (step.type === "quick_replies") {
      const parsed = quickRepliesNodeConfigSchema.safeParse(step.config);
      if (!parsed.success) {
        add(
          step,
          parsed.error.issues[0]?.message ?? "Add at least one quick reply.",
        );
        continue;
      }
      for (const [index, reply] of parsed.data.replies.entries()) {
        for (const message of buttonIssues(reply as FlowButton, index, flows)) {
          add(step, message);
        }
      }
      continue;
    }

    if (step.type === "condition") {
      const rules = step.branches?.rules ?? [];
      const seenIds = new Set<string>();
      for (const [index, rule] of rules.entries()) {
        const label = `Rule ${index + 1}`;
        if (!rule.id || seenIds.has(rule.id)) {
          add(step, `${label}: the rule is invalid. Remove and re-add it.`);
        }
        seenIds.add(rule.id);

        if (!rule.variable.trim()) {
          add(step, `${label}: choose the variable to compare.`);
        } else if (!VARIABLE_NAME_PATTERN.test(rule.variable)) {
          add(step, `${label}: the variable name is invalid.`);
        }

        if (!CONDITION_OPERATORS.includes(rule.operator)) {
          add(step, `${label}: choose a comparison.`);
        } else if (operatorNeedsOperand(rule.operator)) {
          if (rule.otherVariable) {
            if (!VARIABLE_NAME_PATTERN.test(rule.otherVariable)) {
              add(step, `${label}: the comparison variable is invalid.`);
            }
          } else if (!(rule.value ?? "").trim()) {
            add(step, `${label}: enter a value or choose a variable.`);
          }
        }
      }
      continue;
    }

    if (step.type === "set_variable") {
      const parsed = setVariableNodeConfigSchema.safeParse(step.config);
      if (!parsed.success) {
        add(
          step,
          parsed.error.issues[0]?.message ?? "Check this Set variable node.",
        );
        continue;
      }
      const config = readSetVariableConfig(step.config);
      if (!config.variable) {
        add(step, "Choose the variable to set.");
      } else if (!VARIABLE_NAME_PATTERN.test(config.variable)) {
        add(step, "The target variable name is invalid.");
      } else if (SYSTEM_KEYS.has(config.variable)) {
        add(step, "System variables are read only.");
      }
      if (config.mode === "variable") {
        if (!config.source) {
          add(step, "Choose the variable to copy from.");
        } else if (!VARIABLE_NAME_PATTERN.test(config.source)) {
          add(step, "The source variable name is invalid.");
        }
      }
      continue;
    }

    if (step.type === "ai") {
      const parsed = aiNodeConfigSchema.safeParse(step.config);
      if (!parsed.success) {
        add(step, parsed.error.issues[0]?.message ?? "Check this AI node.");
        continue;
      }
      const config = readAiNodeConfig(step.config);
      if (config.mode === "text") {
        if (!config.variable) {
          add(step, "Choose the variable that receives the AI text.");
        } else if (!VARIABLE_NAME_PATTERN.test(config.variable)) {
          add(step, "The output variable name is invalid.");
        } else if (SYSTEM_KEYS.has(config.variable)) {
          add(step, "System variables are read only.");
        }
      } else {
        if (config.fields.length === 0) {
          add(step, "Add at least one field for the AI to return.");
        }
        const keys = new Set<string>();
        for (const [index, field] of config.fields.entries()) {
          const label = field.name || field.key || `Field ${index + 1}`;
          if (keys.has(field.key)) {
            add(step, `Two AI fields share the key “${field.key}”.`);
          }
          keys.add(field.key);
          if (field.type === "choice") {
            const values = field.choices
              .map((choice) => choice.trim())
              .filter(Boolean);
            if (values.length === 0) {
              add(
                step,
                `${label}: add at least one allowed value for the fixed list.`,
              );
            } else if (
              new Set(values.map((choice) => choice.toLowerCase())).size !==
              values.length
            ) {
              add(step, `${label}: allowed values must be unique.`);
            }
          }
          if (!field.variable) {
            add(step, `${label}: choose the variable that receives it.`);
          } else if (!VARIABLE_NAME_PATTERN.test(field.variable)) {
            add(step, `${label}: the output variable name is invalid.`);
          } else if (SYSTEM_KEYS.has(field.variable)) {
            add(step, `${label}: system variables are read only.`);
          }
        }
      }
      continue;
    }

    if (step.type === "api_request") {
      const parsed = apiRequestNodeConfigSchema.safeParse(step.config);
      if (!parsed.success) {
        add(
          step,
          parsed.error.issues[0]?.message ?? "Check this API request node.",
        );
        continue;
      }
      const config = readApiRequestConfig(step.config);
      if (!config.url) {
        add(step, "Enter the API URL.");
      } else if (!isHttpUrl(config.url)) {
        add(step, "The API URL must start with http:// or https://.");
      }
      if (config.method === "GET" && config.bodyType !== "none") {
        add(step, "GET requests cannot have a body. Choose POST/PUT/PATCH or remove the body.");
      }

      for (const [index, header] of config.headers.entries()) {
        if (!header.key.trim() && !header.value.trim()) continue;
        if (!header.key.trim()) {
          add(step, `Header ${index + 1}: enter a header name.`);
        } else if (!/^[A-Za-z0-9!#$%&'*+.^_`|~-]+$/.test(header.key)) {
          add(step, `Header ${index + 1}: the header name is invalid.`);
        }
      }

      if (config.responseVariable) {
        if (!VARIABLE_NAME_PATTERN.test(config.responseVariable)) {
          add(step, "The response variable name is invalid.");
        } else if (SYSTEM_KEYS.has(config.responseVariable)) {
          add(step, "System variables are read only.");
        }
      }

      for (const [index, mapping] of config.mappings.entries()) {
        const hasSource = Boolean(mapping.source);
        const hasVariable = Boolean(mapping.variable);
        if (!hasSource && !hasVariable) continue;
        if (!hasSource) {
          add(step, `Mapping ${index + 1}: enter the response field path.`);
        }
        if (!hasVariable) {
          add(step, `Mapping ${index + 1}: choose the variable to save.`);
        } else if (!VARIABLE_NAME_PATTERN.test(mapping.variable)) {
          add(step, `Mapping ${index + 1}: the variable name is invalid.`);
        } else if (SYSTEM_KEYS.has(mapping.variable)) {
          add(step, `Mapping ${index + 1}: system variables are read only.`);
        }
      }
      continue;
    }

    if (step.type === "update_contact") {
      const parsed = updateContactNodeConfigSchema.safeParse(step.config);
      if (!parsed.success) {
        add(step, parsed.error.issues[0]?.message ?? "Check this node.");
        continue;
      }
      const config = readUpdateContactConfig(step.config);
      for (const [index, entry] of config.values.entries()) {
        const label = `Value ${index + 1}`;
        if (!entry.field) {
          add(step, `${label}: choose a contact field or attribute.`);
        } else if (!VARIABLE_NAME_PATTERN.test(entry.field)) {
          add(step, `${label}: the field name is invalid.`);
        } else if (SYSTEM_KEYS.has(entry.field)) {
          add(step, `${label}: system variables are read only.`);
        }
      }
      continue;
    }

    if (step.type === "send_email") {
      const parsed = sendEmailNodeConfigSchema.safeParse(step.config);
      if (!parsed.success) {
        add(
          step,
          parsed.error.issues[0]?.message ?? "Check this Send email node.",
        );
        continue;
      }
      const config = readSendEmailConfig(step.config);
      if (config.to === "custom") {
        if (!config.customEmail) {
          add(step, "Enter the recipient email address.");
        } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(config.customEmail)) {
          add(step, "Enter a valid recipient email address.");
        }
      }
      continue;
    }

    if (step.type === "handoff") {
      const parsed = handoffNodeConfigSchema.safeParse(step.config);
      if (!parsed.success) {
        add(step, parsed.error.issues[0]?.message ?? "Check this node.");
      } else {
        readHandoffConfig(step.config);
      }
      continue;
    }

    if (step.type === "stripe_checkout") {
      const parsed = stripeCheckoutNodeConfigSchema.safeParse(step.config);
      if (!parsed.success) {
        add(
          step,
          parsed.error.issues[0]?.message ?? "Check this Stripe node.",
        );
        continue;
      }
      const config = readStripeCheckoutConfig(step.config);
      if (!config.priceId) add(step, "Choose a Stripe price.");
      if (!config.buttonLabel.trim()) add(step, "Enter the pay button label.");
      const stepKeys = new Set(steps.map((entry) => entry.key));
      const targets: Array<{ label: string; value: string }> = [
        { label: "After payment", value: config.afterPaymentFlowId },
        { label: "If cancelled", value: config.cancelledFlowId },
      ];
      for (const entry of targets) {
        if (!entry.value.trim()) continue;
        const resolved = resolveCheckoutTarget({
          value: entry.value,
          currentFlowId: "",
          nodeKey: step.key,
          stepKeys,
          flows,
        });
        if (resolved.ok) continue;
        add(
          step,
          resolved.reason === "self"
            ? `${entry.label}: choose another node or flow.`
            : `${entry.label}: that node or flow no longer exists. Choose another one.`,
        );
      }
      continue;
    }

    if (step.type === "run_flow") {
      const target =
        typeof step.config.flowId === "string"
          ? step.config.flowId.trim()
          : "";
      if (!target) {
        add(step, "Choose a flow to run.");
      } else if (!flows.some((flow) => flow.id === target)) {
        add(step, "That flow no longer exists. Choose another one.");
      }
      continue;
    }

    if (isMediaNodeType(step.type)) {
      const parsed = mediaNodeConfigSchema.safeParse(step.config);
      if (!parsed.success) {
        add(
          step,
          parsed.error.issues[0]?.message ?? "Check this media node.",
        );
        continue;
      }
      const config = readMediaConfig(step.config);
      if (!config.url.trim()) {
        add(step, "Upload a file or enter a URL.");
      } else if (!isAcceptableMediaUrl(config.url)) {
        add(step, "Use an http(s) URL or upload a file.");
      }
      continue;
    }

    if (step.type === "link") {
      const parsed = linkNodeConfigSchema.safeParse(step.config);
      if (!parsed.success) {
        add(step, parsed.error.issues[0]?.message ?? "Check this link.");
        continue;
      }
      const config = readLinkConfig(step.config);
      if (!config.url.trim()) {
        add(step, "Enter the link URL.");
      } else if (!isHttpUrl(config.url)) {
        add(step, "The link must start with http:// or https://.");
      }
      if (config.imageUrl && !isAcceptableMediaUrl(config.imageUrl)) {
        add(step, "The preview image URL is invalid.");
      }
      continue;
    }

    if (step.type === "card") {
      const parsed = cardSchema.safeParse(step.config);
      if (!parsed.success) {
        add(step, parsed.error.issues[0]?.message ?? "Check this card.");
        continue;
      }

      for (const message of cardIssues(readCardConfig(step.config), 0, flows, "")) {
        add(step, message);
      }
      continue;
    }

    if (step.type === "carousel") {
      const parsed = carouselNodeConfigSchema.safeParse(step.config);
      if (!parsed.success) {
        add(step, parsed.error.issues[0]?.message ?? "Add at least one card.");
        continue;
      }
      const config = parsed.data;
      for (const [index, card] of config.cards.entries()) {
        for (const message of cardIssues(
          card as CardConfig,
          index,
          flows,
          `Card ${index + 1}: `,
        )) {
          add(step, message);
        }
      }
      continue;
    }

    if (step.type === "list") {
      const parsed = listNodeConfigSchema.safeParse(step.config);
      if (!parsed.success) {
        add(
          step,
          parsed.error.issues[0]?.message ?? "Add at least one list item.",
        );
        continue;
      }
      const config = readListConfig(step.config);
      for (const [index, item] of config.items.entries()) {
        const label = `Item ${index + 1}`;
        if (!item.title.trim()) {
          add(step, `${label}: add a title.`);
        }
        if (item.imageUrl && !isAcceptableMediaUrl(item.imageUrl)) {
          add(step, `${label}: the image URL is invalid.`);
        }
      }
      continue;
    }

    if (step.type === "embed") {
      const parsed = embedNodeConfigSchema.safeParse(step.config);
      if (!parsed.success) {
        add(step, parsed.error.issues[0]?.message ?? "Check this embed.");
        continue;
      }
      const config = readEmbedConfig(step.config);
      if (config.mode === "url") {
        if (!config.url.trim()) add(step, "Enter the page URL to embed.");
        else if (!isHttpUrl(config.url)) {
          add(step, "The embed URL must start with http:// or https://.");
        }
      } else if (!config.html.trim()) {
        add(step, "Write the HTML to embed.");
      }
      continue;
    }

    if (step.type === "typing_delay") {
      const parsed = typingDelayNodeConfigSchema.safeParse(step.config);
      if (!parsed.success) {
        add(step, parsed.error.issues[0]?.message ?? "Set the delay.");
      }
    }
  }

  return issues;
}
